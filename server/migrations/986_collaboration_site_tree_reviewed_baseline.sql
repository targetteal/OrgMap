DO $$
DECLARE
  reviewed constant text := 'c1417d4af9f72143779316cd35fbaef0c2d93d238cb5edbb045a7a177f8dc229';
  source_digest constant text := '8856e08820624f06bb011040207e386a3eb4fa59bceee9aebb80a02f654a0898';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '687e0226db798d50411651f972f0af8e23e04a1d441da2e116e74789c8ce54dd'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'bfcf2a889cbab4128592feb0d5d23a33609fe8030810c5e225c20797a11af389' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
