import { DEFAULT_SUPABASE_ANON_KEY, DEFAULT_SUPABASE_URL } from '@/config/supabaseDefaults';

/*
 * Supabase connection settings, kept in a module that imports nothing heavy.
 *
 * `@supabase/supabase-js` is about 120 kB and was previously pulled into the
 * entry bundle just so main.tsx could ask "are the settings present?". The
 * public landing page never queries Supabase, so it should not pay for the
 * client at all. Splitting the settings out means only the modules that
 * actually build a client import the library.
 */

const envUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const envAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

// Environment settings win, so a build can be pointed at another Supabase
// project. Otherwise the committed public defaults are used, which is what
// keeps a build on a host with no environment variables (Cloudflare Pages)
// working instead of rendering the "Configuration Required" screen.
export const supabaseUrl = envUrl || DEFAULT_SUPABASE_URL;
export const supabaseAnonKey = envAnonKey || DEFAULT_SUPABASE_ANON_KEY;

// Kept so the entry point still renders a helpful screen rather than a blank
// page if the values above are ever emptied. With the defaults committed this
// is always true.
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);
