DO $$
DECLARE
  reviewed constant text := 'd4825a259015f9168e5c8900bda39a58bc1b2dcbf81d33f5cc765777c8542fa5';
  source_digest constant text := '11c54ed6f3942497a8a4e3fdcbdb686893719cb380149cff4a170027847390fc';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'af56dd8d426f90148bf5ebb7bac5f9e4f2ccf9918d02eec46670af33b236ca19'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '6eebace96000f232c89237cd4d5a8a2f3939c9b2e67edd41d95e6eefaaa4501d' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
