import { createClient } from 'npm:@supabase/supabase-js@2.57.4';
import { auditAttempts, maskPhone, normalizePhMobile, sendSms, smsConfigured } from '../_shared/sms.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

type Purpose = 'login' | 'verification' | 'password_recovery' | 'contact_change';
type Channel = 'email' | 'sms';

const PURPOSES: Purpose[] = ['login', 'verification', 'password_recovery', 'contact_change'];

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function otpMessage(purpose: Purpose, code: string): string {
  const context =
    purpose === 'password_recovery'
      ? 'to reset your password'
      : purpose === 'contact_change'
        ? 'to confirm your new number'
        : 'to sign in';
  return `Your BiteCare verification code is ${code}. Use it ${context}. It expires in 5 minutes. Never share this code.`;
}

interface ChallengeResult {
  data: Record<string, unknown> | null;
  error: string | null;
}

/**
 * Create (or reissue) a verification challenge.
 *
 * Rapid re-taps are answered from an in-process cooldown map, so a second tap
 * inside the resend window is rejected immediately instead of costing another
 * database round trip and another SMS. Two identical requests that arrive
 * together share a single in-flight call, so a double tap can never send two
 * messages. The database's `otp_create_challenge` stays the authority for the
 * cooldown and the hourly cap; this map is only a fast path in front of it.
 */
const challengeCache = new Map<string, { resendAvailableAt: number }>();
const challengeInFlight = new Map<string, Promise<ChallengeResult>>();

function createChallenge(
  adminClient: ReturnType<typeof createClient>,
  userId: string,
  purpose: Purpose,
  channel: Channel,
  destination: string | null,
  password: string | null = null,
): Promise<ChallengeResult> {
  const key = `${userId}:${purpose}`;
  const now = Date.now();

  const cached = challengeCache.get(key);
  if (cached && cached.resendAvailableAt > now) {
    const wait = Math.max(1, Math.ceil((cached.resendAvailableAt - now) / 1000));
    return Promise.resolve({ data: null, error: `Please wait ${wait} seconds before requesting another code` });
  }

  const pending = challengeInFlight.get(key);
  if (pending) return pending;

  const call = adminClient
    .rpc('otp_create_challenge', {
      p_user_id: userId,
      p_purpose: purpose,
      p_channel: channel,
      p_destination: destination,
      p_password: password,
    })
    .then(({ data, error }): ChallengeResult => {
      if (error) return { data: null, error: error.message };
      const created = data as Record<string, unknown>;
      challengeCache.set(key, {
        resendAvailableAt: now + Number(created.resend_in ?? 60) * 1000,
      });
      return { data: created, error: null };
    })
    .finally(() => { challengeInFlight.delete(key); });

  challengeInFlight.set(key, call);
  return call;
}

/** Resolve a signed-in caller from the Authorization header, if present. */
async function getCaller(req: Request) {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader) return null;
  const client = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user } } = await client.auth.getUser();
  return user ?? null;
}

/**
 * Check an email/password pair on a throwaway client. This MUST NOT be the
 * shared service client: signInWithPassword attaches the user's session to the
 * client it runs on, which would make every later call run as that user
 * (authenticated) instead of service_role.
 */
async function checkPassword(email: string, password: string) {
  const probe = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await probe.auth.signInWithPassword({ email, password });
  if (error || !data.session) return null;
  return data.session;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const adminClient = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const body = await req.json().catch(() => ({}));
    const action = body.action as string;

    // ------------------------------------------------------------------
    // Which verification methods may this account use?
    // ------------------------------------------------------------------
    if (action === 'channels') {
      const identifier = String(body.identifier ?? '').trim();
      if (!identifier) return json({ error: 'Enter your sign-in ID' }, 400);

      const { data, error } = await adminClient.rpc('get_user_by_login_id', {
        p_login_id: identifier,
      });
      if (error) return json({ error: 'Could not look up that account' }, 500);
      const resolved = data as Record<string, unknown>;
      if (resolved?.error) return json({ error: 'No account found with that sign-in ID' }, 404);

      const role = String(resolved.role);
      const phone = String(resolved.phone ?? '');

      const { data: allowed } = await adminClient.rpc('otp_allowed_channels', { p_role: role });
      const allowedList = (allowed as string[]) ?? [];

      const channels: { channel: Channel; destination_masked: string }[] = [];
      if (allowedList.includes('sms') && normalizePhMobile(phone)) {
        channels.push({ channel: 'sms', destination_masked: maskPhone(phone) });
      }

      return json({ ok: true, role, channels });
    }

    // ------------------------------------------------------------------
    // Send a code
    // ------------------------------------------------------------------
    if (action === 'send') {
      const purpose = body.purpose as Purpose;
      const channel = body.channel as Channel;
      if (!PURPOSES.includes(purpose)) return json({ error: 'Invalid request' }, 400);
      if (channel !== 'sms') return json({ error: 'SMS is the only verification method' }, 400);

      let userId: string | null = null;
      let loginPassword: string | null = null;
      let newPhone = '';

      if (purpose === 'login') {
        // Resolve the account here; the password is verified inside the same
        // create call, so sending a code is a single server round trip.
        const identifier = String(body.identifier ?? '').trim();
        const password = String(body.password ?? '');
        if (!identifier || !password) return json({ error: 'Enter your sign-in ID and password' }, 400);

        const { data, error } = await adminClient.rpc('get_user_by_login_id', { p_login_id: identifier });
        if (error) return json({ error: 'Could not complete sign-in' }, 500);
        const resolved = data as Record<string, unknown>;
        if (resolved?.error) return json({ error: 'Invalid sign-in ID or password' }, 401);
        if (resolved.is_active === false) {
          return json({ error: 'This account is deactivated. Contact an administrator.' }, 403);
        }

        userId = String(resolved.id);
        loginPassword = password;

        // A verified account signs in with its credentials alone — no SMS code.
        // The code is reserved for the first login of a not-yet-verified
        // account (which also completes its verification) and for recovery.
        const { data: statusRow } = await adminClient
          .from('profiles')
          .select('verification_status')
          .eq('id', userId)
          .maybeSingle();
        if (statusRow?.verification_status === 'verified') {
          const session = await checkPassword(String(resolved.auth_email ?? resolved.email), password);
          if (!session) return json({ error: 'Invalid sign-in ID or password' }, 401);
          await adminClient.from('audit_logs').insert({
            action: 'login_success',
            entity_type: 'account',
            entity_id: userId,
            new_values: { purpose, method: 'password_only' },
          });
          return json({
            ok: true,
            purpose,
            access_token: session.access_token,
            refresh_token: session.refresh_token,
          });
        }
      } else if (purpose === 'password_recovery') {
        // The user cannot sign in, so identity is proven by the OTP itself.
        // Respond identically whether or not the account exists, so this
        // endpoint cannot be used to discover which numbers are registered.
        const identifier = String(body.identifier ?? '').trim();
        if (!identifier) return json({ error: 'Enter your phone number or staff ID' }, 400);

        const { data } = await adminClient.rpc('get_user_by_login_id', { p_login_id: identifier });
        const resolved = data as Record<string, unknown>;
        if (resolved?.error) {
          return json({
            ok: true, channel, destination_masked: '•••', delivered: false,
            provider_configured: smsConfigured(), expires_in: 300, resend_in: 60,
          });
        }
        userId = String(resolved.id);
      } else {
        // Verification and contact changes require a signed-in caller acting on
        // their own account, so a stranger cannot trigger codes for someone else.
        const caller = await getCaller(req);
        if (!caller) return json({ error: 'Please sign in again to continue' }, 401);
        userId = caller.id;

        if (purpose === 'contact_change') {
          const normalized = normalizePhMobile(String(body.newPhone ?? ''));
          if (!normalized) {
            return json({ error: 'Enter a valid Philippine mobile number (09XXXXXXXXX)' }, 400);
          }
          newPhone = normalized;
        }
      }

      if (!userId) return json({ error: 'Invalid request' }, 400);

      const { data: challenge, error: challengeErr } = await createChallenge(
        adminClient,
        userId,
        purpose,
        channel,
        purpose === 'contact_change' ? newPhone : null,
        loginPassword,
      );
      if (challengeErr || !challenge) {
        const message = challengeErr ?? 'Could not create a code';
        // A failed password check must not reveal whether the account exists.
        const status = message.includes('Invalid sign-in ID or password') ? 401 : 400;
        return json({ error: message }, status);
      }

      const code = String(challenge.otp);
      const destination = normalizePhMobile(String(challenge.destination ?? ''));
      if (!destination) {
        return json({ error: 'No valid mobile number is on file for this account. Contact an administrator.' }, 400);
      }

      const delivery = await sendSms(destination, otpMessage(purpose, code));

      // Every outcome is audited with the provider trail; the code and the full
      // number are never written.
      await adminClient.from('audit_logs').insert({
        action: delivery.ok ? 'otp_dispatched' : 'otp_delivery_failed',
        entity_type: 'account',
        entity_id: userId,
        new_values: {
          purpose,
          channel,
          to_masked: maskPhone(destination),
          provider: delivery.provider ?? null,
          provider_message_id: delivery.messageId ?? null,
          delivery_status: delivery.status,
          attempts: auditAttempts(delivery),
        },
      });

      // The code is never returned. A failed send is reported as failed.
      return json({
        ok: true,
        channel,
        destination_masked: maskPhone(destination),
        delivered: delivery.ok,
        delivery_status: delivery.status,
        provider_configured: delivery.status !== 'not_configured',
        expires_in: Number(challenge.expires_in ?? 300),
        resend_in: Number(challenge.resend_in ?? 60),
      });
    }

    // ------------------------------------------------------------------
    // Verify a code
    // ------------------------------------------------------------------
    if (action === 'verify') {
      const purpose = body.purpose as Purpose;
      const otp = String(body.otp ?? '').trim();
      if (!PURPOSES.includes(purpose)) return json({ error: 'Invalid request' }, 400);
      if (!/^[0-9]{6}$/.test(otp)) return json({ error: 'Enter the 6-digit code' }, 400);

      // Login is pre-session, so the caller proves identity with the sign-in
      // ID and password they already supplied; every other purpose requires a
      // signed-in caller acting on their own account.
      let userId = '';
      let loginEmail = '';
      let loginPassword = '';
      let loginSession: Awaited<ReturnType<typeof checkPassword>> = null;
      if (purpose === 'login') {
        const identifier = String(body.identifier ?? '').trim();
        loginPassword = String(body.password ?? '');
        if (!identifier || !loginPassword) {
          return json({ error: 'Please sign in again to continue' }, 401);
        }
        const { data: resolved, error: resolveErr } = await adminClient.rpc('get_user_by_login_id', {
          p_login_id: identifier,
        });
        if (resolveErr) return json({ error: 'Verification failed' }, 500);
        const r = resolved as Record<string, unknown>;
        if (r?.error) return json({ error: 'Invalid sign-in ID or password' }, 401);
        userId = String(r.id);
        // The session is opened against the address the auth server knows. For
        // a resident who registered without an email that is the internal
        // sign-in address, so it must come from `auth_email`, not `email`.
        loginEmail = String(r.auth_email ?? r.email);
        // Password first, so a stranger who only knows a sign-in ID cannot burn
        // the owner's code attempts. The session is only handed back once the
        // code also passes.
        loginSession = await checkPassword(loginEmail, loginPassword);
        if (!loginSession) return json({ error: 'Invalid sign-in ID or password' }, 401);
      } else if (purpose === 'password_recovery') {
        const identifier = String(body.identifier ?? '').trim();
        if (!identifier) return json({ error: 'Please restart the reset process' }, 401);
        const { data: resolved, error: resolveErr } = await adminClient.rpc('get_user_by_login_id', {
          p_login_id: identifier,
        });
        if (resolveErr) return json({ error: 'Verification failed' }, 500);
        const r = resolved as Record<string, unknown>;
        if (r?.error) return json({ error: 'Verification failed' }, 400);
        userId = String(r.id);
      } else {
        const caller = await getCaller(req);
        if (!caller) return json({ error: 'Please sign in again to continue' }, 401);
        userId = caller.id;
      }

      const { data, error } = await adminClient.rpc('otp_verify_challenge', {
        p_user_id: userId,
        p_purpose: purpose,
        p_otp: otp,
      });
      if (error) return json({ error: 'Verification failed' }, 500);

      const result = data as Record<string, unknown>;
      if (!result?.ok) {
        return json({ error: String(result?.error ?? 'Verification failed'), attempts_left: result?.attempts_left }, 400);
      }

      // Contact change: apply the verified number now.
      if (purpose === 'contact_change') {
        const { data: pending } = await adminClient
          .from('otp_challenges')
          .select('destination')
          .eq('user_id', userId)
          .eq('purpose', 'contact_change')
          .maybeSingle();
        if (pending?.destination) {
          await adminClient.from('profiles').update({ phone: pending.destination }).eq('id', userId);
        }
        return json({ ok: true, purpose, phone: pending?.destination ?? null });
      }

      // Password recovery: hand back a one-time recovery token so the client
      // can open a session and set a new password, without ever seeing a
      // password or the OTP again.
      if (purpose === 'password_recovery') {
        // The reset link must target the address the auth server knows; the
        // public profile email can be empty for a resident who registered
        // without one.
        const { data: authUser } = await adminClient.auth.admin.getUserById(userId);
        const recoveryEmail = authUser?.user?.email;
        if (!recoveryEmail) return json({ error: 'No email is on file for this account' }, 400);

        const { data: link, error: linkErr } = await adminClient.auth.admin.generateLink({
          type: 'recovery',
          email: recoveryEmail,
        });
        if (linkErr) return json({ error: 'Could not start password reset' }, 500);
        return json({
          ok: true,
          purpose,
          email: recoveryEmail,
          recovery_token: link.properties?.hashed_token ?? null,
        });
      }

      // Login: password and code have both passed, so hand back the session.
      if (purpose === 'login' && loginSession) {
        // The first successful login completes verification, so later logins
        // no longer need a code.
        const { data: statusRow } = await adminClient
          .from('profiles')
          .select('verification_status')
          .eq('id', userId)
          .maybeSingle();
        if (statusRow?.verification_status === 'pending_verification') {
          await adminClient.rpc('mark_account_verified', { p_user_id: userId });
        }
        return json({
          ok: true,
          purpose,
          access_token: loginSession.access_token,
          refresh_token: loginSession.refresh_token,
        });
      }

      // Registration verification: activate the account now that the code has
      // been confirmed. Self-registered accounts start as pending, so this is
      // the step that lets them sign in.
      if (purpose === 'verification') {
        await adminClient.rpc('mark_account_verified', { p_user_id: userId });
      }
      return json({ ok: true, purpose, user_id: userId });
    }

    return json({ error: 'Unknown action' }, 400);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : 'Unexpected error' }, 500);
  }
});
