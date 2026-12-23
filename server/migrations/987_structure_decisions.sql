-- Organizational authority descriptions grant no application privileges.
-- Separate one tenant's records and retain reviewed rounds when occupants change.
CREATE TABLE structure_decisions (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('AUTHORITY','LINK','DECISION')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, id)
);
CREATE INDEX structure_decisions_timeline ON structure_decisions (organization_id, updated_at DESC, id);
ALTER TABLE structure_decisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_decisions FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON structure_decisions
  USING (organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid)
  WITH CHECK (organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON structure_decisions TO orgmap_app;

-- Include this set in the same bounded maintenance phase as the formal map,
-- with no changes to active tenant permissions or existing decision records.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := '''organogram_captures'',''organogram_journal''';
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)',
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'STRUCTURE_DECISIONS_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,marker,'''structure_decisions'','||marker);
  END LOOP;
END $migration$;
