-- Fingerprint independently measured after 969 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := 'eed4f610b68509b0f0365310b6ae9224e50eae7cb2d80b60a2525ff9566dba45';
  source_digest constant text := 'e2262059b3c9a8d5cd14931ef294e66b44066c375520e25a59f2fb997ae44297';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '9ca9889012fdd9fef7bffb4eda20b783f687023fa0d29aba58227e0aebaf218b'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'd21f7a708c50495f1d5e6d8807070e692f1240d6ab9b421906f79ccb9eb553ce' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
