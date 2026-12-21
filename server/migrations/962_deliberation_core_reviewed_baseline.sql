-- Fingerprint independently measured after 961 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := '2306f94b4e556308fc6ec37c845fe45bb464656f5d40562b5223cc2bf02bdd4e';
  source_digest constant text := '3eb4a89cc8f7035e7c464f9992b18ab8fa72709e3ce85c863a221e0730858314';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'a92c2328dc2f7e4c9d04f1301da848e224a92a66d945b5f6d8c1fe79c7028f90'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '26c0498b28d786bce18a76ec83bbdd6314f7b8b0faa5017e54ddc2747ea292af' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
