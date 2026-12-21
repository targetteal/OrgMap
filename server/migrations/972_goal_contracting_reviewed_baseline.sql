-- Fingerprint measured after 971 in two disposable PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := '62aa7eb1deb0457749e63d69a3afbcea85e64f54814d359f1a29651dba7e9a72';
  source_digest constant text := 'fd6085a750e74902fc9c88d75b2c70efa113b42c0d55e0f533a81cd68fa54664';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'eed4f610b68509b0f0365310b6ae9224e50eae7cb2d80b60a2525ff9566dba45'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'e2262059b3c9a8d5cd14931ef294e66b44066c375520e25a59f2fb997ae44297' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
