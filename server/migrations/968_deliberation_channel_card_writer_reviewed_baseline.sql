-- Fingerprint independently measured after 967 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := '9ca9889012fdd9fef7bffb4eda20b783f687023fa0d29aba58227e0aebaf218b';
  source_digest constant text := 'd21f7a708c50495f1d5e6d8807070e692f1240d6ab9b421906f79ccb9eb553ce';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '9abf176c02455b985068f098657dac757c838a1f9938746cdbdbb925b79264b8'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '2f43625e36d39d20c0787c188b36efee74a85a318852c91758292e9c66ddefdc' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
