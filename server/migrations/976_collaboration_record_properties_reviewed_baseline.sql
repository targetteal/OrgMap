DO $$
DECLARE
  reviewed constant text := 'ac62f06d719e1d73815a9e01ffe7dd1d48c78373b41bc6cbd5f1296c134814cd';
  source_digest constant text := '441cd0b6100db1a877ce9c3c7713c487c724b6106a30c455a4e0c68c7644fc60';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '3c9efb9e50a30084ba8cfaee5dbb4aff47cb950e4bb87f3590d3387d71fc1a1e'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '6316acca937e5839b90bd4d5f50240143d93f2ad34032439c27251dd6cb2cee3' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
