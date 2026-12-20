-- Fingerprint independently measured after 955 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := 'bde440c4615a64ae4b67a0154814214d3b73c5b79ba5cb31f90fc0eb7aa1833c';
  source_digest constant text := 'f76becf2eec124512e5817cc33a6008849efe297bf074340c2055027b7a9643a';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'f0ecad547a8f7ef40d00155ff1522e22bf954454bcbeb6c02a4c56a7996096dc'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '77800263ba35719694a4bb9800849600a79c25496ad4686c6070800d3f20838d' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
