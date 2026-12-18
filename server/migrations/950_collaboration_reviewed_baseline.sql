-- Fingerprint independently measured after 949 in two disposable local databases.
DO $$
DECLARE
  reviewed constant text := '0ad5bcd24ae28b3c376206c8bcf26bce39db2badd2d765ff0b49bd6d873924e7';
  source_digest constant text := 'd6591fe0652306c0e7f096cd3d28f664956790b2e24d639429df66ff58349ce3';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'ac898e4364b9b9467be1f6f0c57aabdb9f25b829bb451970c815b91136ab3627'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM '9d14d6f8b4a7e3e053ffd0764033807b88736b128c0ca0b21625a45b07d46019' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
