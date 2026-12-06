import { supabase } from '@/lib/supabase';
import type { UserRole } from '@/types';

export interface RoleOption {
  value: UserRole;
  label: string;
  description: string;
}

export const ROLE_OPTIONS: RoleOption[] = [
  { value: 'admin', label: 'Facility Administrator', description: 'Manage their facility, health workers, reports and schedules' },
  { value: 'health_worker', label: 'Health Worker', description: 'Patient care, vaccinations and appointments' },
  { value: 'user', label: 'Resident', description: 'Report bites and view their own records' },
];

/**
 * Roles the signed-in creator is allowed to assign. Mirrors server-side rules:
 * the Super Admin creates no accounts (facilities and residents register
 * themselves), a Facility Administrator creates only Health Workers, and a
 * Health Worker creates only Residents.
 */
export function rolesForCreator(role: UserRole | undefined): UserRole[] {
  if (role === 'admin') return ['health_worker'];
  if (role === 'health_worker') return ['user'];
  return [];
}

export interface CreateAccountResult {
  ok: true;
  user_id: string;
  email: string;
  role: UserRole;
  staff_id: string | null;
  /** Staff ID for staff, mobile number for residents. */
  login_id: string | null;
  requires_verification: boolean;
  provisioning_mode: 'super_admin_exempt' | 'standard';
  otp_sent: boolean;
  destination_masked?: string | null;
}

export interface ResendResult {
  ok: true;
  otp_sent: boolean;
  destination_masked?: string;
}

async function invoke<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('account-admin', { body });

  if (error) {
    let message = error.message || 'Request failed';
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.clone === 'function') {
      try {
        const parsed = await ctx.clone().json();
        if (parsed?.error) message = parsed.error as string;
      } catch {
        // Non-JSON error body; keep the default message.
      }
    }
    throw new Error(message);
  }

  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}

export function createAccount(input: {
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
  password: string;
  requireVerification: boolean;
}): Promise<CreateAccountResult> {
  return invoke<CreateAccountResult>({ action: 'create', ...input });
}

export function resendAccountOtp(userId: string): Promise<ResendResult> {
  return invoke<ResendResult>({ action: 'resend', userId });
}

export function verifyAccountOtp(userId: string, otp: string): Promise<{ ok: boolean }> {
  return invoke<{ ok: boolean }>({ action: 'verify', userId, otp });
}

/** Admin repair for an account whose mobile number is missing or unreachable. */
export function setAccountPhone(userId: string, phone: string): Promise<{ ok: boolean; phone_masked: string }> {
  return invoke<{ ok: boolean; phone_masked: string }>({ action: 'set-phone', userId, phone });
}
