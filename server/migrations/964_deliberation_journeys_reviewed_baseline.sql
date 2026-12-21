-- Fingerprint independently measured after 963 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := '7f87765cfd3e1b5c54bc843deeb3526740c794a8dedb2819d874c472b482eeb8';
  source_digest constant text := '3b75bee55b794a7a39c3464c79fe7832f8a39b98a7714faaa3d734304adbe239';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '2306f94b4e556308fc6ec37c845fe45bb464656f5d40562b5223cc2bf02bdd4e'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '3eb4a89cc8f7035e7c464f9992b18ab8fa72709e3ce85c863a221e0730858314' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
