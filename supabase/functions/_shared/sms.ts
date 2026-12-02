// SMS delivery shared by the sign-in (otp) and account-creation (account-admin)
// functions. MessageCore's SMS Gateway (com.smsrelay.app, api.infinireach.io) is
// the default provider. Semaphore, SMS Gateway and TextBee stay available but
// are used only when listed in SMS_FALLBACK_PROVIDERS. Codes and full numbers
// never reach the logs.

const MC_API_KEY = Deno.env.get('MESSAGECORE_API_KEY');
const MC_FROM = Deno.env.get('MESSAGECORE_FROM_NUMBER');
const MC_BASE = 'https://api.infinireach.io';
const MC_WATCH_MS = 45000;
const MC_POLL_MS = 3000;
// The send itself can take over 30s to be accepted.
const MC_SEND_TIMEOUT_MS = 45000;

const SMSGATE_USERNAME = Deno.env.get('SMSGATE_USERNAME');
const SMSGATE_PASSWORD = Deno.env.get('SMSGATE_PASSWORD');
const SMSGATE_DEVICE_ID = Deno.env.get('SMSGATE_DEVICE_ID');
const SMSGATE_SIM_NUMBER = Deno.env.get('SMSGATE_SIM_NUMBER');
const SMSGATE_BASE = (Deno.env.get('SMSGATE_URL') || 'https://api.sms-gate.app').replace(/\/+$/, '');
const EXTRA_PROVIDERS = (Deno.env.get('SMS_FALLBACK_PROVIDERS') ?? '')
  .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

const TEXTBEE_API_KEY = Deno.env.get('TEXTBEE_API_KEY');
const TEXTBEE_DEVICE_ID = Deno.env.get('TEXTBEE_DEVICE_ID');
const TEXTBEE_SIM_ID = Deno.env.get('TEXTBEE_SIM_ID');
const SEMAPHORE_API_KEY = Deno.env.get('SEMAPHORE_API_KEY');
const SEMAPHORE_SENDER = Deno.env.get('SEMAPHORE_SENDER_NAME');

const TEXTBEE_BASE = 'https://api.textbee.dev/api/v1/gateway';
// The phone reports carrier acceptance ~2.5s after a send and modem failures
// ~10-11s after, so the status has to be watched well past the first second.
const TEXTBEE_WATCH_MS = 14000;
const TEXTBEE_POLL_MS = 1500;
const SMSGATE_WATCH_MS = 20000;
const SMSGATE_POLL_MS = 2000;
const SEMAPHORE_WATCH_MS = 12000;
const SEMAPHORE_POLL_MS = 2000;
const REQUEST_TIMEOUT_MS = 10000;

export type SmsErrorKind =
  | 'invalid_credentials'
  | 'insufficient_credits'
  | 'account_not_approved'
  | 'invalid_recipient'
  | 'invalid_sender'
  | 'rate_limited'
  | 'provider_rejected'
  | 'provider_unavailable'
  | 'timeout'
  | 'network'
  | 'device_send_failed'
  | 'not_confirmed';

type Provider = 'messagecore' | 'smsgate' | 'textbee' | 'semaphore';

export interface SmsAttempt {
  provider: Provider;
  sim?: number;
  status: 'delivered' | 'sent' | 'accepted' | 'failed';
  http_status?: number;
  error_kind?: SmsErrorKind;
  error_code?: string;
  error_name?: string;
  /** Short provider explanation, credentials stripped. */
  error_detail?: string;
  message_id?: string;
}

export interface SmsReport {
  ok: boolean;
  /** Best confirmed state: delivered > sent (carrier accepted) > accepted (provider queued). */
  status: 'delivered' | 'sent' | 'accepted' | 'failed' | 'not_configured';
  provider?: Provider;
  messageId?: string;
  attempts: SmsAttempt[];
}

/**
 * Normalise a Philippine mobile number to local 09XXXXXXXXX form. Accepts
 * 09XXXXXXXXX, +639XXXXXXXXX, 639XXXXXXXXX and 9XXXXXXXXX with any spacing
 * or dashes; returns null for anything else.
 */
export function normalizePhMobile(input: string): string | null {
  const digits = String(input ?? '').replace(/\D/g, '');
  let local: string;
  if (/^639\d{9}$/.test(digits)) local = `0${digits.slice(2)}`;
  else if (/^09\d{9}$/.test(digits)) local = digits;
  else if (/^9\d{9}$/.test(digits)) local = `0${digits}`;
  else return null;
  return local;
}

/** 09XXXXXXXXX -> +639XXXXXXXXX. Input must already be normalised. */
export function toE164Ph(local: string): string {
  return `+63${local.slice(1)}`;
}

export function maskPhone(phone: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  if (digits.length < 6) return '******';
  return `${digits.slice(0, 4)}****${digits.slice(-2)}`;
}

const messagecoreReady = () => Boolean(MC_API_KEY && MC_FROM);
const smsgateReady = () => Boolean(SMSGATE_USERNAME && SMSGATE_PASSWORD);
const textbeeReady = () => Boolean(TEXTBEE_API_KEY);
const semaphoreReady = () => Boolean(SEMAPHORE_API_KEY);

export function smsConfigured(): boolean {
  return messagecoreReady() || semaphoreReady() || smsgateReady() || textbeeReady();
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function timedFetch(url: string, init: RequestInit = {}, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(timer);
  }
}

function classifyHttp(status: number): SmsErrorKind {
  if (status === 401 || status === 403) return 'invalid_credentials';
  if (status === 402) return 'insufficient_credits';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'provider_unavailable';
  return 'provider_rejected';
}

function safeDetail(raw: string): string {
  let text = raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  for (const secret of [SEMAPHORE_API_KEY, SMSGATE_PASSWORD, TEXTBEE_API_KEY, MC_API_KEY]) {
    if (secret) text = text.split(secret).join('***');
  }
  return text.slice(0, 160);
}

function classifyThrown(err: unknown): SmsErrorKind {
  return err instanceof DOMException && err.name === 'AbortError' ? 'timeout' : 'network';
}

// ------------------------------------------------------------ SMS Gateway
// API: https://docs.sms-gate.app/features/sending-messages/ (Basic auth,
// POST /3rdparty/v1/messages, then GET /3rdparty/v1/messages/{id}).

function smsgateHeaders() {
  return {
    'Content-Type': 'application/json',
    Authorization: `Basic ${btoa(`${SMSGATE_USERNAME}:${SMSGATE_PASSWORD}`)}`,
  };
}

function smsgateRecipientError(body: Record<string, unknown> | null): string | undefined {
  const recipients = Array.isArray(body?.recipients) ? (body!.recipients as Record<string, unknown>[]) : [];
  const err = recipients.find((r) => r.error)?.error;
  return err ? safeDetail(String(err)) : undefined;
}

async function watchSmsgateMessage(id: string): Promise<Partial<SmsAttempt>> {
  const deadline = Date.now() + SMSGATE_WATCH_MS;
  let last = 'Pending';
  while (Date.now() < deadline) {
    await sleep(SMSGATE_POLL_MS);
    try {
      const res = await timedFetch(`${SMSGATE_BASE}/3rdparty/v1/messages/${encodeURIComponent(id)}`, {
        headers: smsgateHeaders(),
      });
      if (!res.ok) continue;
      const body = await res.json().catch(() => null) as Record<string, unknown> | null;
      last = String(body?.state ?? last);
      if (last === 'Delivered') return { status: 'delivered' };
      if (last === 'Failed') {
        return {
          status: 'failed',
          error_kind: 'device_send_failed',
          error_name: 'Failed',
          error_detail: smsgateRecipientError(body),
        };
      }
    } catch {
      // Keep watching until the deadline.
    }
  }
  // Sent = the carrier accepted it; the delivery receipt can lag behind.
  if (last === 'Sent') return { status: 'sent' };
  // Pending = the phone never picked it up; Processed = handed to Android but
  // unconfirmed. Neither is proof of sending, so neither counts as success.
  return { status: 'failed', error_kind: 'not_confirmed', error_name: last };
}

async function sendViaSmsgate(to: string, text: string, attempts: SmsAttempt[]): Promise<SmsAttempt | null> {
  const sim = SMSGATE_SIM_NUMBER && Number.isFinite(Number(SMSGATE_SIM_NUMBER)) ? Number(SMSGATE_SIM_NUMBER) : undefined;
  const attempt: SmsAttempt = { provider: 'smsgate', status: 'failed', ...(sim ? { sim } : {}) };
  attempts.push(attempt);
  try {
    const res = await timedFetch(`${SMSGATE_BASE}/3rdparty/v1/messages`, {
      method: 'POST',
      headers: smsgateHeaders(),
      body: JSON.stringify({
        textMessage: { text },
        phoneNumbers: [toE164Ph(to)],
        withDeliveryReport: true,
        // A code is useless after it expires, so the phone must not send it late.
        ttl: 300,
        ...(SMSGATE_DEVICE_ID ? { deviceId: SMSGATE_DEVICE_ID } : {}),
        ...(sim ? { simNumber: sim } : {}),
      }),
    });
    attempt.http_status = res.status;
    const raw = await res.text().catch(() => '');
    if (!res.ok) {
      attempt.error_kind = classifyHttp(res.status);
      attempt.error_detail = safeDetail(raw);
      return null;
    }
    const body = (() => { try { return JSON.parse(raw); } catch { return null; } })() as Record<string, unknown> | null;
    const id = typeof body?.id === 'string' ? body.id : undefined;
    attempt.message_id = id;
    if (!id) {
      attempt.error_kind = 'provider_rejected';
      attempt.error_detail = safeDetail(raw);
      return null;
    }
    if (body?.state === 'Failed') {
      Object.assign(attempt, { error_kind: 'device_send_failed', error_name: 'Failed', error_detail: smsgateRecipientError(body) });
      return null;
    }
    Object.assign(attempt, await watchSmsgateMessage(id));
    return attempt.status === 'failed' ? null : attempt;
  } catch (err) {
    attempt.error_kind = classifyThrown(err);
    return null;
  }
}

// --------------------------------------------------------- MessageCore
// API: https://infinireach.io/docs/api (X-API-Key header,
// POST /api/v1/messages, then GET /api/v1/messages/{id}).

/**
 * Poll the message status until the line reports sent, delivered or failed.
 * Queued is not proof of sending, so it only counts as accepted.
 */
async function watchMcMessage(id: string): Promise<Partial<SmsAttempt>> {
  const deadline = Date.now() + MC_WATCH_MS;
  let last = 'queued';
  while (Date.now() < deadline) {
    await sleep(MC_POLL_MS);
    try {
      const res = await timedFetch(`${MC_BASE}/api/v1/messages/${encodeURIComponent(id)}`, {
        headers: { 'X-API-Key': MC_API_KEY! },
      });
      if (!res.ok) continue;
      const body = await res.json().catch(() => null) as Record<string, unknown> | null;
      const msg = (body?.message ?? body) as Record<string, unknown> | null;
      last = String(msg?.status ?? last).toLowerCase();
      if (last === 'delivered') return { status: 'delivered' };
      if (last === 'failed') return { status: 'failed', error_kind: 'device_send_failed', error_name: 'failed' };
    } catch {
      // Keep watching until the deadline.
    }
  }
  if (last === 'sent') return { status: 'sent' };
  if (last === 'queued') return { status: 'accepted' };
  // sending/retrying with no final state: the phone is struggling to send.
  return { status: 'failed', error_kind: 'not_confirmed', error_name: last };
}

async function sendViaMessagecore(to: string, text: string, attempts: SmsAttempt[]): Promise<SmsAttempt | null> {
  const attempt: SmsAttempt = { provider: 'messagecore', status: 'failed' };
  attempts.push(attempt);
  try {
    const res = await timedFetch(`${MC_BASE}/api/v1/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-API-Key': MC_API_KEY! },
      body: JSON.stringify({
        to: toE164Ph(to),
        from: MC_FROM,
        channel: 'sms',
        message: text,
      }),
    }, MC_SEND_TIMEOUT_MS);
    attempt.http_status = res.status;
    const raw = await res.text().catch(() => '');
    if (!res.ok) {
      attempt.error_kind = classifyHttp(res.status);
      attempt.error_detail = safeDetail(raw);
      return null;
    }
    const body = (() => { try { return JSON.parse(raw); } catch { return null; } })() as Record<string, unknown> | null;
    if (body?.success === false) {
      attempt.error_kind = 'provider_rejected';
      attempt.error_detail = safeDetail(raw);
      return null;
    }
    const id = typeof body?.messageId === 'string' ? body.messageId : undefined;
    attempt.message_id = id;
    if (!id) {
      attempt.error_kind = 'provider_rejected';
      attempt.error_detail = safeDetail(raw);
      return null;
    }
    Object.assign(attempt, await watchMcMessage(id));
    return attempt.status === 'failed' ? null : attempt;
  } catch (err) {
    attempt.error_kind = classifyThrown(err);
    return null;
  }
}

// ---------------------------------------------------------------- TextBee

interface TextbeeDevice {
  id: string;
  /** SIM subscription ids that report IN_SERVICE, in slot order. */
  sims: number[];
}

function inServiceSims(device: Record<string, unknown>): number[] {
  const info = device.simInfo as { sims?: Record<string, unknown>[] } | undefined;
  return (info?.sims ?? [])
    .filter((s) => s.serviceState === undefined || s.serviceState === 'IN_SERVICE')
    .map((s) => Number(s.subscriptionId))
    .filter((n) => Number.isFinite(n));
}

/**
 * The pinned phone when it still exists, otherwise the account's default (or
 * first enabled) phone, so a re-paired handset does not silently stop codes.
 */
async function resolveTextbeeDevice(): Promise<TextbeeDevice | null> {
  const headers = { 'x-api-key': TEXTBEE_API_KEY! };
  if (TEXTBEE_DEVICE_ID) {
    try {
      const res = await timedFetch(`${TEXTBEE_BASE}/devices/${TEXTBEE_DEVICE_ID}`, { headers });
      if (res.ok) {
        const body = await res.json().catch(() => null);
        return { id: TEXTBEE_DEVICE_ID, sims: inServiceSims((body?.data ?? body ?? {}) as Record<string, unknown>) };
      }
      if (res.status !== 404) return { id: TEXTBEE_DEVICE_ID, sims: [] };
    } catch {
      return { id: TEXTBEE_DEVICE_ID, sims: [] };
    }
  }
  try {
    const res = await timedFetch(`${TEXTBEE_BASE}/devices`, { headers });
    if (!res.ok) return null;
    const body = await res.json().catch(() => null);
    const devices = Array.isArray(body?.data) ? (body.data as Record<string, unknown>[]) : [];
    const enabled = devices.filter((d) => d.enabled !== false);
    const chosen = enabled.find((d) => d.isDefault === true) ?? enabled[0];
    if (!chosen || typeof chosen._id !== 'string') return null;
    return { id: chosen._id, sims: inServiceSims(chosen) };
  } catch {
    return null;
  }
}

/** Pinned SIM first, then any other in-service SIM on the same phone. */
function simOrder(device: TextbeeDevice): (number | null)[] {
  const pinned = TEXTBEE_SIM_ID && Number.isFinite(Number(TEXTBEE_SIM_ID)) ? Number(TEXTBEE_SIM_ID) : null;
  const order: (number | null)[] = [];
  if (pinned !== null) order.push(pinned);
  for (const sim of device.sims) if (!order.includes(sim)) order.push(sim);
  return order.length > 0 ? order : [null];
}

function batchIdFrom(result: Record<string, unknown> | undefined): string | undefined {
  if (!result) return undefined;
  const found = [result.smsBatchId, result.batchId, result.messageId, result.id]
    .find((v) => typeof v === 'string' && v.length > 0);
  return found as string | undefined;
}

/**
 * Watch the batch until the phone reports a final state. A send that is still
 * unconfirmed when the window closes is reported as not confirmed, so the
 * caller can fall back instead of claiming it went out.
 */
async function watchTextbeeBatch(batchId: string): Promise<Partial<SmsAttempt>> {
  const deadline = Date.now() + TEXTBEE_WATCH_MS;
  let sentSeen = false;
  while (Date.now() < deadline) {
    await sleep(TEXTBEE_POLL_MS);
    try {
      const query = new URLSearchParams({ smsBatchId: batchId, limit: '1' });
      const res = await timedFetch(`${TEXTBEE_BASE}/messages?${query}`, {
        headers: { 'x-api-key': TEXTBEE_API_KEY! },
      });
      if (!res.ok) continue;
      const body = await res.json().catch(() => null);
      const msg = body?.data?.[0] as Record<string, unknown> | undefined;
      const status = String(msg?.status ?? '');
      if (status === 'delivered') return { status: 'delivered' };
      if (status === 'failed') {
        return {
          status: 'failed',
          error_kind: 'device_send_failed',
          error_code: msg?.errorCode ? String(msg.errorCode) : undefined,
          error_name: msg?.errorName ? String(msg.errorName) : undefined,
        };
      }
      if (status === 'sent') sentSeen = true;
    } catch {
      // Keep watching until the deadline.
    }
  }
  // "sent" means the carrier accepted it; the handset receipt may lag.
  return sentSeen ? { status: 'sent' } : { status: 'failed', error_kind: 'not_confirmed' };
}

async function sendViaTextbee(to: string, text: string, attempts: SmsAttempt[]): Promise<SmsAttempt | null> {
  const device = await resolveTextbeeDevice();
  if (!device) {
    attempts.push({ provider: 'textbee', status: 'failed', error_kind: 'provider_unavailable' });
    return null;
  }
  for (const sim of simOrder(device)) {
    const attempt: SmsAttempt = { provider: 'textbee', status: 'failed', ...(sim !== null ? { sim } : {}) };
    attempts.push(attempt);
    try {
      const res = await timedFetch(`${TEXTBEE_BASE}/send-sms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-api-key': TEXTBEE_API_KEY! },
        body: JSON.stringify({
          recipients: [toE164Ph(to)],
          message: text,
          deviceId: device.id,
          ...(sim !== null ? { simSubscriptionId: sim } : {}),
        }),
      });
      attempt.http_status = res.status;
      if (!res.ok) {
        attempt.error_kind = classifyHttp(res.status);
        // Bad credentials or an exhausted quota affect every SIM alike.
        if (attempt.error_kind === 'invalid_credentials' || attempt.error_kind === 'rate_limited') return null;
        continue;
      }
      const body = await res.json().catch(() => null);
      const result = body?.data as Record<string, unknown> | undefined;
      if (result?.success === false || (typeof result?.failureCount === 'number' && result.failureCount > 0)) {
        attempt.error_kind = 'provider_rejected';
        continue;
      }
      const batchId = batchIdFrom(result);
      attempt.message_id = batchId;
      if (!batchId) {
        attempt.status = 'accepted';
        return attempt;
      }
      Object.assign(attempt, await watchTextbeeBatch(batchId));
      if (attempt.status !== 'failed') return attempt;
    } catch (err) {
      attempt.error_kind = classifyThrown(err);
    }
  }
  return null;
}

// ---------------------------------------------------------------- Semaphore

function semaphoreErrorKind(detail: string, httpStatus?: number): SmsErrorKind {
  const d = detail.toLowerCase();
  if (d.includes('not yet been approved')) return 'account_not_approved';
  if (d.includes('credit') || d.includes('balance')) return 'insufficient_credits';
  if (d.includes('sender')) return 'invalid_sender';
  if (d.includes('number')) return 'invalid_recipient';
  if (d.includes('apikey') || d.includes('api key') || d.includes('unauthor')) return 'invalid_credentials';
  return httpStatus ? classifyHttp(httpStatus) : 'provider_rejected';
}



/**
 * Poll the message status until the network accepts or rejects it. A message
 * still queued when the window closes counts as accepted, not delivered.
 */
async function watchSemaphoreMessage(id: string): Promise<Partial<SmsAttempt>> {
  const deadline = Date.now() + SEMAPHORE_WATCH_MS;
  let last = 'Queued';
  while (Date.now() < deadline) {
    await sleep(SEMAPHORE_POLL_MS);
    try {
      const res = await timedFetch(`https://api.semaphore.co/api/v4/messages/${encodeURIComponent(id)}?apikey=${encodeURIComponent(SEMAPHORE_API_KEY!)}`);
      if (!res.ok) continue;
      const body = await res.json().catch(() => null) as Record<string, unknown> | null;
      const recipients = Array.isArray(body?.recipients) ? (body!.recipients as Record<string, unknown>[]) : [];
      const status = String(recipients[0]?.status ?? body?.status ?? last);
      last = status;
      if (status === 'Sent') return { status: 'sent' };
      if (status === 'Failed' || status === 'Refunded') {
        return { status: 'failed', error_kind: 'provider_rejected', error_name: status };
      }
    } catch {
      // Keep watching until the deadline.
    }
  }
  // Queued/Pending: the provider has it but the network has not confirmed.
  return last === 'Queued' || last === 'Pending'
    ? { status: 'accepted' }
    : { status: 'failed', error_kind: 'not_confirmed', error_name: last };
}

async function sendViaSemaphore(to: string, text: string, attempts: SmsAttempt[]): Promise<SmsAttempt | null> {
  const attempt: SmsAttempt = { provider: 'semaphore', status: 'failed' };
  attempts.push(attempt);
  try {
    const res = await timedFetch('https://api.semaphore.co/api/v4/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        apikey: SEMAPHORE_API_KEY,
        number: to,
        message: text,
        ...(SEMAPHORE_SENDER ? { sendername: SEMAPHORE_SENDER } : {}),
      }),
    });
    attempt.http_status = res.status;
    const raw = await res.text().catch(() => '');
    if (!res.ok) {
      attempt.error_kind = res.status >= 500 || res.status === 429
        ? classifyHttp(res.status)
        : semaphoreErrorKind(raw, res.status);
      attempt.error_detail = safeDetail(raw);
      return null;
    }
    const data = (() => { try { return JSON.parse(raw); } catch { return null; } })();
    const first = Array.isArray(data) ? data[0] : null;
    // Semaphore answers 200 with a validation object when the request is refused.
    if (!first) {
      attempt.error_kind = semaphoreErrorKind(raw);
      attempt.error_detail = safeDetail(raw);
      return null;
    }
    const status = String(first.status ?? '').toLowerCase();
    if (status === 'failed' || status === 'refunded') {
      attempt.error_kind = 'provider_rejected';
      attempt.error_name = status;
      return null;
    }
    const id = first.message_id ?? first.messageId;
    attempt.message_id = id !== undefined ? String(id) : undefined;
    if (attempt.message_id) Object.assign(attempt, await watchSemaphoreMessage(attempt.message_id));
    else attempt.status = 'accepted';
    return attempt.status === 'failed' ? null : attempt;
  } catch (err) {
    attempt.error_kind = classifyThrown(err);
    return null;
  }
}

/** The attempt trail without message ids, safe to store in the audit log. */
export function auditAttempts(report: SmsReport) {
  return report.attempts.map(({ provider, sim, status, http_status, error_kind, error_code, error_name, error_detail }) =>
    ({ provider, sim, status, http_status, error_kind, error_code, error_name, error_detail }));
}

/**
 * Send a text to a normalised 09XXXXXXXXX number through MessageCore, then
 * through any opted-in fallbacks in the order listed. Success is only reported
 * once a provider confirms the message; the attempt trail is returned for
 * audit logging.
 */
export async function sendSms(to: string, text: string): Promise<SmsReport> {
  const attempts: SmsAttempt[] = [];
  if (!smsConfigured()) return { ok: false, status: 'not_configured', attempts };

  const chain: (() => Promise<SmsAttempt | null>)[] = [];
  if (messagecoreReady()) chain.push(() => sendViaMessagecore(to, text, attempts));
  for (const name of EXTRA_PROVIDERS) {
    if (name === 'semaphore' && semaphoreReady() && !attempts.some((a) => a.provider === 'semaphore')) {
      chain.push(() => sendViaSemaphore(to, text, attempts));
    }
    if (name === 'smsgate' && smsgateReady() && !attempts.some((a) => a.provider === 'smsgate')) {
      chain.push(() => sendViaSmsgate(to, text, attempts));
    }
    if (name === 'textbee' && textbeeReady() && !attempts.some((a) => a.provider === 'textbee')) {
      chain.push(() => sendViaTextbee(to, text, attempts));
    }
    if (name === 'messagecore' && messagecoreReady() && !attempts.some((a) => a.provider === 'messagecore')) {
      chain.push(() => sendViaMessagecore(to, text, attempts));
    }
  }

  let winner: SmsAttempt | null = null;
  for (const step of chain) {
    winner = await step();
    if (winner) break;
  }

  if (!winner && attempts.length === 0) {
    // Credentials exist but no provider is enabled on the default path, so the
    // audit trail has to say why nothing was tried.
    attempts.push({
      provider: messagecoreReady() ? 'messagecore' : semaphoreReady() ? 'semaphore' : 'smsgate',
      status: 'failed',
      error_kind: 'provider_unavailable',
      error_name: 'not_enabled',
      error_detail: 'Provider credentials exist but SMS_FALLBACK_PROVIDERS does not enable it',
    });
  }

  const report: SmsReport = winner
    ? { ok: true, status: winner.status as SmsReport['status'], provider: winner.provider, messageId: winner.message_id, attempts }
    : { ok: false, status: 'failed', attempts };

  console.log('[sms] delivery', {
    to: maskPhone(to),
    ok: report.ok,
    status: report.status,
    attempts: auditAttempts(report),
  });
  return report;
}
