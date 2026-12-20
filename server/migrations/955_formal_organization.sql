CREATE TABLE position_profiles (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL,
  title text NOT NULL, family text NOT NULL, grade text NOT NULL DEFAULT '',
  definition jsonb NOT NULL, field_values jsonb NOT NULL DEFAULT '{}',
  salary jsonb, template text NOT NULL DEFAULT 'CLASSIC',
  version integer NOT NULL DEFAULT 1, archived boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id,id)
);
CREATE UNIQUE INDEX position_profiles_active_name ON position_profiles (organization_id,lower(title),lower(family),lower(grade)) WHERE NOT archived;
CREATE TABLE position_profile_fields (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL, label text NOT NULL, type text NOT NULL, required boolean NOT NULL DEFAULT false,
  options jsonb NOT NULL DEFAULT '[]', PRIMARY KEY(organization_id,id),
  CHECK (type IN ('TEXT','NUMBER','DATE','CHOICE','BOOLEAN'))
);
CREATE UNIQUE INDEX position_profile_field_name ON position_profile_fields (organization_id,lower(label));
CREATE TABLE position_profile_revisions (
  organization_id uuid NOT NULL, profile_id uuid NOT NULL, version integer NOT NULL,
  actor_id uuid NOT NULL, at timestamptz NOT NULL DEFAULT now(), data jsonb NOT NULL,
  PRIMARY KEY (organization_id,profile_id,version),
  FOREIGN KEY (organization_id,profile_id) REFERENCES position_profiles(organization_id,id) ON DELETE CASCADE
);
CREATE TABLE organogram_levels (
  organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL,
  name text NOT NULL, depth integer NOT NULL CHECK (depth BETWEEN 0 AND 15),
  PRIMARY KEY (organization_id,id), UNIQUE (organization_id,depth)
);
CREATE TABLE organogram_units (
  organization_id uuid NOT NULL, id uuid NOT NULL, level_id uuid NOT NULL, parent_id uuid,
  name text NOT NULL, abbreviation text NOT NULL DEFAULT '', staff boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id,id),
  FOREIGN KEY (organization_id,level_id) REFERENCES organogram_levels(organization_id,id),
  FOREIGN KEY (organization_id,parent_id) REFERENCES organogram_units(organization_id,id),
  CHECK (parent_id IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX organogram_sibling_name ON organogram_units(organization_id,parent_id,lower(name)) NULLS NOT DISTINCT;
CREATE TABLE organogram_positions (
  organization_id uuid NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL, profile_id uuid,
  reports_to uuid, label text NOT NULL, head boolean NOT NULL DEFAULT false,
  PRIMARY KEY (organization_id,id),
  FOREIGN KEY (organization_id,unit_id) REFERENCES organogram_units(organization_id,id),
  FOREIGN KEY (organization_id,reports_to) REFERENCES organogram_positions(organization_id,id),
  CHECK (reports_to IS DISTINCT FROM id)
);
CREATE UNIQUE INDEX organogram_one_head ON organogram_positions(organization_id,unit_id) WHERE head;
CREATE TABLE organogram_occupancies (
  organization_id uuid NOT NULL, id uuid NOT NULL, position_id uuid NOT NULL, member_id uuid NOT NULL,
  starts_at timestamptz NOT NULL DEFAULT now(), ends_at timestamptz,
  PRIMARY KEY (organization_id,id),
  FOREIGN KEY (organization_id,position_id) REFERENCES organogram_positions(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id),
  CHECK (ends_at IS NULL OR ends_at >= starts_at)
);
CREATE UNIQUE INDEX organogram_one_occupant ON organogram_occupancies(organization_id,position_id) WHERE ends_at IS NULL;
CREATE TABLE organogram_journal (
  organization_id uuid NOT NULL REFERENCES organizations(id), revision bigint GENERATED ALWAYS AS IDENTITY,
  actor_id uuid NOT NULL, kind text NOT NULL, at timestamptz NOT NULL DEFAULT now(), data jsonb NOT NULL,
  PRIMARY KEY (organization_id,revision)
);
CREATE TABLE organogram_captures (
  organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL,
  label text NOT NULL, data jsonb NOT NULL, captured_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id,id)
);
CREATE TABLE organogram_imports (
  organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL,
  source_name text NOT NULL, source_rows jsonb NOT NULL, plan jsonb NOT NULL, base_revision bigint NOT NULL,
  stage text NOT NULL CHECK (stage IN ('DRAFT','PUBLISHED')), version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (organization_id,id)
);
CREATE TABLE position_practice_cycles (
  organization_id uuid NOT NULL, id uuid NOT NULL, profile_id uuid NOT NULL, profile_version integer NOT NULL,
  title text NOT NULL, questions jsonb NOT NULL, eligible uuid[] NOT NULL,
  closed boolean NOT NULL DEFAULT false, PRIMARY KEY(organization_id,id),
  FOREIGN KEY (organization_id,profile_id,profile_version) REFERENCES position_profile_revisions(organization_id,profile_id,version)
);
CREATE TABLE position_practice_answers (
  organization_id uuid NOT NULL, cycle_id uuid NOT NULL, member_id uuid NOT NULL, answers jsonb NOT NULL,
  PRIMARY KEY (organization_id,cycle_id,member_id),
  FOREIGN KEY (organization_id,cycle_id) REFERENCES position_practice_cycles(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id)
);
CREATE TABLE position_profile_proposals (
  organization_id uuid NOT NULL, id uuid NOT NULL, cycle_id uuid NOT NULL, proposal_id uuid NOT NULL,
  definition jsonb NOT NULL, applied boolean NOT NULL DEFAULT false,
  PRIMARY KEY(organization_id,id), UNIQUE(organization_id,proposal_id),
  FOREIGN KEY(organization_id,cycle_id) REFERENCES position_practice_cycles(organization_id,id) ON DELETE CASCADE
);
ALTER TABLE goals ADD COLUMN goal_kind text NOT NULL DEFAULT 'OKR'
  CHECK (goal_kind IN ('OKR','METRIC','MILESTONE','CHECKLIST'));
ALTER TABLE goals ADD COLUMN formal_unit_id uuid;
ALTER TABLE goals ADD COLUMN pattern_origin jsonb;
CREATE TABLE goal_patterns (
  organization_id uuid NOT NULL REFERENCES organizations(id), id uuid NOT NULL,
  profile_id uuid NOT NULL, version integer NOT NULL DEFAULT 1, title text NOT NULL, measure jsonb NOT NULL,
  PRIMARY KEY (organization_id,id)
);
CREATE TABLE goal_pattern_instances (
  organization_id uuid NOT NULL, pattern_id uuid NOT NULL, member_id uuid NOT NULL,
  period_id uuid NOT NULL, goal_id uuid NOT NULL,
  PRIMARY KEY (organization_id,pattern_id,member_id,period_id),
  FOREIGN KEY(organization_id,pattern_id) REFERENCES goal_patterns(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY(organization_id,goal_id) REFERENCES goals(organization_id,id) ON DELETE CASCADE
);
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'position_profiles','position_profile_fields','position_profile_revisions',
    'organogram_levels','organogram_units','organogram_positions','organogram_occupancies','organogram_journal',
    'organogram_captures','organogram_imports','position_practice_cycles','position_practice_answers',
    'position_profile_proposals','goal_patterns','goal_pattern_instances'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant ON %I USING (organization_id=nullif(current_setting(''orgmap.organization_id'',true),'''')::uuid) WITH CHECK (organization_id=nullif(current_setting(''orgmap.organization_id'',true),'''')::uuid)',t);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO orgmap_app',t);
  END LOOP;
END $$;
GRANT USAGE ON SEQUENCE organogram_journal_revision_seq TO orgmap_app;

-- Add the formal plugin sets to the existing reviewed Work deletion phase.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := '''collaboration_fluxer_categories'',''collaboration_fluxer_webhooks''';
  sets constant text := '''position_profile_proposals'',''position_practice_answers'',''position_practice_cycles'',''position_profile_revisions'',''position_profile_fields'',''position_profiles'',''organogram_imports'',''organogram_captures'',''organogram_journal'',''organogram_occupancies'',''organogram_positions'',''organogram_units'',''organogram_levels'',''goal_pattern_instances'',''goal_patterns''';
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  drain constant text := $drain$IF t='collaboration_rooms' THEN
     UPDATE public.organogram_positions SET reports_to=NULL WHERE ctid IN (
       SELECT x.ctid FROM public.organogram_positions x WHERE x.organization_id=p_org AND x.reports_to IS NOT NULL LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN RETURN jsonb_build_object('done',false,'nextCursor',idx::text,'counts',jsonb_build_object('organogram_position_unlinks',affected),'blobReferences','[]'::jsonb); END IF;
     FOREACH formal_table IN ARRAY ARRAY['position_profile_proposals','position_practice_answers','position_practice_cycles','position_profile_revisions','position_profile_fields','position_profiles','organogram_imports','organogram_captures','organogram_journal','organogram_occupancies','organogram_positions','organogram_units','organogram_levels','goal_pattern_instances','goal_patterns'] LOOP
       IF formal_table='organogram_units' THEN
         DELETE FROM public.organogram_units WHERE ctid IN (
           SELECT u.ctid FROM public.organogram_units u WHERE u.organization_id=p_org
             AND NOT EXISTS (SELECT 1 FROM public.organogram_units child WHERE child.organization_id=p_org AND child.parent_id=u.id) LIMIT p_limit);
       ELSE
         EXECUTE format('DELETE FROM public.%I WHERE ctid IN (SELECT x.ctid FROM public.%I x WHERE x.organization_id=$1 LIMIT $2)',formal_table,formal_table) USING p_org,p_limit;
       END IF;
       GET DIAGNOSTICS affected=ROW_COUNT;
       IF affected>0 THEN
         RETURN jsonb_build_object('done',false,'nextCursor',idx::text,'counts',jsonb_build_object(formal_table,affected),'blobReferences','[]'::jsonb);
       END IF;
     END LOOP;$drain$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'FORMAL_PLUGINS_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,marker,marker||','||sets);
  END LOOP;
  SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure) INTO definition;
  IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1
    OR strpos(definition,'phase_now text;')=0 THEN
    RAISE EXCEPTION 'FORMAL_PLUGINS_TEARDOWN_CONFLICT' USING ERRCODE='55000';
  END IF;
  EXECUTE replace(replace(definition,rooms_marker,drain),'phase_now text;','phase_now text; formal_table text;');
END $migration$;
