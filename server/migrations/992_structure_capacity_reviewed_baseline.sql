DO $$
DECLARE
  reviewed constant text := '2a0bdbd37750179799aa21685402c73a688c9c448cc14e855ed9192503eddf3a';
  source_digest constant text := '94616700bce95108cc2de037c0871df4e17b8d838f1dac8148a62c5c3a4adcbd';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'b792c7e18f2db4103275370a22eec8fdea9c71be5b7efd1ed3d7d3c50ddd9a75'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'f88d066be38f9c43da5de65b72407da284714181ef511e5ef998757c73abec0e' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
