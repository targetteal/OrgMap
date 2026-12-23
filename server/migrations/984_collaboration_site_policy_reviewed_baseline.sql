DO $$
DECLARE
  reviewed constant text := '687e0226db798d50411651f972f0af8e23e04a1d441da2e116e74789c8ce54dd';
  source_digest constant text := 'bfcf2a889cbab4128592feb0d5d23a33609fe8030810c5e225c20797a11af389';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'e1357d17446e7717023fb35ce208156790f2301459fdc5ef8b8e4bec6e3b7d22'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '182ab3fd04bebd82c1009e663f214d21667f282f4a8d5d282c90b50263892289' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
