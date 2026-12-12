-- Fingerprint independently measured after 947 in two disposable local databases.
DO $$
DECLARE
  reviewed constant text := 'ac898e4364b9b9467be1f6f0c57aabdb9f25b829bb451970c815b91136ab3627';
  source_digest constant text := '9d14d6f8b4a7e3e053ffd0764033807b88736b128c0ca0b21625a45b07d46019';
  prior record;
BEGIN
  PERFORM pg_advisory_xact_lock(730184);
  IF public.orgmap_deletion_schema_fingerprint_internal() IS DISTINCT FROM reviewed THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_SCHEMA_MISMATCH' USING ERRCODE='55000';
  END IF;
  SELECT fingerprint,reviewed_snapshot_sha256 INTO prior
    FROM public.organization_deletion_schema_baseline WHERE singleton FOR UPDATE;
  IF NOT FOUND OR prior.fingerprint IS DISTINCT FROM 'ad14da07cee4ebf73566b6dceb6c506790e459d0120de3f87c4bf80e22847f6a'
    OR prior.reviewed_snapshot_sha256 IS DISTINCT FROM 'f0945012aefce28d53349c5167b0c3bb33da19efba9197f09a1b71fe28586b3b' THEN
    RAISE EXCEPTION 'DELETION_REVIEWED_BASELINE_CONFLICT' USING ERRCODE='55000';
  END IF;
  UPDATE public.organization_deletion_schema_baseline
    SET fingerprint=reviewed,reviewed_snapshot_sha256=source_digest WHERE singleton;
END $$;
