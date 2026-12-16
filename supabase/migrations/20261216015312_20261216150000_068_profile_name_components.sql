/*
# Separate name fields for profiles (first / middle / last / suffix)

1. New Columns
- `profiles.first_name` (text, NOT NULL, default '') - given name. Required for new registrations.
- `profiles.middle_name` (text, NOT NULL, default '') - optional middle name or maiden name.
- `profiles.last_name` (text, NOT NULL, default '') - family name. Required for new registrations.
- `profiles.suffix_name` (text, NOT NULL, default '') - optional suffix such as Jr., Sr., III.

2. Modified Tables
- `profiles`: the four columns above. The existing `full_name` column is KEPT
  and stays the single display value used everywhere in the app; it is now
  derived from the components (and re-split when a legacy write changes only
  `full_name`). Nothing is deleted and no existing row is lost.

3. Data migration (backfill)
- Every existing profile's current `full_name` is parsed once into the four
  components. The last token is treated as the suffix when it is Jr / Sr /
  II / III / IV; otherwise the first token becomes the first name, the last
  token the last name, and anything in between the middle name. A single-word
  name keeps all of it as the first name. The original `full_name` text is
  never altered.

4. Security changes
- SELECT on the new columns granted to anon and authenticated (matching the
  existing read grants on `full_name`).
- UPDATE on the new columns granted to authenticated (profile self-editing)
  and to service_role (account-admin edge function), consistent with the
  existing column-scoped write grants.

5. Important notes
- A BEFORE trigger `sync_profile_name_components` keeps `full_name` and the
  components in sync server-side:
  * If any component changes, `full_name` is recomposed from them.
  * If only `full_name` changes (legacy/server paths such as registration
    RPCs and account creation), the new value is split back into components.
  * Clients can therefore keep writing either shape; the database is the
    source of truth. No existing authentication, role, or RPC behavior
    changes: those paths continue to write `full_name` and now also populate
    the components automatically.
*/

ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS first_name text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS middle_name text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_name text NOT NULL DEFAULT '';
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS suffix_name text NOT NULL DEFAULT '';

-- ------------------------------------------------------------------
-- One-time backfill: parse each existing full_name into components
-- ------------------------------------------------------------------
DO $$
DECLARE
  r record;
  toks text[];
  n int;
  v_suffix text;
BEGIN
  FOR r IN SELECT id, full_name FROM public.profiles LOOP
    toks := array(
      SELECT btrim(t) FROM unnest(string_to_array(coalesce(r.full_name, ''), ' ')) AS t
      WHERE btrim(t) <> ''
    );
    n := coalesce(array_length(toks, 1), 0);
    v_suffix := '';
    IF n >= 2 AND lower(rtrim(toks[n], '.')) IN ('jr', 'sr', 'ii', 'iii', 'iv') THEN
      v_suffix := toks[n];
      toks := toks[1:n-1];
      n := n - 1;
    END IF;
    UPDATE public.profiles
       SET first_name = CASE WHEN n >= 1 THEN toks[1] ELSE '' END,
           middle_name = CASE WHEN n >= 3 THEN array_to_string(toks[2:n-1], ' ') ELSE '' END,
           last_name = CASE WHEN n >= 2 THEN toks[n] ELSE '' END,
           suffix_name = v_suffix
     WHERE id = r.id;
  END LOOP;
END $$;

-- ------------------------------------------------------------------
-- Server-side sync between the components and full_name
-- ------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_profile_name_components()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  toks text[];
  n int;
  v_suffix text;
  comps_changed boolean;
  fname_changed boolean;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    comps_changed :=
      NEW.first_name IS DISTINCT FROM OLD.first_name OR
      NEW.middle_name IS DISTINCT FROM OLD.middle_name OR
      NEW.last_name IS DISTINCT FROM OLD.last_name OR
      NEW.suffix_name IS DISTINCT FROM OLD.suffix_name;
    fname_changed := NEW.full_name IS DISTINCT FROM OLD.full_name;
    IF comps_changed THEN
      NEW.full_name := concat_ws(' ',
        nullif(btrim(NEW.first_name), ''),
        nullif(btrim(NEW.middle_name), ''),
        nullif(btrim(NEW.last_name), ''),
        nullif(btrim(NEW.suffix_name), ''));
      RETURN NEW;
    ELSIF NOT fname_changed THEN
      RETURN NEW;
    END IF;
    -- full_name changed without any component change: fall through and split it.
  ELSE
    IF coalesce(btrim(NEW.first_name), '') <> '' OR coalesce(btrim(NEW.last_name), '') <> ''
       OR coalesce(btrim(NEW.middle_name), '') <> '' OR coalesce(btrim(NEW.suffix_name), '') <> '' THEN
      NEW.full_name := concat_ws(' ',
        nullif(btrim(NEW.first_name), ''),
        nullif(btrim(NEW.middle_name), ''),
        nullif(btrim(NEW.last_name), ''),
        nullif(btrim(NEW.suffix_name), ''));
      RETURN NEW;
    END IF;
  END IF;

  -- Split NEW.full_name into its components.
  toks := array(
    SELECT btrim(t) FROM unnest(string_to_array(coalesce(NEW.full_name, ''), ' ')) AS t
    WHERE btrim(t) <> ''
  );
  n := coalesce(array_length(toks, 1), 0);
  v_suffix := '';
  IF n >= 2 AND lower(rtrim(toks[n], '.')) IN ('jr', 'sr', 'ii', 'iii', 'iv') THEN
    v_suffix := toks[n];
    toks := toks[1:n-1];
    n := n - 1;
  END IF;
  NEW.first_name := CASE WHEN n >= 1 THEN toks[1] ELSE '' END;
  NEW.middle_name := CASE WHEN n >= 3 THEN array_to_string(toks[2:n-1], ' ') ELSE '' END;
  NEW.last_name := CASE WHEN n >= 2 THEN toks[n] ELSE '' END;
  NEW.suffix_name := v_suffix;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_profile_name_components ON public.profiles;
CREATE TRIGGER trg_sync_profile_name_components
BEFORE INSERT OR UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.sync_profile_name_components();

-- ------------------------------------------------------------------
-- Grants (column-scoped, matching the existing profile grants)
-- ------------------------------------------------------------------
GRANT SELECT (first_name, middle_name, last_name, suffix_name) ON public.profiles TO anon, authenticated;
GRANT UPDATE (first_name, middle_name, last_name, suffix_name) ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE (first_name, middle_name, last_name, suffix_name) ON public.profiles TO service_role;