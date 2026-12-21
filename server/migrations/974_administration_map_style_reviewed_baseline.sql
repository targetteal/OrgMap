-- Fingerprint measured after 973 in two disposable PostgreSQL 18 databases.
-- Reviewed by Ravi Resck on 2026-12-21; see reviewed/administration-map-style-974.json.
DO $$
DECLARE
  reviewed constant text := '3c9efb9e50a30084ba8cfaee5dbb4aff47cb950e4bb87f3590d3387d71fc1a1e';
  source_digest constant text := '6316acca937e5839b90bd4d5f50240143d93f2ad34032439c27251dd6cb2cee3';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '62aa7eb1deb0457749e63d69a3afbcea85e64f54814d359f1a29651dba7e9a72'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'fd6085a750e74902fc9c88d75b2c70efa113b42c0d55e0f533a81cd68fa54664' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
