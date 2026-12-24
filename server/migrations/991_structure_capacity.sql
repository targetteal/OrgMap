-- A weekly plan is private to the subject and authorized planners.
CREATE TABLE structure_capacity (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL,
  member_id uuid NOT NULL,
  week_start date NOT NULL CHECK (extract(isodow from week_start) = 1),
  version integer NOT NULL CHECK (version > 0),
  document jsonb NOT NULL CHECK (jsonb_typeof(document) = 'object'),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, member_id, week_start)
);
ALTER TABLE structure_capacity ENABLE ROW LEVEL SECURITY;
ALTER TABLE structure_capacity FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON structure_capacity
  USING (organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid)
  WITH CHECK (organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid);
GRANT SELECT,INSERT,UPDATE ON structure_capacity TO orgmap_app;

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
      RAISE EXCEPTION 'STRUCTURE_CAPACITY_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,marker,'''structure_capacity'','||marker);
  END LOOP;
END $migration$;
