DO $$
DECLARE
  reviewed constant text := '4e2e37ba7b456bfab42cad3e5b2c18e949309a93933a28bb1f03763ce99f21f6';
  source_digest constant text := '457b88471f10b616f7e5f34374298ff86e3066c9b5d7c63c1511fdda7bb48e2a';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'c1417d4af9f72143779316cd35fbaef0c2d93d238cb5edbb045a7a177f8dc229'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '8856e08820624f06bb011040207e386a3eb4fa59bceee9aebb80a02f654a0898' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
