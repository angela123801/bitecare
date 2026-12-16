/*
# Super Admin permanent report deletion tool

1. New Functions
- `super_admin_delete_report(p_report_id uuid, p_reason text)` (SECURITY DEFINER, returns jsonb)
  - Permanently deletes one bite report and everything attached to it:
    vaccination records, assignment history, status history, photo records,
    and notifications that reference the report.
  - Caller must be a `super_admin` (checked inside the function; enforced
    server-side, not just in the UI).
  - Works even though Super Admin has view-only RLS on bite reports: the
    function runs with owner rights and is the only sanctioned deletion path.
  - Writes an audit_logs entry (`report_permanent_delete`) recording the
    patient name, reporter, and the supplied reason before deleting.
  - Returns jsonb with the deleted report summary and any storage paths of
    deleted photo records (physical photo files may remain in the
    `bite-photos` bucket and can be removed in the Supabase Dashboard).
2. Security
- GRANT EXECUTE to `authenticated`; REVOKE from `anon`/`PUBLIC` so signed-out
  callers can never invoke it.
- No RLS changes: existing view-only Super Admin policies are untouched.
3. Notes
- Deletion is permanent. The UI asks for a reason and a confirmation.
*/

CREATE OR REPLACE FUNCTION public.super_admin_delete_report(p_report_id uuid, p_reason text DEFAULT '')
RETURNS jsonb AS $$
DECLARE
  v_caller_role text;
  v_report bite_reports;
  v_paths text[];
BEGIN
  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();

  IF v_caller_role IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Unauthorized: only the Super Admin can permanently delete reports';
  END IF;

  SELECT * INTO v_report FROM bite_reports WHERE id = p_report_id;
  IF v_report.id IS NULL THEN
    RAISE EXCEPTION 'Report not found';
  END IF;

  -- Photo storage paths, collected before the cascade removes the rows.
  SELECT coalesce(array_agg(storage_path), '{}') INTO v_paths
  FROM bite_report_photos WHERE report_id = p_report_id;

  -- Notifications that point at this report (they would dangle afterwards).
  DELETE FROM notifications WHERE reference_id = p_report_id;

  -- Audit first: audit_logs rows are never deleted.
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, old_values)
  VALUES (
    auth.uid(),
    'report_permanent_delete',
    'bite_report',
    p_report_id,
    jsonb_build_object(
      'patient_name', v_report.patient_name,
      'reporter_id', v_report.reporter_id,
      'status', v_report.status,
      'reason', p_reason
    )
  );

  -- Cascades to vaccination_records, assignment_history,
  -- bite_report_status_history and bite_report_photos.
  DELETE FROM bite_reports WHERE id = p_report_id;

  RETURN jsonb_build_object(
    'deleted_report_id', p_report_id,
    'patient_name', v_report.patient_name,
    'photo_storage_paths', to_jsonb(v_paths)
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE EXECUTE ON FUNCTION public.super_admin_delete_report(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.super_admin_delete_report(uuid, text) TO authenticated;
