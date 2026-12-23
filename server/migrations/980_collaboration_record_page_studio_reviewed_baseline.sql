DO $$
DECLARE
  reviewed constant text := '59025b88fcd578466136f3b434b62b91ab45e30bc94206ea29c982adf3bd92c2';
  source_digest constant text := '09d6bcb2fd4a24ed0f2c4026cfadae8c743e299d76b2db668e0270df8bac6552';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'c9fe5cbb2aed5bc92af92f84db9d2d596b04c7c65b4993d44ff8c42a9e9772b6'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'bbfa9320665694bb45e64a6e32ee0807ae58ef101af1be73da9364e260c14ed3' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
