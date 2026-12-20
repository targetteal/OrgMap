-- Fingerprint independently measured after 959 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := '7365c3b7b21eb8737ab7747beb3d31b6636b6910cd2e240d448b0cd996e36c79';
  source_digest constant text := 'e1d7acd9848bb50e267cc6bd330cc024999a258b04be127897eb5d5cd46da0d2';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '9d8845919882ab101b78f8ef5426479998ff7bedc84ecb0577060e94880ccc37'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '6b839ecd09a2c7a3ce10c961ea46d8c841119dfb282702a3a55d5ce901a5049d' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
