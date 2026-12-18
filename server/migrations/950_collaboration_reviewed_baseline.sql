-- Fingerprint independently measured after 949 in two disposable local databases.
DO $$
DECLARE
  reviewed constant text := '32f8aca357513a0e20f9245b25dc0bf7df0aaf8663fa68e962bb6c34d72054f3';
  source_digest constant text := '7cabe56f39ede922d1f35b05365205ea948dd7c98d24d69d9bb101ff491a68bb';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'ac898e4364b9b9467be1f6f0c57aabdb9f25b829bb451970c815b91136ab3627'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '9d14d6f8b4a7e3e053ffd0764033807b88736b128c0ca0b21625a45b07d46019' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
