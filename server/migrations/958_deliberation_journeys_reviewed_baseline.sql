-- Fingerprint independently measured after 957 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := '9d8845919882ab101b78f8ef5426479998ff7bedc84ecb0577060e94880ccc37';
  source_digest constant text := '6b839ecd09a2c7a3ce10c961ea46d8c841119dfb282702a3a55d5ce901a5049d';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'bde440c4615a64ae4b67a0154814214d3b73c5b79ba5cb31f90fc0eb7aa1833c'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'f76becf2eec124512e5817cc33a6008849efe297bf074340c2055027b7a9643a' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
