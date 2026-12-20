-- Fingerprint independently measured after 961 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := '60043d1899d98e85730bdb6a4075cdbc961d5b32b2f0f76b6e055f17d7f2901c';
  source_digest constant text := '0c349970ee98dd029a8b10aca93e2260467d1d0001bdb7b4eb4aa60fd41d4818';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '7365c3b7b21eb8737ab7747beb3d31b6636b6910cd2e240d448b0cd996e36c79'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'e1d7acd9848bb50e267cc6bd330cc024999a258b04be127897eb5d5cd46da0d2' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
