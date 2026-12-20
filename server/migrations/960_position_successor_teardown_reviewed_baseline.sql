DO $$
DECLARE
  reviewed constant text := 'a92c2328dc2f7e4c9d04f1301da848e224a92a66d945b5f6d8c1fe79c7028f90';
  source_digest constant text := '26c0498b28d786bce18a76ec83bbdd6314f7b8b0faa5017e54ddc2747ea292af';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'd4825a259015f9168e5c8900bda39a58bc1b2dcbf81d33f5cc765777c8542fa5'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '11c54ed6f3942497a8a4e3fdcbdb686893719cb380149cff4a170027847390fc' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
