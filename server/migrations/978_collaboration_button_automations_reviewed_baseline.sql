DO $$
DECLARE
  reviewed constant text := 'c9fe5cbb2aed5bc92af92f84db9d2d596b04c7c65b4993d44ff8c42a9e9772b6';
  source_digest constant text := 'bbfa9320665694bb45e64a6e32ee0807ae58ef101af1be73da9364e260c14ed3';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'ac62f06d719e1d73815a9e01ffe7dd1d48c78373b41bc6cbd5f1296c134814cd'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '441cd0b6100db1a877ce9c3c7713c487c724b6106a30c455a4e0c68c7644fc60' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
