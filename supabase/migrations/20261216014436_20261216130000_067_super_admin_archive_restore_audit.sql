/*
# Super Admin archive/restore for bite reports with audit trail

1. Modified Functions
- `archive_bite_report(p_report_id uuid, p_archived boolean)`:
  - Now restricted to `super_admin` (was admin or super_admin). Only the
    Super Admin can archive or restore a bite report.
  - Now writes an audit_logs entry on every archive and restore, recording
    the actor, action (`report_archive` / `report_restore`), the report id,
    and the new archived state.
2. Security
- EXECUTE stays granted to `authenticated` only; anon/PUBLIC revoked.
3. Notes
- The archive remains a soft archive: `is_archived` on `bite_reports`,
  no rows deleted, all patient data, photos, treatment and vaccination
  records preserved.
*/

CREATE OR REPLACE FUNCTION public.archive_bite_report(p_report_id uuid, p_archived boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  caller_role text;
BEGIN
  caller_role := COALESCE(
    auth.jwt() -> 'app_metadata' ->> 'role',
    (SELECT role FROM public.profiles WHERE id = auth.uid()),
    'user'
  );
  IF caller_role NOT IN ('super_admin') THEN
    RAISE EXCEPTION 'Only the Super Admin may archive or restore bite reports';
  END IF;

  IF p_archived THEN
    UPDATE public.bite_reports
       SET is_archived = true,
           archived_at = now(),
           archived_by = auth.uid()
     WHERE id = p_report_id;
  ELSE
    UPDATE public.bite_reports
       SET is_archived = false,
           archived_at = NULL,
           archived_by = NULL
     WHERE id = p_report_id;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
  VALUES (
    auth.uid(),
    CASE WHEN p_archived THEN 'report_archive' ELSE 'report_restore' END,
    'bite_report',
    p_report_id,
    jsonb_build_object('is_archived', p_archived)
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.archive_bite_report(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_bite_report(uuid, boolean) TO authenticated;
