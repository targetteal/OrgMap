-- Marco 2: multi-organization Fluxer circle categories, private nominal channel
-- metadata, managed channel webhooks, and secure channel-bot lookup.
-- Strictly additive over 952; foundation foreign keys omit ON DELETE CASCADE.

ALTER TABLE collaboration_fluxer_channels
  ADD COLUMN is_private boolean NOT NULL DEFAULT false,
  ADD COLUMN reader_member_ids uuid[] NOT NULL DEFAULT ARRAY[]::uuid[],
  ADD COLUMN channel_type integer NOT NULL DEFAULT 0 CHECK (channel_type IN (0, 2, 5, 15, 16));

CREATE TABLE collaboration_fluxer_categories (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  circle_id uuid NOT NULL,
  fluxer_guild_id text NOT NULL CHECK (fluxer_guild_id ~ '^[1-9][0-9]{15,19}$'),
  fluxer_category_id text NOT NULL UNIQUE CHECK (fluxer_category_id ~ '^[1-9][0-9]{15,19}$'),
  category_name text NOT NULL CHECK (length(btrim(category_name)) BETWEEN 1 AND 100),
  default_room_id uuid,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, circle_id),
  FOREIGN KEY (organization_id, circle_id) REFERENCES entities(organization_id, id),
  FOREIGN KEY (organization_id, default_room_id) REFERENCES collaboration_rooms(organization_id, id)
);

CREATE INDEX collaboration_fluxer_categories_guild_idx
  ON collaboration_fluxer_categories (organization_id, fluxer_guild_id);

ALTER TABLE collaboration_fluxer_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaboration_fluxer_categories FORCE ROW LEVEL SECURITY;
CREATE POLICY collaboration_fluxer_categories_tenant ON collaboration_fluxer_categories
  USING (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON collaboration_fluxer_categories TO orgmap_app;

CREATE TABLE collaboration_fluxer_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  room_id uuid NOT NULL,
  fluxer_guild_id text NOT NULL CHECK (fluxer_guild_id ~ '^[1-9][0-9]{15,19}$'),
  fluxer_channel_id text NOT NULL CHECK (fluxer_channel_id ~ '^[1-9][0-9]{15,19}$'),
  fluxer_webhook_id text NOT NULL UNIQUE CHECK (fluxer_webhook_id ~ '^[1-9][0-9]{15,19}$'),
  fluxer_webhook_token text NOT NULL CHECK (length(fluxer_webhook_token) BETWEEN 16 AND 256),
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, room_id),
  FOREIGN KEY (organization_id, room_id) REFERENCES collaboration_rooms(organization_id, id) ON DELETE CASCADE
);

CREATE INDEX collaboration_fluxer_webhooks_guild_idx
  ON collaboration_fluxer_webhooks (organization_id, fluxer_guild_id);

ALTER TABLE collaboration_fluxer_webhooks ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaboration_fluxer_webhooks FORCE ROW LEVEL SECURITY;
CREATE POLICY collaboration_fluxer_webhooks_tenant ON collaboration_fluxer_webhooks
  USING (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON collaboration_fluxer_webhooks TO orgmap_app;

CREATE FUNCTION orgmap_resolve_fluxer_bot(p_bot_id uuid, p_secret_hash text)
RETURNS TABLE(organization_id uuid, room_id uuid, member_id uuid, label text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT b.organization_id, b.room_id, b.member_id, b.label
    FROM public.collaboration_bot_installations b
    JOIN public.organization_lifecycle l
      ON l.organization_id = b.organization_id AND l.state = 'ACTIVE'
    JOIN public.members m
      ON m.organization_id = b.organization_id AND m.id = b.member_id
     AND m.status = 'ACTIVE' AND m.member_type = 'MEMBER'
    JOIN public.collaboration_rooms r
      ON r.organization_id = b.organization_id AND r.id = b.room_id
     AND r.kind = 'channel' AND NOT r.archived AND r.personal_owner_id IS NULL
    JOIN public.collaboration_settings s
      ON s.organization_id = b.organization_id AND 'chat' = ANY(s.enabled)
   WHERE b.id = p_bot_id
     AND b.source = 'channel'
     AND b.secret_hash = p_secret_hash
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION orgmap_resolve_fluxer_bot(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmap_resolve_fluxer_bot(uuid, text) TO orgmap_app;

-- Register both new tables in foundation teardown verification and work_teardown_batch.
DO $migration$
DECLARE
  signature text;
  definition text;
  owned_marker constant text := '''collaboration_fluxer_channels'',''collaboration_fluxer_sync_jobs''';
  new_sets constant text := ',''collaboration_fluxer_categories'',''collaboration_fluxer_webhooks''';
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $drain$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_fluxer_webhooks WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_fluxer_webhooks j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_webhooks',affected),'blobReferences','[]'::jsonb);
     END IF;
     DELETE FROM public.collaboration_fluxer_categories WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_fluxer_categories j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_categories',affected),'blobReferences','[]'::jsonb);
     END IF;$drain$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,owned_marker,'')))/length(owned_marker) <> 1
      OR strpos(definition,'collaboration_fluxer_categories') <> 0 THEN
      RAISE EXCEPTION 'COLLABORATION_FLUXER_MARCO_2_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,owned_marker,owned_marker||new_sets);
  END LOOP;
  SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure)
    INTO definition;
  IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1
    OR strpos(definition,'collaboration_fluxer_categories') <> 0 THEN
    RAISE EXCEPTION 'COLLABORATION_FLUXER_MARCO_2_TEARDOWN_CONFLICT' USING ERRCODE='55000';
  END IF;
  EXECUTE replace(definition,rooms_marker,rooms_replacement);
END $migration$;
