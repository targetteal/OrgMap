-- Deliberation plugin (slice A1): activation, deliberations, rounds, voters, ballots, outcomes.
-- Plugin-style gate: no row / enabled=false in deliberation_settings blocks RLS for every table.
-- Results are frozen on close in deliberation_rounds.result; ballots stay own-row while open.

CREATE TABLE deliberation_settings (
  organization_id uuid PRIMARY KEY REFERENCES organizations(id),
  enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE deliberations (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '',
  description_rich jsonb,
  created_by uuid NOT NULL,
  published_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (organization_id, id),
  FOREIGN KEY (organization_id, created_by) REFERENCES members(organization_id, id)
);
CREATE INDEX deliberations_recent ON deliberations(organization_id, created_at DESC, id DESC);

CREATE TABLE deliberation_rounds (
  organization_id uuid NOT NULL,
  deliberation_id uuid NOT NULL,
  id uuid NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal BETWEEN 1 AND 100),
  method text NOT NULL CHECK (method IN ('POSITION','CHOOSE','SCORE','ALLOCATE','RANK')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(config) = 'object'),
  options jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 30),
  state text NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('DRAFT','OPEN','CLOSED')),
  created_by uuid NOT NULL,
  opened_at timestamptz,
  closes_at timestamptz,
  closed_at timestamptz,
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, deliberation_id, ordinal),
  FOREIGN KEY (organization_id, deliberation_id) REFERENCES deliberations(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, created_by) REFERENCES members(organization_id, id),
  CHECK (closes_at IS NULL OR opened_at IS NULL OR closes_at > opened_at)
);
CREATE UNIQUE INDEX deliberation_rounds_one_active ON deliberation_rounds(organization_id, deliberation_id) WHERE state IN ('DRAFT','OPEN');
CREATE INDEX deliberation_rounds_by_deliberation ON deliberation_rounds(organization_id, deliberation_id, ordinal);

CREATE TABLE deliberation_round_voters (
  organization_id uuid NOT NULL,
  round_id uuid NOT NULL,
  member_id uuid NOT NULL,
  added_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, round_id, member_id),
  FOREIGN KEY (organization_id, round_id) REFERENCES deliberation_rounds(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, member_id) REFERENCES members(organization_id, id)
);
CREATE INDEX deliberation_round_voters_member ON deliberation_round_voters(organization_id, member_id);

CREATE TABLE deliberation_ballots (
  organization_id uuid NOT NULL,
  round_id uuid NOT NULL,
  member_id uuid NOT NULL,
  response jsonb NOT NULL CHECK (jsonb_typeof(response) = 'object'),
  version integer NOT NULL DEFAULT 1,
  cast_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, round_id, member_id),
  FOREIGN KEY (organization_id, round_id, member_id)
    REFERENCES deliberation_round_voters(organization_id, round_id, member_id) ON DELETE CASCADE
);

CREATE TABLE deliberation_outcomes (
  organization_id uuid NOT NULL,
  round_id uuid NOT NULL,
  id uuid NOT NULL,
  author_id uuid NOT NULL,
  content text NOT NULL CHECK (length(btrim(content)) BETWEEN 1 AND 4000),
  content_rich jsonb,
  review_at date,
  published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id, id),
  UNIQUE (organization_id, round_id),
  FOREIGN KEY (organization_id, round_id) REFERENCES deliberation_rounds(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, author_id) REFERENCES members(organization_id, id)
);

ALTER TABLE deliberation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliberations ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliberation_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliberation_round_voters ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliberation_ballots ENABLE ROW LEVEL SECURITY;
ALTER TABLE deliberation_outcomes ENABLE ROW LEVEL SECURITY;

-- Settings: every tenant member can read whether the plugin is enabled; only an active OWNER toggles it.
CREATE POLICY tenant ON deliberation_settings FOR SELECT TO orgmap_app
  USING (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid);
CREATE POLICY owner_insert ON deliberation_settings FOR INSERT TO orgmap_app
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_settings.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER' AND m.org_role = 'OWNER')
  );
CREATE POLICY owner_update ON deliberation_settings FOR UPDATE TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_settings.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER' AND m.org_role = 'OWNER')
  )
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_settings.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER' AND m.org_role = 'OWNER')
  );

-- Deliberations: active members can read published rows; drafts only for their author. Author or OWNER can update.
CREATE POLICY active_member_read ON deliberations FOR SELECT TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberations.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberations.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND (published_at IS NOT NULL OR created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid)
  );
CREATE POLICY author_insert ON deliberations FOR INSERT TO orgmap_app
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberations.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberations.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
    AND published_at IS NULL
  );
CREATE POLICY author_or_owner_update ON deliberations FOR UPDATE TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberations.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberations.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER'
      AND (deliberations.created_by = m.id OR m.org_role = 'OWNER'))
  )
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberations.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberations.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER'
      AND (deliberations.created_by = m.id OR m.org_role = 'OWNER'))
  );

-- Rounds: published rounds are readable by members; drafts only by their author. Config/options freeze after insert.
CREATE POLICY active_member_read ON deliberation_rounds FOR SELECT TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_rounds.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_rounds.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND (state IN ('OPEN','CLOSED') OR created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid)
  );
CREATE POLICY author_insert ON deliberation_rounds FOR INSERT TO orgmap_app
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_rounds.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_rounds.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
    AND state = 'DRAFT'
    AND EXISTS (SELECT 1 FROM deliberations d WHERE d.organization_id = deliberation_rounds.organization_id
      AND d.id = deliberation_rounds.deliberation_id AND d.created_by = deliberation_rounds.created_by)
  );
CREATE POLICY author_or_owner_update ON deliberation_rounds FOR UPDATE TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_rounds.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_rounds.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER'
      AND (deliberation_rounds.created_by = m.id OR m.org_role = 'OWNER'))
  )
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_rounds.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_rounds.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER'
      AND (deliberation_rounds.created_by = m.id OR m.org_role = 'OWNER'))
  );

-- Voters snapshot: readable with its round; inserted only by the round author while drafting.
CREATE POLICY active_member_read ON deliberation_round_voters FOR SELECT TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_round_voters.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_round_voters.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_round_voters.organization_id
      AND r.id = deliberation_round_voters.round_id)
  );
CREATE POLICY author_insert ON deliberation_round_voters FOR INSERT TO orgmap_app
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_round_voters.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_round_voters.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND added_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_round_voters.organization_id
      AND r.id = deliberation_round_voters.round_id AND r.state = 'DRAFT'
      AND r.created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid)
  );

-- Ballots: own row while open; closed rounds are readable by members for tallying. Writes require OPEN before deadline.
CREATE POLICY read_ballot ON deliberation_ballots FOR SELECT TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_ballots.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_ballots.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND (
      member_id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      OR EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_ballots.organization_id
        AND r.id = deliberation_ballots.round_id
        AND (r.state = 'CLOSED' OR (r.state = 'OPEN' AND r.closes_at IS NOT NULL AND r.closes_at <= clock_timestamp())))
    )
  );
CREATE POLICY write_own_ballot ON deliberation_ballots FOR INSERT TO orgmap_app
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_ballots.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_ballots.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND member_id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_ballots.organization_id
      AND r.id = deliberation_ballots.round_id AND r.state = 'OPEN'
      AND (r.closes_at IS NULL OR r.closes_at > clock_timestamp()))
    AND EXISTS (SELECT 1 FROM deliberation_round_voters v WHERE v.organization_id = deliberation_ballots.organization_id
      AND v.round_id = deliberation_ballots.round_id AND v.member_id = deliberation_ballots.member_id)
  );
CREATE POLICY update_own_ballot ON deliberation_ballots FOR UPDATE TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND member_id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
  )
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_ballots.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_ballots.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND member_id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_ballots.organization_id
      AND r.id = deliberation_ballots.round_id AND r.state = 'OPEN'
      AND (r.closes_at IS NULL OR r.closes_at > clock_timestamp()))
    AND EXISTS (SELECT 1 FROM deliberation_round_voters v WHERE v.organization_id = deliberation_ballots.organization_id
      AND v.round_id = deliberation_ballots.round_id AND v.member_id = deliberation_ballots.member_id)
  );
CREATE POLICY delete_own_ballot ON deliberation_ballots FOR DELETE TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_ballots.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_ballots.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND member_id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_ballots.organization_id
      AND r.id = deliberation_ballots.round_id AND r.state = 'OPEN'
      AND (r.closes_at IS NULL OR r.closes_at > clock_timestamp()))
  );

-- Outcomes: readable by active members; written only after the round is CLOSED, by round author, outcome author or OWNER.
CREATE POLICY active_member_read ON deliberation_outcomes FOR SELECT TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_outcomes.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_outcomes.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
  );
CREATE POLICY write_outcome ON deliberation_outcomes FOR INSERT TO orgmap_app
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_outcomes.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_outcomes.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND author_id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_outcomes.organization_id
      AND r.id = deliberation_outcomes.round_id AND r.state = 'CLOSED'
      AND (r.created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
        OR EXISTS (SELECT 1 FROM members m WHERE m.organization_id = r.organization_id
          AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
          AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER' AND m.org_role = 'OWNER')))
  );
CREATE POLICY edit_outcome ON deliberation_outcomes FOR UPDATE TO orgmap_app
  USING (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_outcomes.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_outcomes.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_outcomes.organization_id
      AND r.id = deliberation_outcomes.round_id AND r.state = 'CLOSED'
      AND (r.created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
        OR deliberation_outcomes.author_id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
        OR EXISTS (SELECT 1 FROM members m WHERE m.organization_id = r.organization_id
          AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
          AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER' AND m.org_role = 'OWNER')))
  )
  WITH CHECK (
    organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM deliberation_settings s WHERE s.organization_id = deliberation_outcomes.organization_id AND s.enabled)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id = deliberation_outcomes.organization_id
      AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
      AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER')
    AND EXISTS (SELECT 1 FROM deliberation_rounds r WHERE r.organization_id = deliberation_outcomes.organization_id
      AND r.id = deliberation_outcomes.round_id AND r.state = 'CLOSED'
      AND (r.created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
        OR deliberation_outcomes.author_id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
        OR EXISTS (SELECT 1 FROM members m WHERE m.organization_id = r.organization_id
          AND m.id = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
          AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER' AND m.org_role = 'OWNER')))
  );

GRANT SELECT, INSERT, UPDATE(enabled) ON deliberation_settings TO orgmap_app;
GRANT SELECT, INSERT, UPDATE(title, description, description_rich, published_at, archived_at, updated_at, version) ON deliberations TO orgmap_app;
GRANT SELECT, INSERT, UPDATE(state, opened_at, closes_at, closed_at, result, updated_at, version) ON deliberation_rounds TO orgmap_app;
GRANT SELECT, INSERT ON deliberation_round_voters TO orgmap_app;
GRANT SELECT, INSERT, UPDATE(response, version, updated_at), DELETE ON deliberation_ballots TO orgmap_app;
GRANT SELECT, INSERT, UPDATE(content, content_rich, review_at, version, updated_at) ON deliberation_outcomes TO orgmap_app;

-- Extend the Work inventory checks and drain Delib alongside collaboration rooms
-- without moving the existing Work cursor. Delete child rows first.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_automation_runs');
  addition constant text := ',''deliberation_outcomes'',''deliberation_ballots'',''deliberation_round_voters'',''deliberation_rounds'',''deliberations'',''deliberation_settings''';
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  drain constant text := $drain$IF t='collaboration_rooms' THEN
     FOREACH deliberation_table IN ARRAY ARRAY['deliberation_outcomes','deliberation_ballots','deliberation_round_voters','deliberation_rounds','deliberations','deliberation_settings'] LOOP
       EXECUTE format('DELETE FROM public.%I WHERE ctid IN (SELECT x.ctid FROM public.%I x WHERE x.organization_id=$1 LIMIT $2)',deliberation_table,deliberation_table) USING p_org,p_limit;
       GET DIAGNOSTICS affected=ROW_COUNT;
       IF affected>0 THEN
         RETURN jsonb_build_object('done',false,'nextCursor',idx::text,'counts',jsonb_build_object(deliberation_table,affected),'blobReferences','[]'::jsonb);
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
      RAISE EXCEPTION 'DELIBERATION_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||addition);
    EXECUTE definition;
  END LOOP;
  SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure) INTO definition;
  IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1
    OR (length(definition)-length(replace(definition,'phase_now text;','')))/length('phase_now text;') <> 1 THEN
    RAISE EXCEPTION 'DELIBERATION_WORK_TEARDOWN_CONFLICT' USING ERRCODE='55000';
  END IF;
  EXECUTE replace(replace(definition,rooms_marker,drain),'phase_now text;','phase_now text; deliberation_table text;');
END $migration$;
