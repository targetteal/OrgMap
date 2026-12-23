DO $$
DECLARE
  reviewed constant text := 'b792c7e18f2db4103275370a22eec8fdea9c71be5b7efd1ed3d7d3c50ddd9a75';
  source_digest constant text := 'f88d066be38f9c43da5de65b72407da284714181ef511e5ef998757c73abec0e';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '4e2e37ba7b456bfab42cad3e5b2c18e949309a93933a28bb1f03763ce99f21f6'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '457b88471f10b616f7e5f34374298ff86e3066c9b5d7c63c1511fdda7bb48e2a' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
