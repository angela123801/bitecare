import { createClient } from '@supabase/supabase-js';
import { supabaseAnonKey, supabaseUrl } from '@/config/supabaseEnv';

/*
 * The single Supabase client for the whole application.
 *
 * Importing this module pulls in @supabase/supabase-js, so it should only be
 * reached from code that genuinely talks to the backend. The public landing
 * pages import `@/config/supabaseEnv` instead, which keeps the client out of
 * the entry bundle and off the first paint.
 */

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
