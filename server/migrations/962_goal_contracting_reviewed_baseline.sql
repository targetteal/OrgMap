DO $$
DECLARE
  reviewed constant text := '02bf57628d8815ec921daf611c4126bc0b8a9897a8ca8d5eaa6d6a4e9da901b3';
  source_digest constant text := '770547699e6c83237ee0c9fa4dd3277e1b6bb1a2afa142538d2622e963560893';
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
