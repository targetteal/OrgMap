-- Multi-organization Fluxer provisioning, per-member OIDC identities, channel
-- mappings, and idempotent synchronization outbox. Strictly additive over 950;
-- foundation foreign keys omit ON DELETE CASCADE to preserve 909 teardown rules.

CREATE TABLE collaboration_fluxer_guilds (
  organization_id uuid PRIMARY KEY REFERENCES organizations(id),
  guild_id text NOT NULL UNIQUE CHECK (guild_id ~ '^[1-9][0-9]{15,19}$'),
  default_channel_id text CHECK (default_channel_id IS NULL OR default_channel_id ~ '^[1-9][0-9]{15,19}$'),
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('PROVISIONING', 'ACTIVE', 'DELETING', 'FAILED')),
  last_error text,
  provisioned_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE collaboration_fluxer_guilds ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaboration_fluxer_guilds FORCE ROW LEVEL SECURITY;
CREATE POLICY collaboration_fluxer_guilds_tenant ON collaboration_fluxer_guilds
  USING (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON collaboration_fluxer_guilds TO orgmap_app;

CREATE TABLE collaboration_fluxer_identities (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  member_id uuid NOT NULL,
  account_id uuid NOT NULL,
  oidc_subject text NOT NULL UNIQUE CHECK (length(oidc_subject) BETWEEN 16 AND 128),
  fluxer_user_id text UNIQUE CHECK (fluxer_user_id IS NULL OR fluxer_user_id ~ '^[1-9][0-9]{15,19}$'),
  guild_member_synced_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, member_id),
  FOREIGN KEY (organization_id, member_id) REFERENCES members(organization_id, id)
);

CREATE INDEX collaboration_fluxer_identities_account_idx
  ON collaboration_fluxer_identities (organization_id, account_id);

ALTER TABLE collaboration_fluxer_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaboration_fluxer_identities FORCE ROW LEVEL SECURITY;
CREATE POLICY collaboration_fluxer_identities_tenant ON collaboration_fluxer_identities
  USING (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON collaboration_fluxer_identities TO orgmap_app;

CREATE TABLE collaboration_fluxer_channels (
  organization_id uuid NOT NULL REFERENCES organizations(id),
  room_id uuid NOT NULL,
  fluxer_guild_id text NOT NULL CHECK (fluxer_guild_id ~ '^[1-9][0-9]{15,19}$'),
  fluxer_channel_id text NOT NULL UNIQUE CHECK (fluxer_channel_id ~ '^[1-9][0-9]{15,19}$'),
  fluxer_category_id text CHECK (fluxer_category_id IS NULL OR fluxer_category_id ~ '^[1-9][0-9]{15,19}$'),
  circle_id uuid,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, room_id),
  FOREIGN KEY (organization_id, room_id) REFERENCES collaboration_rooms(organization_id, id) ON DELETE CASCADE
);

CREATE INDEX collaboration_fluxer_channels_guild_idx
  ON collaboration_fluxer_channels (organization_id, fluxer_guild_id);

ALTER TABLE collaboration_fluxer_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaboration_fluxer_channels FORCE ROW LEVEL SECURITY;
CREATE POLICY collaboration_fluxer_channels_tenant ON collaboration_fluxer_channels
  USING (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON collaboration_fluxer_channels TO orgmap_app;

CREATE TABLE collaboration_fluxer_sync_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  kind text NOT NULL CHECK (kind IN ('PROVISION_GUILD', 'ADD_MEMBER', 'REMOVE_MEMBER', 'DELETE_GUILD')),
  dedupe_key text NOT NULL CHECK (length(dedupe_key) BETWEEN 1 AND 200),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, dedupe_key)
);

CREATE INDEX collaboration_fluxer_sync_jobs_pending_idx
  ON collaboration_fluxer_sync_jobs (state, next_attempt_at)
  WHERE state IN ('PENDING', 'FAILED');

ALTER TABLE collaboration_fluxer_sync_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE collaboration_fluxer_sync_jobs FORCE ROW LEVEL SECURITY;
CREATE POLICY collaboration_fluxer_sync_jobs_tenant ON collaboration_fluxer_sync_jobs
  USING (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid)
  WITH CHECK (organization_id = nullif(current_setting('orgmap.organization_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON collaboration_fluxer_sync_jobs TO orgmap_app;

-- Register all 4 tables in foundation teardown verification and work_teardown_batch.
DO $migration$
DECLARE
  signature text;
  definition text;
  owned_marker constant text := '''collaboration_automation_rules'',''collaboration_automation_runs''';
  new_sets constant text := ',''collaboration_fluxer_guilds'',''collaboration_fluxer_identities'',''collaboration_fluxer_channels'',''collaboration_fluxer_sync_jobs''';
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  rooms_replacement constant text := $drain$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_fluxer_sync_jobs WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_fluxer_sync_jobs j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_sync_jobs',affected),'blobReferences','[]'::jsonb);
     END IF;
     DELETE FROM public.collaboration_fluxer_channels WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_fluxer_channels j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_channels',affected),'blobReferences','[]'::jsonb);
     END IF;
     DELETE FROM public.collaboration_fluxer_identities WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_fluxer_identities j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_identities',affected),'blobReferences','[]'::jsonb);
     END IF;
     DELETE FROM public.collaboration_fluxer_guilds WHERE ctid IN (
       SELECT j.ctid FROM public.collaboration_fluxer_guilds j WHERE j.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_fluxer_guilds',affected),'blobReferences','[]'::jsonb);
     END IF;$drain$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,owned_marker,'')))/length(owned_marker) <> 1
      OR strpos(definition,'collaboration_fluxer_guilds') <> 0 THEN
      RAISE EXCEPTION 'COLLABORATION_FLUXER_PROVISIONING_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,owned_marker,owned_marker||new_sets);
  END LOOP;
  SELECT pg_get_functiondef('public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure)
    INTO definition;
  IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1
    OR strpos(definition,'collaboration_fluxer_guilds') <> 0 THEN
    RAISE EXCEPTION 'COLLABORATION_FLUXER_PROVISIONING_TEARDOWN_CONFLICT' USING ERRCODE='55000';
  END IF;
  EXECUTE replace(definition,rooms_marker,rooms_replacement);
END $migration$;
