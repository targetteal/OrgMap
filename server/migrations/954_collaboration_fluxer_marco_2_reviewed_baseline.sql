-- Fingerprint independently measured after 953 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := 'f0ecad547a8f7ef40d00155ff1522e22bf954454bcbeb6c02a4c56a7996096dc';
  source_digest constant text := '77800263ba35719694a4bb9800849600a79c25496ad4686c6070800d3f20838d';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'b1a23317cc2195c2a29f5116e15fdf018faae4f0470be043a65b597d543c5d6a'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '231c93031f7db0e4ac93abc1abc13edc5928a6b9c400ece6cbb2042835e43c8d' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
