-- Fingerprint independently measured after 951 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := 'b1a23317cc2195c2a29f5116e15fdf018faae4f0470be043a65b597d543c5d6a';
  source_digest constant text := '231c93031f7db0e4ac93abc1abc13edc5928a6b9c400ece6cbb2042835e43c8d';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '32f8aca357513a0e20f9245b25dc0bf7df0aaf8663fa68e962bb6c34d72054f3'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '7cabe56f39ede922d1f35b05365205ea948dd7c98d24d69d9bb101ff491a68bb' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
