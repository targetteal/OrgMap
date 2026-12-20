-- Fingerprint independently measured after 963 in two disposable local PostgreSQL 18 databases.
DO $$
DECLARE
  reviewed constant text := 'e60bb0f6e3692cbe6da9754a749b5d0d77c9b54b4e1d448ac1d2a810519884b8';
  source_digest constant text := '5a01616cf4e99c903bd84fae13d1d867c996618de1f88c2a0e9d4dc6d5bf5881';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '60043d1899d98e85730bdb6a4075cdbc961d5b32b2f0f76b6e055f17d7f2901c'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '0c349970ee98dd029a8b10aca93e2260467d1d0001bdb7b4eb4aa60fd41d4818' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
