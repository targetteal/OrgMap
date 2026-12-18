-- Consolidated additive collaboration schema.
-- Original local DDL steps are preserved verbatim in lexicographic execution order.
-- Source order:
--   947_collaboration.sql
--   949_collaboration_room_lifecycle.sql
--   951_collaboration_room_context.sql
--   953_collaboration_message_controls.sql
--   955_collaboration_assistant_messages.sql
--   957_collaboration_agent_jobs.sql
--   959_collaboration_message_reads.sql
--   961_collaboration_table_preferences.sql
--   963_collaboration_saved_messages.sql
--   965_collaboration_agent_cursor.sql
--   967_collaboration_message_search.sql
--   969_collaboration_bot_installations.sql
--   971_collaboration_channel_bots.sql
--   973_collaboration_workshop_rounds.sql
--   975_collaboration_channel_sections.sql
--   977_collaboration_channel_policy.sql
--   979_collaboration_record_pages.sql
--   981_collaboration_spaces.sql
--   983_collaboration_page_history.sql
--   985_collaboration_drawing.sql
--   987_collaboration_drawing_history.sql
--   989_collaboration_fluxer_checkpoints.sql
--   991_collaboration_library_layouts.sql
--   993_collaboration_page_audience.sql
--   995_collaboration_form_grants.sql
--   997_collaboration_protected_rows.sql
--   999_collaboration_fluxer_creation.sql
--   999_collaboration_rules.sql
--   999_collaboration_webhooks.sql
--   999_collaboration_webhooks_selected_payload.sql
--   999_collaboration_webhooks_typed_properties.sql
--   999_collaboration_webhooks_whole_content.sql

-- >>> 947_collaboration.sql
CREATE TABLE collaboration_settings (
  organization_id uuid PRIMARY KEY REFERENCES organizations(id),
  enabled text[] NOT NULL
    CHECK (cardinality(enabled) <= 3 AND enabled <@ ARRAY['chat','pages','boards']::text[])
);

CREATE TABLE collaboration_rooms (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('channel','dm','page','board')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  dm_first uuid,
  dm_second uuid,
  snapshot bytea CHECK (snapshot IS NULL OR (kind IN ('page','board') AND octet_length(snapshot) BETWEEN 2 AND 2000000)),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id,id),
  UNIQUE (organization_id,dm_first,dm_second),
  FOREIGN KEY (organization_id,dm_first) REFERENCES members(organization_id,id),
  FOREIGN KEY (organization_id,dm_second) REFERENCES members(organization_id,id),
  CHECK (
    (kind='dm' AND dm_first IS NOT NULL AND dm_second IS NOT NULL AND dm_first<dm_second)
    OR (kind<>'dm' AND dm_first IS NULL AND dm_second IS NULL)
  )
);

CREATE TABLE collaboration_messages (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  id uuid NOT NULL,
  author_id uuid NOT NULL,
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 8000),
  parent_id uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id,room_id,id),
  FOREIGN KEY (organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id),
  FOREIGN KEY (organization_id,author_id) REFERENCES members(organization_id,id),
  FOREIGN KEY (organization_id,room_id,parent_id) REFERENCES collaboration_messages(organization_id,room_id,id),
  CHECK (parent_id IS DISTINCT FROM id)
);
CREATE INDEX collaboration_messages_chronology ON collaboration_messages(organization_id,room_id,created_at,id);
CREATE INDEX collaboration_messages_threads ON collaboration_messages(organization_id,room_id,parent_id) WHERE parent_id IS NOT NULL;

ALTER TABLE collaboration_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaboration_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaboration_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant ON collaboration_settings FOR SELECT TO orgmap_app
  USING (organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid);
CREATE POLICY owner_insert ON collaboration_settings FOR INSERT TO orgmap_app
  WITH CHECK (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_settings.organization_id
      AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
      AND m.status='ACTIVE' AND m.member_type='MEMBER' AND m.org_role='OWNER')
  );
CREATE POLICY owner_update ON collaboration_settings FOR UPDATE TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_settings.organization_id
      AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
      AND m.status='ACTIVE' AND m.member_type='MEMBER' AND m.org_role='OWNER')
  );
CREATE POLICY tenant_member_room ON collaboration_rooms TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_rooms.organization_id
      AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
      AND m.status='ACTIVE' AND m.member_type='MEMBER'
      AND (collaboration_rooms.kind<>'dm' OR m.id IN (collaboration_rooms.dm_first,collaboration_rooms.dm_second)))
  );
CREATE POLICY tenant_room_read ON collaboration_messages FOR SELECT TO orgmap_app
  USING (EXISTS (SELECT 1 FROM collaboration_rooms r WHERE r.organization_id=collaboration_messages.organization_id
    AND r.id=collaboration_messages.room_id AND r.kind IN ('channel','dm')));
CREATE POLICY tenant_room_write ON collaboration_messages FOR INSERT TO orgmap_app
  WITH CHECK (
    author_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM collaboration_rooms r WHERE r.organization_id=collaboration_messages.organization_id
      AND r.id=collaboration_messages.room_id AND r.kind IN ('channel','dm'))
  );
GRANT SELECT,INSERT,UPDATE(enabled) ON collaboration_settings TO orgmap_app;
GRANT SELECT,INSERT,UPDATE(snapshot) ON collaboration_rooms TO orgmap_app;
GRANT SELECT,INSERT ON collaboration_messages TO orgmap_app;

-- Collaboration shares the existing Work lifecycle participant, whose
-- maintenance functions run before Foundation can remove member identities.
-- Appending preserves the meaning of existing cursors on in-flight jobs.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('work_export_selections');
  collaboration_addition constant text := ',''collaboration_messages'',''collaboration_rooms'',''collaboration_settings''';
  purge_call constant text := 'EXECUTE format(''DELETE FROM public.%I WHERE ctid IN (SELECT x.ctid FROM public.%I x WHERE x.organization_id=$1 LIMIT $2)'',t,t) USING p_org,p_limit;';
  purge_replacement constant text := $sql$IF t='collaboration_messages' THEN
     DELETE FROM public.collaboration_messages WHERE ctid IN (
       SELECT x.ctid FROM public.collaboration_messages x WHERE x.organization_id=p_org
         AND NOT EXISTS (SELECT 1 FROM public.collaboration_messages child WHERE child.organization_id=x.organization_id
           AND child.room_id=x.room_id AND child.parent_id=x.id) LIMIT p_limit);
    ELSE
     EXECUTE format('DELETE FROM public.%I WHERE ctid IN (SELECT x.ctid FROM public.%I x WHERE x.organization_id=$1 LIMIT $2)',t,t) USING p_org,p_limit;
    END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||collaboration_addition);
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,purge_call,'')))/length(purge_call) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,purge_call,purge_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 949_collaboration_room_lifecycle.sql
ALTER TABLE collaboration_rooms
  ADD COLUMN archived boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT collaboration_rooms_dm_active CHECK (kind <> 'dm' OR NOT archived);

ALTER POLICY tenant_member_room ON collaboration_rooms USING (
  organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_rooms.organization_id
    AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND m.status='ACTIVE' AND m.member_type='MEMBER'
    AND (NOT collaboration_rooms.archived OR m.org_role='OWNER')
    AND (collaboration_rooms.kind<>'dm' OR m.id IN (collaboration_rooms.dm_first,collaboration_rooms.dm_second)))
);
ALTER POLICY tenant_room_read ON collaboration_messages USING (
  EXISTS (SELECT 1 FROM collaboration_rooms r WHERE r.organization_id=collaboration_messages.organization_id
    AND r.id=collaboration_messages.room_id AND r.kind IN ('channel','dm') AND NOT r.archived)
);
ALTER POLICY tenant_room_write ON collaboration_messages WITH CHECK (
  author_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM collaboration_rooms r WHERE r.organization_id=collaboration_messages.organization_id
    AND r.id=collaboration_messages.room_id AND r.kind IN ('channel','dm') AND NOT r.archived)
);

-- The runtime role is shared between all authenticated members. Keep owner-only
-- updates fenced at the data boundary even when the role can update the column.
CREATE FUNCTION orgmap_collaboration_guard_room_update()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.snapshot IS DISTINCT FROM OLD.snapshot AND (OLD.archived OR NEW.archived) THEN
    RAISE EXCEPTION 'COLLABORATION_ROOM_ARCHIVED' USING ERRCODE='42501';
  END IF;
  IF NEW.title IS DISTINCT FROM OLD.title OR NEW.archived IS DISTINCT FROM OLD.archived THEN
    IF OLD.kind='dm' OR NOT EXISTS (
      SELECT 1 FROM public.members m WHERE m.organization_id=OLD.organization_id
        AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
        AND m.status='ACTIVE' AND m.member_type='MEMBER' AND m.org_role='OWNER'
    ) THEN
      RAISE EXCEPTION 'COLLABORATION_ROOM_MANAGEMENT_DENIED' USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION orgmap_collaboration_guard_room_update() FROM PUBLIC;
CREATE TRIGGER collaboration_room_update_guard
  BEFORE UPDATE OF title,archived,snapshot ON collaboration_rooms
  FOR EACH ROW EXECUTE FUNCTION orgmap_collaboration_guard_room_update();

GRANT UPDATE(title,archived) ON collaboration_rooms TO orgmap_app;
-- >>> 951_collaboration_room_context.sql
ALTER TABLE collaboration_rooms
  ADD COLUMN personal_owner_id uuid,
  ADD COLUMN parent_id uuid,
  ADD COLUMN circle_id uuid,
  ADD CONSTRAINT collaboration_rooms_personal_owner_fk
    FOREIGN KEY (organization_id,personal_owner_id) REFERENCES members(organization_id,id),
  ADD CONSTRAINT collaboration_rooms_parent_fk
    FOREIGN KEY (organization_id,parent_id) REFERENCES collaboration_rooms(organization_id,id),
  ADD CONSTRAINT collaboration_rooms_circle_fk
    FOREIGN KEY (organization_id,circle_id) REFERENCES entities(organization_id,id),
  ADD CONSTRAINT collaboration_rooms_personal_kind
    CHECK (personal_owner_id IS NULL OR (kind IN ('page','board') AND circle_id IS NULL)),
  ADD CONSTRAINT collaboration_rooms_parent_kind
    CHECK (parent_id IS NULL OR (kind IN ('channel','page') AND parent_id<>id)),
  ADD CONSTRAINT collaboration_rooms_circle_kind
    CHECK (circle_id IS NULL OR kind IN ('channel','page','board'));

CREATE INDEX collaboration_rooms_children ON collaboration_rooms(organization_id,parent_id)
  WHERE parent_id IS NOT NULL;
CREATE INDEX collaboration_rooms_circle ON collaboration_rooms(organization_id,circle_id)
  WHERE circle_id IS NOT NULL;

-- A personal room belongs to the creator's active membership. The public
-- owner rule applies only to rooms without a personal owner.
ALTER POLICY tenant_member_room ON collaboration_rooms USING (
  organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_rooms.organization_id
    AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND m.status='ACTIVE' AND m.member_type='MEMBER'
    AND (
      collaboration_rooms.personal_owner_id=m.id
      OR (collaboration_rooms.personal_owner_id IS NULL
        AND (NOT collaboration_rooms.archived OR m.org_role='OWNER')
        AND (collaboration_rooms.kind<>'dm' OR m.id IN (collaboration_rooms.dm_first,collaboration_rooms.dm_second)))
    ))
);

CREATE OR REPLACE FUNCTION orgmap_collaboration_guard_room_update()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE
  parent record;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.snapshot IS DISTINCT FROM OLD.snapshot AND (OLD.archived OR NEW.archived) THEN
      RAISE EXCEPTION 'COLLABORATION_ROOM_ARCHIVED' USING ERRCODE='42501';
    END IF;
    IF OLD.archived AND (NEW.title IS DISTINCT FROM OLD.title
      OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.circle_id IS DISTINCT FROM OLD.circle_id) THEN
      RAISE EXCEPTION 'COLLABORATION_ROOM_ARCHIVED' USING ERRCODE='42501';
    END IF;
    IF NEW.title IS DISTINCT FROM OLD.title OR NEW.archived IS DISTINCT FROM OLD.archived
      OR NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.circle_id IS DISTINCT FROM OLD.circle_id THEN
      IF OLD.kind='dm' OR NOT EXISTS (
        SELECT 1 FROM public.members m WHERE m.organization_id=OLD.organization_id
          AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
          AND m.status='ACTIVE' AND m.member_type='MEMBER'
          AND (m.id=OLD.personal_owner_id OR (OLD.personal_owner_id IS NULL AND m.org_role='OWNER'))
      ) THEN
        RAISE EXCEPTION 'COLLABORATION_ROOM_MANAGEMENT_DENIED' USING ERRCODE='42501';
      END IF;
    END IF;
  END IF;

  IF NEW.parent_id IS NOT NULL AND (TG_OP='INSERT' OR NEW.parent_id IS DISTINCT FROM OLD.parent_id) THEN
    -- Use the same organization lock and isolation as tenant writes.
    IF current_setting('transaction_isolation')<>'read committed' THEN
      RAISE EXCEPTION 'COLLABORATION_PARENT_READ_COMMITTED_REQUIRED' USING ERRCODE='25001';
    END IF;
    PERFORM 1 FROM public.organizations WHERE id=NEW.organization_id FOR UPDATE;
    SELECT r.kind,r.personal_owner_id,r.archived INTO parent FROM public.collaboration_rooms r
      WHERE r.organization_id=NEW.organization_id AND r.id=NEW.parent_id;
    IF NOT FOUND OR parent.archived OR parent.kind IS DISTINCT FROM NEW.kind
      OR parent.personal_owner_id IS DISTINCT FROM NEW.personal_owner_id THEN
      RAISE EXCEPTION 'COLLABORATION_PARENT_MISMATCH' USING ERRCODE='23514';
    END IF;
    IF EXISTS (
      WITH RECURSIVE ancestor(id,parent_id) AS (
        SELECT r.id,r.parent_id FROM public.collaboration_rooms r
          WHERE r.organization_id=NEW.organization_id AND r.id=NEW.parent_id
        UNION
        SELECT r.id,r.parent_id FROM public.collaboration_rooms r
          JOIN ancestor a ON r.id=a.parent_id WHERE r.organization_id=NEW.organization_id
      )
      SELECT 1 FROM ancestor WHERE id=NEW.id
    ) THEN
      RAISE EXCEPTION 'COLLABORATION_PARENT_CYCLE' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER collaboration_room_update_guard ON collaboration_rooms;
CREATE TRIGGER collaboration_room_update_guard
  BEFORE INSERT OR UPDATE OF title,archived,snapshot,parent_id,circle_id ON collaboration_rooms
  FOR EACH ROW EXECUTE FUNCTION orgmap_collaboration_guard_room_update();

GRANT UPDATE(parent_id,circle_id) ON collaboration_rooms TO orgmap_app;

-- Remove child rooms in bounded batches before their parents. The existing
-- work cursor order and its guards remain the same.
DO $migration$
DECLARE
  definition text;
  marker constant text := 'IF t=''collaboration_messages'' THEN';
  replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_rooms WHERE ctid IN (
       SELECT x.ctid FROM public.collaboration_rooms x WHERE x.organization_id=p_org
         AND NOT EXISTS (SELECT 1 FROM public.collaboration_rooms child WHERE child.organization_id=x.organization_id
           AND child.parent_id=x.id) LIMIT p_limit);
    ELSIF t='collaboration_messages' THEN$sql$;
BEGIN
  SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure)
    INTO definition;
  IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
    RAISE EXCEPTION 'COLLABORATION_CONTEXT_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
  END IF;
  EXECUTE replace(definition,marker,replacement);
END $migration$;
-- >>> 953_collaboration_message_controls.sql
ALTER TABLE collaboration_messages
  ADD COLUMN edited_at timestamptz,
  ADD COLUMN removed_at timestamptz,
  DROP CONSTRAINT collaboration_messages_text_check,
  ADD CONSTRAINT collaboration_messages_text_state CHECK (
    (removed_at IS NULL AND length(text) BETWEEN 1 AND 8000)
    OR (removed_at IS NOT NULL AND text = '')
  );

ALTER POLICY tenant_room_write ON collaboration_messages WITH CHECK (
  edited_at IS NULL AND removed_at IS NULL
  AND author_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM collaboration_rooms r WHERE r.organization_id=collaboration_messages.organization_id
    AND r.id=collaboration_messages.room_id AND r.kind IN ('channel','dm') AND NOT r.archived)
);

CREATE POLICY tenant_room_author_update ON collaboration_messages FOR UPDATE TO orgmap_app
  USING (
    removed_at IS NULL AND author_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM collaboration_rooms r WHERE r.organization_id=collaboration_messages.organization_id
      AND r.id=collaboration_messages.room_id AND r.kind IN ('channel','dm') AND NOT r.archived)
  )
  WITH CHECK (
    author_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM collaboration_rooms r WHERE r.organization_id=collaboration_messages.organization_id
      AND r.id=collaboration_messages.room_id AND r.kind IN ('channel','dm') AND NOT r.archived)
  );
GRANT UPDATE(text,edited_at,removed_at) ON collaboration_messages TO orgmap_app;

CREATE TABLE collaboration_reactions (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  message_id uuid NOT NULL,
  member_id uuid NOT NULL,
  emoji text NOT NULL CHECK (emoji IN ('👍','❤️','🎉','👀','✅','🙏')),
  PRIMARY KEY (organization_id,room_id,message_id,emoji,member_id),
  FOREIGN KEY (organization_id,room_id,message_id) REFERENCES collaboration_messages(organization_id,room_id,id),
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id)
);
ALTER TABLE collaboration_reactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_message_read ON collaboration_reactions FOR SELECT TO orgmap_app
  USING (EXISTS (SELECT 1 FROM collaboration_messages m WHERE m.organization_id=collaboration_reactions.organization_id
    AND m.room_id=collaboration_reactions.room_id AND m.id=collaboration_reactions.message_id AND m.removed_at IS NULL));
CREATE POLICY tenant_reaction_insert ON collaboration_reactions FOR INSERT TO orgmap_app
  WITH CHECK (
    member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM collaboration_messages m WHERE m.organization_id=collaboration_reactions.organization_id
      AND m.room_id=collaboration_reactions.room_id AND m.id=collaboration_reactions.message_id AND m.removed_at IS NULL)
  );
CREATE POLICY tenant_reaction_remove ON collaboration_reactions FOR DELETE TO orgmap_app
  USING (
    member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM collaboration_messages m WHERE m.organization_id=collaboration_reactions.organization_id
      AND m.room_id=collaboration_reactions.room_id AND m.id=collaboration_reactions.message_id AND m.removed_at IS NULL)
  );
GRANT SELECT,INSERT,DELETE ON collaboration_reactions TO orgmap_app;

-- Keep the room/message purge cursors stable for jobs that started before
-- reactions existed. At the message cursor, drain reactions in bounded batches
-- before deleting the messages they target.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings');
  messages_marker constant text := 'ELSIF t=''collaboration_messages'' THEN';
  messages_replacement constant text := $sql$ELSIF t='collaboration_messages' THEN
     DELETE FROM public.collaboration_reactions WHERE ctid IN (
       SELECT r.ctid FROM public.collaboration_reactions r WHERE r.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_reactions',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_REACTIONS_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_reactions''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,messages_marker,'')))/length(messages_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_REACTION_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,messages_marker,messages_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 955_collaboration_assistant_messages.sql
ALTER TABLE collaboration_messages
  ADD COLUMN assistant_id text,
  ADD COLUMN assistant_label text,
  ADD CONSTRAINT collaboration_messages_assistant_identity CHECK (
    (assistant_id IS NULL AND assistant_label IS NULL)
    OR (assistant_id IS NOT NULL AND assistant_label IS NOT NULL
      AND assistant_id ~ '^[a-z][a-z0-9_-]{0,63}$'
      AND length(assistant_label) BETWEEN 1 AND 120 AND btrim(assistant_label)<>'')
  );

-- The app database role is shared by normal and service code. The assistant
-- adapter supplies the identity from its server-owned registry in this transaction.
ALTER POLICY tenant_room_write ON collaboration_messages WITH CHECK (
  edited_at IS NULL AND removed_at IS NULL
  AND author_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
  AND ((assistant_id IS NULL AND assistant_label IS NULL)
    OR (assistant_id=nullif(current_setting('orgmap.collaboration_assistant_id',true),'')
      AND assistant_label=nullif(current_setting('orgmap.collaboration_assistant_label',true),'')))
  AND EXISTS (SELECT 1 FROM collaboration_rooms r WHERE r.organization_id=collaboration_messages.organization_id
    AND r.id=collaboration_messages.room_id AND r.kind IN ('channel','dm') AND NOT r.archived)
);

CREATE FUNCTION orgmap_collaboration_guard_assistant_edit()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF OLD.assistant_id IS NOT NULL AND (
    NEW.edited_at IS DISTINCT FROM OLD.edited_at
    OR (NEW.text IS DISTINCT FROM OLD.text AND (NEW.removed_at IS NULL OR NEW.text<>''))
  ) THEN
    RAISE EXCEPTION 'COLLABORATION_ASSISTANT_MESSAGE_EDIT_DENIED' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION orgmap_collaboration_guard_assistant_edit() FROM PUBLIC;
CREATE TRIGGER collaboration_message_assistant_edit_guard
  BEFORE UPDATE OF text,edited_at,removed_at ON collaboration_messages
  FOR EACH ROW EXECUTE FUNCTION orgmap_collaboration_guard_assistant_edit();
-- >>> 957_collaboration_agent_jobs.sql
CREATE TABLE collaboration_agent_jobs (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL,
  room_id uuid NOT NULL,
  member_id uuid NOT NULL,
  agent_id text NOT NULL CHECK (agent_id ~ '^[a-z][a-z0-9_-]{0,63}$'),
  source text NOT NULL CHECK (source IN ('channel','page')),
  instruction text NOT NULL CHECK (length(instruction)<=6000),
  binding_hash text NOT NULL CHECK (binding_hash ~ '^[a-f0-9]{64}$'),
  revision text NOT NULL CHECK (revision ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK (status IN ('queued','running','pending','proposal','denied','blocked','failed','cancelled','uncertain','waiting_for_input','expired','applied')),
  receipt_id uuid,
  proposal text CHECK (proposal IS NULL OR length(proposal)<=6000),
  lease_id uuid,
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (organization_id,id),
  FOREIGN KEY (organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id),
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id),
  CHECK ((lease_id IS NULL)=(lease_until IS NULL))
);
CREATE INDEX collaboration_agent_jobs_queue ON collaboration_agent_jobs(organization_id,member_id,status,created_at,id);
ALTER TABLE collaboration_agent_jobs ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_active_job ON collaboration_agent_jobs TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_agent_jobs.organization_id
      AND m.id=collaboration_agent_jobs.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
    AND EXISTS (SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
      WHERE r.organization_id=collaboration_agent_jobs.organization_id AND r.id=collaboration_agent_jobs.room_id
        AND r.kind=collaboration_agent_jobs.source AND NOT r.archived AND r.personal_owner_id IS NULL
        AND (CASE r.kind WHEN 'channel' THEN 'chat' WHEN 'page' THEN 'pages' END)=ANY(s.enabled))
  );
CREATE POLICY queued_job_insert ON collaboration_agent_jobs AS RESTRICTIVE FOR INSERT TO orgmap_app
  WITH CHECK (status='queued' AND receipt_id IS NULL AND proposal IS NULL AND lease_id IS NULL AND lease_until IS NULL);
GRANT SELECT,INSERT,UPDATE(status,receipt_id,proposal,lease_id,lease_until,updated_at) ON collaboration_agent_jobs TO orgmap_app;

-- Keep existing teardown cursor positions stable. Drain jobs at the room cursor
-- before any referenced room can be removed, then include jobs in empty checks.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions');
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_agent_jobs WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_agent_jobs j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_agent_jobs',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_JOBS_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_agent_jobs''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_JOBS_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,rooms_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 959_collaboration_message_reads.sql
CREATE TABLE collaboration_message_reads (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  member_id uuid NOT NULL,
  message_id uuid NOT NULL,
  PRIMARY KEY (organization_id,room_id,member_id,message_id),
  FOREIGN KEY (organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,room_id,message_id) REFERENCES collaboration_messages(organization_id,room_id,id) ON DELETE CASCADE
);
ALTER TABLE collaboration_message_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_authorized_message_read ON collaboration_message_reads TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_message_reads.organization_id
      AND m.id=collaboration_message_reads.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
    AND EXISTS (SELECT 1 FROM collaboration_messages m
      JOIN collaboration_rooms r ON r.organization_id=m.organization_id AND r.id=m.room_id
      JOIN collaboration_settings s ON s.organization_id=r.organization_id
      WHERE m.organization_id=collaboration_message_reads.organization_id AND m.room_id=collaboration_message_reads.room_id
        AND m.id=collaboration_message_reads.message_id AND m.removed_at IS NULL
        AND r.kind IN ('channel','dm') AND 'chat'=ANY(s.enabled))
  );
CREATE POLICY active_message_read_insert ON collaboration_message_reads AS RESTRICTIVE FOR INSERT TO orgmap_app
  WITH CHECK (EXISTS (SELECT 1 FROM collaboration_rooms r
    WHERE r.organization_id=collaboration_message_reads.organization_id AND r.id=collaboration_message_reads.room_id AND NOT r.archived));
GRANT SELECT,INSERT,DELETE ON collaboration_message_reads TO orgmap_app;

-- Append the new table to each inventory without moving existing cursors.
-- Drain read markers before the messages that they reference.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs');
  messages_marker constant text := 'ELSIF t=''collaboration_messages'' THEN';
  messages_replacement constant text := $sql$ELSIF t='collaboration_messages' THEN
     DELETE FROM public.collaboration_message_reads WHERE ctid IN (
       SELECT r.ctid FROM public.collaboration_message_reads r WHERE r.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_message_reads',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_READS_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_message_reads''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,messages_marker,'')))/length(messages_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_READS_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,messages_marker,messages_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 961_collaboration_table_preferences.sql
CREATE TABLE collaboration_table_preferences (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  member_id uuid NOT NULL,
  collection_id uuid NOT NULL,
  view_key text NOT NULL CHECK (view_key='default' OR view_key ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings)='object' AND octet_length(settings::text)<=16384),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  PRIMARY KEY (organization_id,room_id,member_id,collection_id,view_key),
  FOREIGN KEY (organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id) ON DELETE CASCADE
);
ALTER TABLE collaboration_table_preferences ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_authorized_table_preference ON collaboration_table_preferences TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_table_preferences.organization_id
      AND m.id=collaboration_table_preferences.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
    AND EXISTS (SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
      WHERE r.organization_id=collaboration_table_preferences.organization_id AND r.id=collaboration_table_preferences.room_id
        AND r.kind='page' AND NOT r.archived AND 'pages'=ANY(s.enabled))
  );
GRANT SELECT,INSERT,UPDATE(settings,version),DELETE ON collaboration_table_preferences TO orgmap_app;

-- Keep existing teardown cursor positions stable. Drain preferences at the room cursor
-- before any referenced room can be removed, then include preferences in empty checks.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs')||','||quote_literal('collaboration_message_reads');
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_table_preferences WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_table_preferences j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_table_preferences',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_PREFERENCES_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_table_preferences''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_PREFERENCES_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,rooms_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 963_collaboration_saved_messages.sql
CREATE TABLE collaboration_saved_messages (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  member_id uuid NOT NULL,
  message_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'later' CHECK (state IN ('later','done','removed')),
  saved_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id,room_id,member_id,message_id),
  FOREIGN KEY (organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,room_id,message_id) REFERENCES collaboration_messages(organization_id,room_id,id) ON DELETE CASCADE
);
CREATE INDEX collaboration_saved_messages_personal ON collaboration_saved_messages(organization_id,member_id,state,updated_at DESC,room_id DESC,message_id DESC);
ALTER TABLE collaboration_saved_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_authorized_saved_message ON collaboration_saved_messages TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_saved_messages.organization_id
      AND m.id=collaboration_saved_messages.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
    AND EXISTS (SELECT 1 FROM collaboration_messages m
      JOIN collaboration_rooms r ON r.organization_id=m.organization_id AND r.id=m.room_id
      JOIN collaboration_settings s ON s.organization_id=r.organization_id
      WHERE m.organization_id=collaboration_saved_messages.organization_id AND m.room_id=collaboration_saved_messages.room_id
        AND m.id=collaboration_saved_messages.message_id AND m.removed_at IS NULL
        AND r.kind IN ('channel','dm') AND NOT r.archived AND 'chat'=ANY(s.enabled))
  );
CREATE POLICY active_saved_message_insert ON collaboration_saved_messages AS RESTRICTIVE FOR INSERT TO orgmap_app
  WITH CHECK (EXISTS (SELECT 1 FROM collaboration_rooms r
    WHERE r.organization_id=collaboration_saved_messages.organization_id AND r.id=collaboration_saved_messages.room_id AND NOT r.archived));
GRANT SELECT,INSERT,UPDATE(state,updated_at),DELETE ON collaboration_saved_messages TO orgmap_app;

-- Append the new table to each inventory without moving existing cursors.
-- Drain saved markers before the messages that they reference.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs')||','||quote_literal('collaboration_message_reads')||','||quote_literal('collaboration_table_preferences');
  messages_marker constant text := 'ELSIF t=''collaboration_messages'' THEN';
  messages_replacement constant text := $sql$ELSIF t='collaboration_messages' THEN
     DELETE FROM public.collaboration_saved_messages WHERE ctid IN (
       SELECT r.ctid FROM public.collaboration_saved_messages r WHERE r.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_saved_messages',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_SAVED_MESSAGES_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_saved_messages''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,messages_marker,'')))/length(messages_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_SAVED_MESSAGES_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,messages_marker,messages_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 965_collaboration_agent_cursor.sql
-- Progress is stored on the job, so the existing member RLS and job teardown
-- cover it. The restrictive queued-job INSERT policy requires a NULL receipt.
ALTER TABLE collaboration_agent_jobs
  ADD COLUMN remote_cursor jsonb,
  ADD CONSTRAINT collaboration_agent_jobs_cursor_check CHECK (
    remote_cursor IS NULL OR (
      receipt_id IS NOT NULL AND jsonb_typeof(remote_cursor) = 'object'
      AND octet_length(remote_cursor::text) <= 1024
    )
  );
GRANT UPDATE(remote_cursor) ON collaboration_agent_jobs TO orgmap_app;
-- >>> 967_collaboration_message_search.sql
-- Keep only literal searchable text. Visible mention labels are resolved per
-- request and must not become a persistent copy of a member's display name.
ALTER TABLE collaboration_messages ADD COLUMN search_text text
  GENERATED ALWAYS AS (
    regexp_replace(lower(normalize(
      CASE WHEN strpos(text,'@[')=0 THEN text ELSE
        regexp_replace(text,'@\[(?:member|role|circle|restriction):[a-fA-F0-9-]{36}\]',' ','g')
      END, NFD)), U&'[\0300-\036f]', '', 'g')
  ) STORED;
-- >>> 969_collaboration_bot_installations.sql
CREATE TABLE collaboration_bot_installations (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  room_id uuid NOT NULL,
  member_id uuid NOT NULL,
  id uuid NOT NULL,
  source text NOT NULL CHECK (source IN ('channel','page')),
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 64),
  secret_hash text NOT NULL CHECK (secret_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id,room_id,member_id,id),
  UNIQUE (id),
  FOREIGN KEY (organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX collaboration_bot_name ON collaboration_bot_installations(organization_id,room_id,member_id,lower(label));
ALTER TABLE collaboration_bot_installations ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_installed_bot ON collaboration_bot_installations TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_bot_installations.organization_id
      AND m.id=collaboration_bot_installations.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
    AND EXISTS (SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
      WHERE r.organization_id=collaboration_bot_installations.organization_id AND r.id=collaboration_bot_installations.room_id
        AND r.kind=collaboration_bot_installations.source AND NOT r.archived AND r.personal_owner_id IS NULL
        AND (CASE r.kind WHEN 'channel' THEN 'chat' WHEN 'page' THEN 'pages' END)=ANY(s.enabled))
  );
GRANT SELECT,INSERT,DELETE ON collaboration_bot_installations TO orgmap_app;

-- Append the new table to each inventory without moving existing cursors.
-- Drain personal bot connections before rooms.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs')||','||quote_literal('collaboration_message_reads')||','||quote_literal('collaboration_table_preferences')||','||quote_literal('collaboration_saved_messages');
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_bot_installations WHERE ctid IN (
       SELECT r.ctid FROM public.collaboration_bot_installations r WHERE r.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_bot_installations',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_BOT_INSTALLATIONS_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_bot_installations''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_BOT_INSTALLATIONS_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,rooms_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 971_collaboration_channel_bots.sql
-- A publication is a disposable grant. Re-sharing never revives old requests.
-- Keep the owner-only credential table and its policies unchanged.
CREATE TABLE collaboration_channel_bots (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  member_id uuid NOT NULL,
  bot_id uuid NOT NULL,
  grant_id uuid NOT NULL DEFAULT gen_random_uuid(),
  label text NOT NULL,
  routing_tag text NOT NULL CHECK (routing_tag ~ '^[a-f0-9]{64}$'),
  PRIMARY KEY (organization_id,room_id,bot_id),
  FOREIGN KEY (organization_id,room_id,member_id,bot_id)
    REFERENCES collaboration_bot_installations(organization_id,room_id,member_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX collaboration_channel_bot_label ON collaboration_channel_bots(organization_id,room_id,lower(label));
ALTER TABLE collaboration_channel_bots ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible_channel_bot ON collaboration_channel_bots FOR SELECT TO orgmap_app USING (
  organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_channel_bots.organization_id
    AND m.id=collaboration_channel_bots.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
  AND EXISTS (SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
    WHERE r.organization_id=collaboration_channel_bots.organization_id AND r.id=collaboration_channel_bots.room_id
      AND r.kind='channel' AND NOT r.archived AND 'chat'=ANY(s.enabled))
);
CREATE POLICY publish_own_bot ON collaboration_channel_bots FOR INSERT TO orgmap_app WITH CHECK (
  member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM collaboration_bot_installations b
    WHERE b.organization_id=collaboration_channel_bots.organization_id AND b.room_id=collaboration_channel_bots.room_id
    AND b.member_id=collaboration_channel_bots.member_id AND b.id=collaboration_channel_bots.bot_id
    AND b.source='channel' AND b.label=collaboration_channel_bots.label
    AND encode(sha256(convert_to(b.id::text||':'||b.secret_hash,'UTF8')),'hex')=collaboration_channel_bots.routing_tag)
);
CREATE POLICY withdraw_channel_bot ON collaboration_channel_bots FOR DELETE TO orgmap_app USING (
  organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
  AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_channel_bots.organization_id
    AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND m.status='ACTIVE' AND m.member_type='MEMBER'
    AND (m.id=collaboration_channel_bots.member_id OR m.org_role='OWNER'))
);
GRANT SELECT,INSERT(organization_id,room_id,member_id,bot_id,label,routing_tag),DELETE ON collaboration_channel_bots TO orgmap_app;

-- Append the new table to each inventory without moving existing cursors.
-- Drain channel grants before bot installations.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs')||','||quote_literal('collaboration_message_reads')||','||quote_literal('collaboration_table_preferences')||','||quote_literal('collaboration_saved_messages')||','||quote_literal('collaboration_bot_installations');
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_channel_bots WHERE ctid IN (
       SELECT r.ctid FROM public.collaboration_channel_bots r WHERE r.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_channel_bots',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_CHANNEL_BOTS_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_channel_bots''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_CHANNEL_BOTS_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,rooms_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 973_collaboration_workshop_rounds.sql
-- Timed rounds do not write ballots or interim totals to the shared Yjs document.
CREATE TABLE collaboration_workshop_rounds (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  id uuid NOT NULL,
  started_by uuid NOT NULL,
  title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 100),
  area_id uuid,
  quota integer NOT NULL CHECK(quota BETWEEN 1 AND 12),
  items jsonb NOT NULL CHECK(jsonb_typeof(items)='array' AND jsonb_array_length(items)>=quota),
  totals jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(totals)='object'),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ends_at timestamptz,
  closed_at timestamptz,
  PRIMARY KEY(organization_id,room_id,id),
  FOREIGN KEY(organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX collaboration_workshop_open ON collaboration_workshop_rounds(organization_id,room_id) WHERE closed_at IS NULL;
CREATE INDEX collaboration_workshop_recent ON collaboration_workshop_rounds(organization_id,room_id,created_at DESC,id DESC);
ALTER TABLE collaboration_workshop_rounds ENABLE ROW LEVEL SECURITY;
CREATE POLICY active_workshop_round ON collaboration_workshop_rounds TO orgmap_app USING (
  organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
  AND EXISTS(SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
    WHERE r.organization_id=collaboration_workshop_rounds.organization_id AND r.id=collaboration_workshop_rounds.room_id
    AND r.kind='board' AND NOT r.archived AND 'boards'=ANY(s.enabled))
);
CREATE POLICY start_own_round ON collaboration_workshop_rounds AS RESTRICTIVE FOR INSERT TO orgmap_app WITH CHECK (
  started_by=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
  AND totals='{}'::jsonb AND closed_at IS NULL
);
GRANT SELECT, INSERT, UPDATE(totals,closed_at) ON collaboration_workshop_rounds TO orgmap_app;

CREATE TABLE collaboration_workshop_choices (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  round_id uuid NOT NULL,
  member_id uuid NOT NULL,
  card_id uuid NOT NULL,
  PRIMARY KEY(organization_id,room_id,round_id,member_id,card_id),
  FOREIGN KEY(organization_id,room_id,round_id) REFERENCES collaboration_workshop_rounds(organization_id,room_id,id) ON DELETE CASCADE,
  FOREIGN KEY(organization_id,member_id) REFERENCES members(organization_id,id) ON DELETE CASCADE
);
ALTER TABLE collaboration_workshop_choices ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_workshop_choices ON collaboration_workshop_choices TO orgmap_app USING (
  organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
  AND member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
  AND EXISTS(SELECT 1 FROM collaboration_workshop_rounds w
    WHERE w.organization_id=collaboration_workshop_choices.organization_id
    AND w.room_id=collaboration_workshop_choices.room_id AND w.id=collaboration_workshop_choices.round_id)
);
GRANT SELECT, INSERT, DELETE ON collaboration_workshop_choices TO orgmap_app;

-- Append the new table to each inventory without moving existing cursors.
-- Drain individual ballots before rounds and rooms.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs')||','||quote_literal('collaboration_message_reads')||','||quote_literal('collaboration_table_preferences')||','||quote_literal('collaboration_saved_messages')||','||quote_literal('collaboration_bot_installations')||','||quote_literal('collaboration_channel_bots');
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_workshop_choices WHERE ctid IN (
       SELECT r.ctid FROM public.collaboration_workshop_choices r WHERE r.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_workshop_choices',affected),'blobReferences','[]'::jsonb);
     END IF;
     DELETE FROM public.collaboration_workshop_rounds WHERE ctid IN (
       SELECT r.ctid FROM public.collaboration_workshop_rounds r WHERE r.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_workshop_rounds',affected),'blobReferences','[]'::jsonb);
     END IF;
$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_WORKSHOP_ROUNDS_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_workshop_choices'',''collaboration_workshop_rounds''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_WORKSHOP_ROUNDS_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,rooms_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 975_collaboration_channel_sections.sql
-- A section is an ordered index over channel IDs, never a source of room access.
-- The existing owner_update policy and tenant lifecycle cover these settings.
ALTER TABLE collaboration_settings
  ADD COLUMN channel_sections jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(channel_sections)='array' AND jsonb_array_length(channel_sections)<=80),
  ADD COLUMN section_revision integer NOT NULL DEFAULT 0 CHECK (section_revision>=0);
GRANT UPDATE(channel_sections,section_revision) ON collaboration_settings TO orgmap_app;
-- >>> 977_collaboration_channel_policy.sql
-- Existing organizations retain member creation until an owner explicitly changes it.
-- The settings table already has tenant isolation, owner-only updates and lifecycle cleanup.
ALTER TABLE collaboration_settings
  ADD COLUMN channel_policy jsonb NOT NULL DEFAULT '{"mode":"members","members":[],"roles":[]}'::jsonb
    CHECK (jsonb_typeof(channel_policy)='object' AND channel_policy->>'mode' IN ('members','owners','selected')
      AND jsonb_typeof(channel_policy->'members')='array' AND jsonb_typeof(channel_policy->'roles')='array'),
  ADD COLUMN channel_policy_revision integer NOT NULL DEFAULT 0 CHECK (channel_policy_revision>=0);
GRANT UPDATE(channel_policy,channel_policy_revision) ON collaboration_settings TO orgmap_app;
-- >>> 979_collaboration_record_pages.sql
-- Record documents are independent from the containing page snapshot.
CREATE TABLE collaboration_record_pages (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  path text NOT NULL CHECK (path ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}){0,7}$'),
  snapshot bytea NOT NULL CHECK (octet_length(snapshot) BETWEEN 2 AND 2000000),
  PRIMARY KEY (organization_id,room_id,path),
  FOREIGN KEY (organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE
);
ALTER TABLE collaboration_record_pages ENABLE ROW LEVEL SECURITY;
CREATE POLICY active_record_page ON collaboration_record_pages TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
      WHERE r.organization_id=collaboration_record_pages.organization_id AND r.id=collaboration_record_pages.room_id
        AND r.kind='page' AND NOT r.archived AND 'pages'=ANY(s.enabled))
  );
GRANT SELECT,INSERT,UPDATE(snapshot) ON collaboration_record_pages TO orgmap_app;

-- Keep existing teardown cursor positions stable. Drain record pages at the room cursor
-- before any referenced room can be removed, then include record pages in empty checks.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs')||','||quote_literal('collaboration_message_reads')||','||quote_literal('collaboration_table_preferences')||','||quote_literal('collaboration_saved_messages')||','||quote_literal('collaboration_bot_installations')||','||quote_literal('collaboration_channel_bots')||','||quote_literal('collaboration_workshop_choices')||','||quote_literal('collaboration_workshop_rounds');
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_record_pages WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_record_pages j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_record_pages',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_RECORD_PAGES_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_record_pages''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_RECORD_PAGES_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,rooms_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 981_collaboration_spaces.sql
-- A forum shares channel membership, history and lifecycle. A shortcut never grants access.
ALTER TABLE collaboration_rooms
  ADD COLUMN forum boolean NOT NULL DEFAULT false CHECK (NOT forum OR kind='channel'),
  ADD COLUMN sidebar_card boolean NOT NULL DEFAULT false
    CHECK (NOT sidebar_card OR (kind IN ('channel','page') AND personal_owner_id IS NULL));
GRANT UPDATE(sidebar_card) ON collaboration_rooms TO orgmap_app;

-- Quotes link to another message in this room, independently of the thread parent.
ALTER TABLE collaboration_messages
  ADD COLUMN quote_id uuid,
  ADD CHECK (quote_id IS DISTINCT FROM id),
  ADD FOREIGN KEY (organization_id,room_id,quote_id)
    REFERENCES collaboration_messages(organization_id,room_id,id);
CREATE INDEX collaboration_message_quotes ON collaboration_messages(organization_id,room_id,quote_id) WHERE quote_id IS NOT NULL;
-- >>> 983_collaboration_page_history.sql
-- Page state follows the same RLS and deletion lifecycle as its room.
ALTER TABLE collaboration_rooms
 ADD COLUMN page_locked boolean NOT NULL DEFAULT false CHECK (NOT page_locked OR kind='page'),
 ADD COLUMN page_edits bigint NOT NULL DEFAULT 0,
 ADD COLUMN page_edited_at timestamptz,
 ADD COLUMN page_editor uuid,
 ADD COLUMN page_history jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(page_history)='array' AND jsonb_array_length(page_history)<=8);
GRANT UPDATE(page_locked) ON collaboration_rooms TO orgmap_app;

CREATE FUNCTION orgmap_page_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF OLD.kind <> 'page' OR NEW.snapshot IS NOT DISTINCT FROM OLD.snapshot THEN RETURN NEW; END IF;
 IF OLD.page_locked THEN RAISE EXCEPTION 'PAGE_LOCKED' USING ERRCODE='42501'; END IF;
 IF OLD.snapshot IS NOT NULL THEN
   NEW.page_history := jsonb_build_array(jsonb_build_object(
     'version', OLD.page_edits::text, 'at',coalesce(OLD.page_edited_at,OLD.created_at),
     'author',OLD.page_editor,'source',encode(OLD.snapshot,'base64')
   )) || (OLD.page_history - 7);
 END IF;
 NEW.page_edits := OLD.page_edits+1;
 NEW.page_edited_at := clock_timestamp();
 NEW.page_editor := nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid;
 RETURN NEW;
END $$;
CREATE TRIGGER collaboration_page_revision BEFORE UPDATE OF snapshot ON collaboration_rooms
FOR EACH ROW EXECUTE FUNCTION orgmap_page_revision();
-- >>> 985_collaboration_drawing.sql
-- Native shared drawings deliberately use a separate document from the classic canvas.
-- Keep the same row, RLS policy, archive lifecycle and tenant deletion perimeter.
ALTER TABLE collaboration_rooms
  ADD COLUMN drawing_snapshot bytea,
  ADD COLUMN drawing_revision bigint NOT NULL DEFAULT 0,
  ADD CONSTRAINT collaboration_drawing_valid CHECK (
    (drawing_snapshot IS NULL AND drawing_revision=0) OR
    (kind='board' AND drawing_snapshot IS NOT NULL AND
     octet_length(drawing_snapshot) BETWEEN 1 AND 16777216 AND drawing_revision>0)
  );
GRANT UPDATE(drawing_snapshot,drawing_revision) ON collaboration_rooms TO orgmap_app;
-- >>> 987_collaboration_drawing_history.sql
-- Same RLS, archive and tenant deletion boundary as the current drawing.
-- Keep binary history separate from the small metadata used by the list.
ALTER TABLE collaboration_rooms
  ADD COLUMN drawing_editor uuid,
  ADD COLUMN drawing_edited_at timestamptz,
  ADD COLUMN drawing_versions bytea[] NOT NULL DEFAULT '{}',
  ADD COLUMN drawing_history jsonb NOT NULL DEFAULT '[]',
  ADD CONSTRAINT drawing_history_matches CHECK (
    jsonb_typeof(drawing_history)='array'
    AND jsonb_array_length(drawing_history)=cardinality(drawing_versions)
    AND cardinality(drawing_versions)<=8
    AND (kind='board' OR cardinality(drawing_versions)=0)
  );

CREATE FUNCTION orgmap_drawing_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.drawing_snapshot IS NOT DISTINCT FROM OLD.drawing_snapshot THEN
    IF NEW.drawing_revision<>OLD.drawing_revision THEN
      RAISE EXCEPTION 'DRAWING_REVISION_INVALID' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.kind<>'board' OR OLD.archived OR NEW.drawing_revision<>OLD.drawing_revision+1 THEN
    RAISE EXCEPTION 'DRAWING_REVISION_INVALID' USING ERRCODE='23514';
  END IF;
  IF OLD.drawing_snapshot IS NOT NULL THEN
    NEW.drawing_versions := array_prepend(OLD.drawing_snapshot,OLD.drawing_versions[1:7]);
    NEW.drawing_history := jsonb_build_array(jsonb_build_object(
      'revision',OLD.drawing_revision::text, 'authorId',OLD.drawing_editor, 'at',OLD.drawing_edited_at
    )) || (OLD.drawing_history - 7);
  END IF;
  NEW.drawing_editor := nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid;
  NEW.drawing_edited_at := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER collaboration_drawing_revision BEFORE UPDATE OF drawing_snapshot,drawing_revision ON collaboration_rooms
FOR EACH ROW EXECUTE FUNCTION orgmap_drawing_revision();
-- >>> 989_collaboration_fluxer_checkpoints.sql
CREATE TABLE collaboration_fluxer_checkpoints (
 organization_id uuid NOT NULL,
 room_id uuid NOT NULL,
 member_id uuid NOT NULL,
 binding_id uuid NOT NULL DEFAULT gen_random_uuid(),
 UNIQUE (organization_id,member_id,binding_id),
 version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
 checkpoint jsonb NOT NULL CHECK (jsonb_typeof(checkpoint)='object' AND octet_length(checkpoint::text)<2048),
 PRIMARY KEY (organization_id,room_id,member_id),
 FOREIGN KEY (organization_id,room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE,
 FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id) ON DELETE CASCADE
);
ALTER TABLE collaboration_fluxer_checkpoints ENABLE ROW LEVEL SECURITY;
CREATE POLICY fluxer_checkpoint_recipient ON collaboration_fluxer_checkpoints FOR ALL TO orgmap_app USING (
 organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
 AND member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
 AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_fluxer_checkpoints.organization_id AND m.id=collaboration_fluxer_checkpoints.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
 AND EXISTS (SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id WHERE r.organization_id=collaboration_fluxer_checkpoints.organization_id AND r.id=collaboration_fluxer_checkpoints.room_id AND r.kind='channel' AND NOT r.archived AND r.personal_owner_id IS NULL AND 'chat'=ANY(s.enabled))
);
GRANT SELECT,INSERT,UPDATE(checkpoint,version) ON collaboration_fluxer_checkpoints TO orgmap_app;

-- A previously queued notification cannot point to a subsequent grant.
CREATE FUNCTION orgmap_fluxer_binding() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF (OLD.checkpoint - 'after') IS DISTINCT FROM (NEW.checkpoint - 'after') THEN
    NEW.binding_id := gen_random_uuid();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER collaboration_fluxer_binding BEFORE UPDATE OF checkpoint ON collaboration_fluxer_checkpoints
FOR EACH ROW EXECUTE FUNCTION orgmap_fluxer_binding();

-- Keep existing teardown cursor positions stable. Drain Fluxer checkpoints at the room cursor
-- before any referenced room can be removed, then include Fluxer checkpoints in empty checks.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs')||','||quote_literal('collaboration_message_reads')||','||quote_literal('collaboration_table_preferences')||','||quote_literal('collaboration_saved_messages')||','||quote_literal('collaboration_bot_installations')||','||quote_literal('collaboration_channel_bots')||','||quote_literal('collaboration_workshop_choices')||','||quote_literal('collaboration_workshop_rounds')||','||quote_literal('collaboration_record_pages');
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_fluxer_checkpoints WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_fluxer_checkpoints j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_checkpoints',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_FLUXER_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_fluxer_checkpoints''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_FLUXER_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,rooms_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 991_collaboration_library_layouts.sql
-- Personal navigation only. Room access is checked independently on every read/write.
CREATE TABLE collaboration_library_layouts (
  organization_id uuid NOT NULL,
  member_id uuid NOT NULL,
  context_key text NOT NULL CHECK (context_key='all' OR context_key ~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'),
  layout jsonb NOT NULL CHECK (jsonb_typeof(layout)='object' AND octet_length(layout::text)<=262144),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  PRIMARY KEY (organization_id, member_id, context_key),
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id) ON DELETE CASCADE
);
ALTER TABLE collaboration_library_layouts ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_library_layout ON collaboration_library_layouts TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND member_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_library_layouts.organization_id
      AND m.id=collaboration_library_layouts.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
    AND EXISTS (SELECT 1 FROM collaboration_settings s WHERE s.organization_id=collaboration_library_layouts.organization_id AND 'pages'=ANY(s.enabled))
  );
GRANT SELECT,INSERT,UPDATE(layout,version) ON collaboration_library_layouts TO orgmap_app;

-- Keep existing teardown cursor positions stable. Drain library layouts at the room cursor
-- before any referenced room can be removed, then include library layouts in empty checks.
DO $migration$
DECLARE
  signature text;
  definition text;
  marker constant text := quote_literal('collaboration_settings')||','||quote_literal('collaboration_reactions')||','||quote_literal('collaboration_agent_jobs')||','||quote_literal('collaboration_message_reads')||','||quote_literal('collaboration_table_preferences')||','||quote_literal('collaboration_saved_messages')||','||quote_literal('collaboration_bot_installations')||','||quote_literal('collaboration_channel_bots')||','||quote_literal('collaboration_workshop_choices')||','||quote_literal('collaboration_workshop_rounds')||','||quote_literal('collaboration_record_pages')||','||quote_literal('collaboration_fluxer_checkpoints');
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_library_layouts WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_library_layouts j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_library_layouts',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,marker,'')))/length(marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_LIBRARY_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,marker,marker||',''collaboration_library_layouts''');
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_LIBRARY_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,rooms_replacement);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
-- >>> 993_collaboration_page_audience.sql
-- Publish a single personal page under an explicitly selected shared parent.
-- The application keeps its existing column privileges. Only this operation
-- can remove the personal owner, after checking the active tenant membership.
CREATE FUNCTION orgmap_share_personal_page(p_page uuid, p_parent uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  tenant uuid := nullif(current_setting('orgmap.organization_id',true),'')::uuid;
  actor uuid := nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid;
  target_circle uuid;
  locked boolean;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.members
     WHERE organization_id=tenant AND id=actor AND status='ACTIVE' AND member_type='MEMBER'
  ) OR NOT EXISTS (
    SELECT 1 FROM public.collaboration_settings WHERE organization_id=tenant AND 'pages'=ANY(enabled)
  ) THEN RETURN 'unavailable'; END IF;

  PERFORM 1 FROM public.organizations WHERE id=tenant FOR UPDATE;
  SELECT page_locked INTO locked FROM public.collaboration_rooms
   WHERE organization_id=tenant AND id=p_page AND personal_owner_id=actor
     AND kind='page' AND NOT archived FOR UPDATE;
  IF NOT FOUND THEN RETURN 'unavailable'; END IF;
  IF locked THEN RETURN 'locked'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.collaboration_rooms WHERE organization_id=tenant AND parent_id=p_page
  ) THEN RETURN 'children'; END IF;
  IF p_parent IS NOT NULL THEN
    SELECT circle_id INTO target_circle FROM public.collaboration_rooms
     WHERE organization_id=tenant AND id=p_parent AND kind='page'
       AND personal_owner_id IS NULL AND NOT archived;
    IF NOT FOUND THEN RETURN 'unavailable'; END IF;
  END IF;
  UPDATE public.collaboration_rooms
     SET personal_owner_id=NULL, parent_id=p_parent, circle_id=target_circle
   WHERE organization_id=tenant AND id=p_page;
  RETURN 'shared';
END
$$;
REVOKE ALL ON FUNCTION orgmap_share_personal_page(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmap_share_personal_page(uuid,uuid) TO orgmap_app;
-- >>> 995_collaboration_form_grants.sql
ALTER TABLE collaboration_rooms
  ADD COLUMN form_grants jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(form_grants) = 'object' AND pg_column_size(form_grants) <= 16384);

CREATE FUNCTION orgmap_configure_collection_form(
  p_room uuid, p_grant uuid, p_config jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  tenant uuid := nullif(current_setting('orgmap.organization_id',true),'')::uuid;
  actor uuid := nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid;
  current_grants jsonb;
BEGIN
  SELECT r.form_grants INTO current_grants FROM public.collaboration_rooms r
   JOIN public.members m ON m.organization_id=r.organization_id AND m.id=actor
   JOIN public.collaboration_settings s ON s.organization_id=r.organization_id
   WHERE r.organization_id=tenant AND r.id=p_room AND r.kind='page' AND NOT r.archived
     AND 'pages'=ANY(s.enabled) AND m.status='ACTIVE' AND m.member_type='MEMBER'
     AND (r.personal_owner_id=m.id OR (r.personal_owner_id IS NULL AND m.org_role='OWNER'))
   FOR UPDATE OF r;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_config IS NOT NULL AND (
    (SELECT count(*) FROM jsonb_object_keys(current_grants)) >= 12 OR
    NOT EXISTS (
      SELECT 1 FROM public.members m WHERE m.organization_id=tenant
      AND m.id=(p_config->>'recipient')::uuid AND m.status='ACTIVE'
    )
  ) THEN RETURN false; END IF;

  UPDATE public.collaboration_rooms SET form_grants = CASE
    WHEN p_config IS NULL THEN current_grants - p_grant::text
    ELSE jsonb_set(current_grants, ARRAY[p_grant::text], p_config)
  END WHERE organization_id=tenant AND id=p_room;
  RETURN true;
END
$$;

CREATE FUNCTION orgmap_collection_form_access(
  p_room uuid, p_grant uuid, p_lock boolean, p_snapshot bytea DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  tenant uuid := nullif(current_setting('orgmap.organization_id',true),'')::uuid;
  actor uuid := nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid;
  source_snapshot bytea;
  grant_config jsonb;
BEGIN
  -- Writers serialize with all other collaboration writes to the same room.
  IF p_lock OR p_snapshot IS NOT NULL THEN
    PERFORM 1 FROM public.collaboration_rooms
      WHERE organization_id=tenant AND id=p_room FOR UPDATE;
  END IF;
  SELECT r.snapshot,r.form_grants->p_grant::text INTO source_snapshot,grant_config
    FROM public.collaboration_rooms r
    JOIN public.members m ON m.organization_id=r.organization_id AND m.id=actor
    JOIN public.collaboration_settings s ON s.organization_id=r.organization_id
   WHERE r.organization_id=tenant AND r.id=p_room AND r.kind='page' AND NOT r.archived
     AND NOT r.page_locked AND r.form_grants->p_grant::text->>'recipient'=actor::text
     AND m.status='ACTIVE' AND 'pages'=ANY(s.enabled);
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF p_snapshot IS NOT NULL THEN
    IF octet_length(p_snapshot)>2000000 THEN RETURN NULL; END IF;
    UPDATE public.collaboration_rooms SET snapshot=p_snapshot WHERE organization_id=tenant AND id=p_room;
    RETURN jsonb_build_object('saved',true);
  END IF;
  RETURN jsonb_build_object('config',grant_config,'document',encode(source_snapshot,'base64'));
END
$$;

REVOKE ALL ON FUNCTION orgmap_configure_collection_form(uuid,uuid,jsonb),
  orgmap_collection_form_access(uuid,uuid,boolean,bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmap_configure_collection_form(uuid,uuid,jsonb),
  orgmap_collection_form_access(uuid,uuid,boolean,bytea) TO orgmap_app;
-- >>> 997_collaboration_protected_rows.sql
ALTER TABLE collaboration_rooms
  ADD COLUMN protected_rows jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(protected_rows)='object' AND pg_column_size(protected_rows)<=8192),
  ADD COLUMN protection_revision integer NOT NULL DEFAULT 0 CHECK (protection_revision>=0);

-- Only a current OWNER can make a shared record private. The application derives
-- the redacted snapshots under the same source-room lock before calling this function.
CREATE FUNCTION orgmap_relocate_collection_row(
  p_source uuid,p_destination uuid,p_path text,p_title text,
  p_shared bytea,p_shared_history jsonb,p_private bytea,p_private_history jsonb
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE
  tenant uuid := nullif(current_setting('orgmap.organization_id',true),'')::uuid;
  actor uuid := nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid;
  old_links jsonb;
BEGIN
  IF p_path !~ '^[a-f0-9-]{36}/[a-f0-9-]{36}$' OR
     octet_length(p_shared)>2000000 OR octet_length(p_private)>2000000 OR
     NOT EXISTS (SELECT 1 FROM public.members WHERE organization_id=tenant AND id=actor
       AND status='ACTIVE' AND member_type='MEMBER' AND org_role='OWNER') OR
     NOT EXISTS (SELECT 1 FROM public.collaboration_settings WHERE organization_id=tenant AND 'pages'=ANY(enabled))
  THEN RETURN false; END IF;

  SELECT protected_rows INTO old_links FROM public.collaboration_rooms WHERE
    organization_id=tenant AND id=p_source AND kind='page' AND personal_owner_id IS NULL
    AND NOT archived AND NOT page_locked FOR UPDATE;
  IF NOT FOUND OR old_links ? p_path OR (SELECT count(*) FROM jsonb_object_keys(old_links)) >= 12
  THEN RETURN false; END IF;

  INSERT INTO public.collaboration_rooms(organization_id,id,kind,title,personal_owner_id)
  VALUES (tenant,p_destination,'page',p_title,actor);
  UPDATE public.collaboration_rooms SET snapshot=p_private WHERE organization_id=tenant AND id=p_destination;
  UPDATE public.collaboration_rooms SET page_history=p_private_history,
    page_edits=GREATEST(page_edits,coalesce((SELECT max((item->>'version')::bigint)+1
      FROM jsonb_array_elements(p_private_history) item),0))
    WHERE organization_id=tenant AND id=p_destination;

  UPDATE public.collaboration_record_pages SET room_id=p_destination
    WHERE organization_id=tenant AND room_id=p_source AND (path=p_path OR path LIKE p_path||'/%');
  UPDATE public.collaboration_rooms SET snapshot=p_shared WHERE organization_id=tenant AND id=p_source;
  -- The existing revision trigger appended the old snapshot. Replace that
  -- history inside this transaction with the equivalent redacted revisions.
  UPDATE public.collaboration_rooms SET page_history=p_shared_history,
    protected_rows=jsonb_set(old_links,ARRAY[p_path],to_jsonb(p_destination)),
    protection_revision=protection_revision+1 WHERE organization_id=tenant AND id=p_source;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION orgmap_relocate_collection_row(uuid,uuid,text,text,bytea,jsonb,bytea,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmap_relocate_collection_row(uuid,uuid,text,text,bytea,jsonb,bytea,jsonb) TO orgmap_app;
-- >>> 999_collaboration_fluxer_creation.sql
-- Store approved Fluxer channel operations and their verified links.
CREATE TABLE collaboration_fluxer_channel_intents (
  organization_id uuid NOT NULL,
  member_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  guild_id text NOT NULL CHECK (guild_id ~ '^[1-9][0-9]{15,19}$'),
  subject text NOT NULL CHECK (subject ~ '^[1-9][0-9]{15,19}$'),
  channel_id text CHECK (channel_id ~ '^[1-9][0-9]{15,19}$'),
  expires_at timestamptz NOT NULL,
  verified_at timestamptz CHECK (verified_at IS NULL OR channel_id IS NOT NULL),
  intent jsonb NOT NULL CHECK (jsonb_typeof(intent) = 'object' AND octet_length(intent::text) < 32768),
  PRIMARY KEY (organization_id, member_id, operation_id),
  UNIQUE (guild_id, channel_id),
  FOREIGN KEY (organization_id, member_id) REFERENCES members(organization_id,id) ON DELETE CASCADE
);
ALTER TABLE collaboration_fluxer_channel_intents ENABLE ROW LEVEL SECURITY;
CREATE POLICY collaboration_channel_intent_actor ON collaboration_fluxer_channel_intents
  FOR ALL TO orgmap_app USING (
    organization_id = nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND member_id = nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
  );
GRANT SELECT, INSERT, UPDATE (channel_id,verified_at) ON collaboration_fluxer_channel_intents TO orgmap_app;

-- Verified native projections are separate from classic rooms. Their IDs are
-- link anchors, and existing channel and notification mappings do not change.
CREATE TABLE collaboration_fluxer_channel_links (
  organization_id uuid NOT NULL,
  creator_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  guild_id text NOT NULL,
  channel_id text NOT NULL,
  readers uuid[] NOT NULL CHECK (cardinality(readers) BETWEEN 1 AND 100),
  PRIMARY KEY (organization_id,id),
  UNIQUE (organization_id,creator_id,operation_id),
  UNIQUE (guild_id,channel_id),
  FOREIGN KEY (organization_id,creator_id,operation_id)
    REFERENCES collaboration_fluxer_channel_intents(organization_id,member_id,operation_id) ON DELETE CASCADE
);
ALTER TABLE collaboration_fluxer_channel_links ENABLE ROW LEVEL SECURITY;
CREATE POLICY collaboration_fluxer_link_viewer ON collaboration_fluxer_channel_links
  FOR SELECT TO orgmap_app USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid=ANY(readers)
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=collaboration_fluxer_channel_links.organization_id
      AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
      AND m.status='ACTIVE' AND m.member_type='MEMBER')
    AND EXISTS (SELECT 1 FROM collaboration_settings s WHERE s.organization_id=collaboration_fluxer_channel_links.organization_id
      AND 'chat'=ANY(s.enabled))
  );
CREATE POLICY collaboration_fluxer_link_creator ON collaboration_fluxer_channel_links
  FOR INSERT TO orgmap_app WITH CHECK (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND creator_id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM collaboration_fluxer_channel_intents i
      WHERE i.organization_id=collaboration_fluxer_channel_links.organization_id
      AND i.member_id=collaboration_fluxer_channel_links.creator_id
      AND i.operation_id=collaboration_fluxer_channel_links.operation_id
      AND i.guild_id=collaboration_fluxer_channel_links.guild_id
      AND i.channel_id=collaboration_fluxer_channel_links.channel_id AND i.verified_at IS NOT NULL)
  );
GRANT SELECT,INSERT ON collaboration_fluxer_channel_links TO orgmap_app;

-- Drain projections before intents at the existing rooms cursor. During
-- organization purge no new channel operation can enter this tenant.
DO $migration$
DECLARE
  signature text;
  definition text;
  owned_marker constant text := '''collaboration_record_pages'',''collaboration_fluxer_checkpoints'',''collaboration_library_layouts''';
  new_sets constant text := ',''collaboration_fluxer_channel_links'',''collaboration_fluxer_channel_intents''';
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $drain$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_fluxer_channel_links WHERE ctid IN (
       SELECT l.ctid FROM public.collaboration_fluxer_channel_links l WHERE l.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_channel_links',affected),'blobReferences','[]'::jsonb);
     END IF;
     DELETE FROM public.collaboration_fluxer_channel_intents WHERE ctid IN (
       SELECT i.ctid FROM public.collaboration_fluxer_channel_intents i WHERE i.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_channel_intents',affected),'blobReferences','[]'::jsonb);
     END IF;$drain$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,owned_marker,'')))/length(owned_marker) <> 1
      OR strpos(definition,'collaboration_fluxer_channel_links') <> 0 THEN
      RAISE EXCEPTION 'COLLABORATION_FLUXER_CREATION_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,owned_marker,owned_marker||new_sets);
  END LOOP;
  SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure)
    INTO definition;
  IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1
    OR strpos(definition,'collaboration_fluxer_channel_links') <> 0 THEN
    RAISE EXCEPTION 'COLLABORATION_FLUXER_CREATION_TEARDOWN_CONFLICT' USING ERRCODE='55000';
  END IF;
  EXECUTE replace(definition,rooms_marker,rooms_replacement);
END $migration$;
-- >>> 999_collaboration_rules.sql
CREATE TABLE collaboration_automation_rules (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  id uuid NOT NULL,
  owner_id uuid NOT NULL,
  scope text NOT NULL CHECK (scope IN ('organization','page','database')),
  event text NOT NULL CHECK (event IN ('page.updated','record.created','record.updated','record.deleted')),
  condition text NOT NULL CHECK (condition IN ('any','self','others')),
  action text NOT NULL CHECK (action IN ('history','webhook')),
  room_id uuid,
  target_id uuid,
  destination_id uuid,
  state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','paused','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id,id),
  CHECK ((scope='organization') = (room_id IS NULL) AND (room_id IS NULL) = (target_id IS NULL)),
  CHECK (scope<>'page' OR room_id=target_id),
  CHECK (scope<>'database' OR event<>'page.updated'),
  CHECK ((action='webhook') = (destination_id IS NOT NULL))
);
CREATE INDEX collaboration_active_automation_rules
  ON collaboration_automation_rules(organization_id,room_id) WHERE state='active';

CREATE TABLE collaboration_automation_runs (
  organization_id uuid NOT NULL,
  id uuid NOT NULL,
  rule_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('page.updated','record.created','record.updated','record.deleted')),
  occurred_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('recorded','unavailable','pending')),
  delivery_id uuid,
  PRIMARY KEY (organization_id,id),
  FOREIGN KEY (organization_id,rule_id) REFERENCES collaboration_automation_rules(organization_id,id),
  CHECK ((status='pending') = (delivery_id IS NOT NULL))
);
CREATE INDEX collaboration_recent_automation_runs
  ON collaboration_automation_runs(organization_id,occurred_at DESC,id DESC);

DO $migration$
DECLARE
  target text;
  tenant_member text := $policy$
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=%1$I.organization_id
      AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
      AND m.status='ACTIVE' AND m.member_type='MEMBER' %2$s)
    AND EXISTS (SELECT 1 FROM collaboration_settings s
      WHERE s.organization_id=%1$I.organization_id AND 'pages'=ANY(s.enabled))
  $policy$;
  tenant_owner text := 'AND m.org_role=''OWNER''';
BEGIN
  FOREACH target IN ARRAY ARRAY['collaboration_automation_rules','collaboration_automation_runs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',target);
    EXECUTE format('CREATE POLICY automation_read ON %I FOR SELECT TO orgmap_app USING (%s)',target,
      format(tenant_member,target,CASE WHEN target='collaboration_automation_runs' THEN tenant_owner ELSE '' END));
    EXECUTE format('CREATE POLICY automation_write ON %I FOR INSERT TO orgmap_app WITH CHECK (%s)',target,
      format(tenant_member,target,CASE WHEN target='collaboration_automation_rules' THEN tenant_owner ELSE '' END));
    EXECUTE format('GRANT SELECT,INSERT ON %I TO orgmap_app',target);
  END LOOP;
  EXECUTE format('CREATE POLICY automation_update ON collaboration_automation_rules FOR UPDATE TO orgmap_app USING (%s)',
    format(tenant_member,'collaboration_automation_rules',tenant_owner));
END $migration$;
GRANT UPDATE(state) ON collaboration_automation_rules TO orgmap_app;

-- Drain runs before rules without changing the cursor positions of prior
-- teardown stages. Delivery outcomes remain owned by Interoperability.
DO $migration$
DECLARE
  signature text;
  definition text;
  owned_marker constant text := '''collaboration_fluxer_channel_links'',''collaboration_fluxer_channel_intents''';
  new_sets constant text := ',''collaboration_automation_rules'',''collaboration_automation_runs''';
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $drain$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_automation_runs WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_automation_runs j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_automation_runs',affected),'blobReferences','[]'::jsonb);
     END IF;
     DELETE FROM public.collaboration_automation_rules WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_automation_rules j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_automation_rules',affected),'blobReferences','[]'::jsonb);
     END IF;$drain$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,owned_marker,'')))/length(owned_marker) <> 1
      OR strpos(definition,'collaboration_automation_rules') <> 0 THEN
      RAISE EXCEPTION 'COLLABORATION_AUTOMATION_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,owned_marker,owned_marker||new_sets);
  END LOOP;
  SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure)
    INTO definition;
  IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1
    OR strpos(definition,'collaboration_automation_rules') <> 0 THEN
    RAISE EXCEPTION 'COLLABORATION_AUTOMATION_TEARDOWN_CONFLICT' USING ERRCODE='55000';
  END IF;
  EXECUTE replace(definition,rooms_marker,rooms_replacement);
END $migration$;
-- >>> 999_collaboration_webhooks.sql
-- Managed Base destinations have the same tenant isolation and teardown as
-- existing interoperability connections. Their URL and signing key are sealed.
ALTER TABLE interop_connections
  ADD COLUMN base_webhook_masked_url text,
  ADD COLUMN base_webhook_credentials text,
  ADD CONSTRAINT interop_base_webhook_shape CHECK (
    (base_webhook_masked_url IS NULL AND base_webhook_credentials IS NULL)
    OR (provider = 'LOCAL' AND base_webhook_masked_url IS NOT NULL AND
      (state = 'REVOKED' OR (state = 'CONFIGURED' AND base_webhook_credentials IS NOT NULL)))
  );

ALTER TABLE collaboration_automation_rules
  ADD COLUMN group_id uuid,
  ADD COLUMN name text;

GRANT UPDATE (group_id, name) ON collaboration_automation_rules TO orgmap_app;
-- >>> 999_collaboration_webhooks_selected_payload.sql
ALTER TABLE collaboration_automation_rules
  ADD COLUMN payload_fields text[] NOT NULL DEFAULT '{}'::text[],
  ADD CONSTRAINT collaboration_automation_payload_fields_check CHECK (
    cardinality(payload_fields)=0
    OR (action='webhook' AND array_ndims(payload_fields)=1 AND (
      (scope='page' AND cardinality(payload_fields)<=2
        AND payload_fields <@ ARRAY['pageTitle','pageText']::text[])
      OR (scope='database' AND cardinality(payload_fields)<=3
        AND payload_fields <@ ARRAY['databaseTitle','recordName','recordStatus']::text[])
    ))
  );
-- >>> 999_collaboration_webhooks_typed_properties.sql
ALTER TABLE collaboration_automation_rules
  DROP CONSTRAINT collaboration_automation_rules_event_check,
  DROP CONSTRAINT collaboration_automation_payload_fields_check,
  ADD COLUMN property_trigger jsonb,
  ADD COLUMN property_conditions jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD CONSTRAINT collaboration_automation_rules_event_check CHECK (
    event IN ('page.updated','record.created','record.updated','record.deleted','property.changed')
  ),
  ADD CONSTRAINT collaboration_automation_property_trigger_check CHECK (
    (property_trigger IS NOT NULL) = (event='property.changed')
    AND (property_trigger IS NULL OR (scope IN ('page','database') AND jsonb_typeof(property_trigger)='object'))
  ),
  ADD CONSTRAINT collaboration_automation_property_conditions_check CHECK (
    CASE WHEN jsonb_typeof(property_conditions)='array'
      THEN jsonb_array_length(property_conditions) <= 12
        AND (scope<>'organization' OR property_conditions='[]'::jsonb)
      ELSE false END
  ),
  ADD CONSTRAINT collaboration_automation_payload_fields_check CHECK (
    cardinality(payload_fields)=0
    OR (action='webhook' AND array_ndims(payload_fields)=1 AND cardinality(payload_fields)<=64 AND (
      (scope='organization' AND array_position(payload_fields,NULL) IS NULL
        AND payload_fields <@ ARRAY['organizationId','organizationName']::text[])
      OR (scope='page' AND array_to_string(payload_fields,',','-') ~
        '^(organizationId|organizationName|pageTitle|pageText|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12})(,(organizationId|organizationName|pageTitle|pageText|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}))*$')
      OR (scope='database' AND array_to_string(payload_fields,',','-') ~
        '^(organizationId|organizationName|databaseTitle|recordName|recordStatus|recordPeriod|recordLocation|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12})(,(organizationId|organizationName|databaseTitle|recordName|recordStatus|recordPeriod|recordLocation|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}))*$')
    ))
  );

ALTER TABLE collaboration_automation_runs
  DROP CONSTRAINT collaboration_automation_runs_event_check,
  ADD CONSTRAINT collaboration_automation_runs_event_check CHECK (
    event IN ('page.updated','record.created','record.updated','record.deleted','property.changed')
  );
-- >>> 999_collaboration_webhooks_whole_content.sql
-- NULL means the shared page has not been indexed yet. The empty array
-- distinguishes a page with no external sources from pre-upgrade data.
ALTER TABLE collaboration_rooms ADD COLUMN automation_dependency_pages uuid[];
GRANT UPDATE (automation_dependency_pages) ON collaboration_rooms TO orgmap_app;
CREATE INDEX collaboration_automation_dependency_pages
  ON collaboration_rooms USING gin (automation_dependency_pages)
  WHERE kind='page' AND personal_owner_id IS NULL AND NOT archived;

-- Keep pageText as a separate, bounded export for existing rules.
ALTER TABLE collaboration_automation_rules
  DROP CONSTRAINT collaboration_automation_payload_fields_check,
  ADD CONSTRAINT collaboration_automation_payload_fields_check CHECK (
    cardinality(payload_fields)=0
    OR (action='webhook' AND array_ndims(payload_fields)=1 AND cardinality(payload_fields)<=64 AND (
      (scope='organization' AND array_position(payload_fields,NULL) IS NULL
        AND payload_fields <@ ARRAY['organizationId','organizationName']::text[])
      OR (scope='page' AND array_to_string(payload_fields,',','-') ~
        '^(organizationId|organizationName|pageTitle|pageText|pageContent|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12})(,(organizationId|organizationName|pageTitle|pageText|pageContent|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}))*$')
      OR (scope='database' AND array_to_string(payload_fields,',','-') ~
        '^(organizationId|organizationName|databaseTitle|recordName|recordStatus|recordPeriod|recordLocation|recordContent|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12})(,(organizationId|organizationName|databaseTitle|recordName|recordStatus|recordPeriod|recordLocation|recordContent|[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}))*$')
    ))
  );
