-- Baseline for the tenant-owned formal organization plugins.
DO $$
DECLARE
  reviewed constant text := 'af56dd8d426f90148bf5ebb7bac5f9e4f2ccf9918d02eec46670af33b236ca19';
  source_digest constant text := '6eebace96000f232c89237cd4d5a8a2f3939c9b2e67edd41d95e6eefaaa4501d';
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
