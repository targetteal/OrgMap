DO $$
DECLARE
  reviewed constant text := 'e1357d17446e7717023fb35ce208156790f2301459fdc5ef8b8e4bec6e3b7d22';
  source_digest constant text := '182ab3fd04bebd82c1009e663f214d21667f282f4a8d5d282c90b50263892289';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM '59025b88fcd578466136f3b434b62b91ab45e30bc94206ea29c982adf3bd92c2'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '09d6bcb2fd4a24ed0f2c4026cfadae8c743e299d76b2db668e0270df8bac6552' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
