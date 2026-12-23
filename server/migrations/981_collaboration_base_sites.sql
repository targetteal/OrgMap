-- This is a reviewed public copy, never a pointer to the live Yjs document.
CREATE TABLE collaboration_base_sites (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  token text UNIQUE CHECK (token ~ '^[A-Za-z0-9_-]{43}$'),
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot)='object'),
  settings jsonb NOT NULL CHECK (jsonb_typeof(settings)='object'),
  PRIMARY KEY (organization_id, room_id),
  FOREIGN KEY (organization_id, room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE
);
ALTER TABLE collaboration_base_sites ENABLE ROW LEVEL SECURITY;
CREATE POLICY manage_base_sites ON collaboration_base_sites TO orgmap_app USING (
  organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
  AND EXISTS (
    SELECT 1 FROM members m
    WHERE m.organization_id=collaboration_base_sites.organization_id
      AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
      AND m.status='ACTIVE' AND m.member_type='MEMBER' AND m.org_role='OWNER'
  )
  AND EXISTS (
    SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
    WHERE r.organization_id=collaboration_base_sites.organization_id AND r.id=collaboration_base_sites.room_id
      AND r.kind='page' AND r.personal_owner_id IS NULL AND NOT r.archived AND 'pages'=ANY(s.enabled)
  )
);
GRANT SELECT, INSERT, UPDATE(version,token,snapshot,settings) ON collaboration_base_sites TO orgmap_app;

-- Archive invalidates the URL permanently, including after restore.
CREATE FUNCTION public.collaboration_invalidate_base_site() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  UPDATE public.collaboration_base_sites SET token=NULL, version=version+1
    WHERE organization_id=OLD.organization_id AND room_id=OLD.id AND token IS NOT NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.collaboration_invalidate_base_site() FROM PUBLIC;
CREATE TRIGGER invalidate_base_site AFTER UPDATE OF archived,personal_owner_id ON collaboration_rooms
FOR EACH ROW WHEN (NEW.archived OR NEW.personal_owner_id IS NOT NULL)
EXECUTE FUNCTION public.collaboration_invalidate_base_site();

-- Match tenant lock order and re-check visibility after waiting for revocation.
CREATE FUNCTION public.collaboration_read_base_site(requested text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE oid uuid; result jsonb;
BEGIN
  IF current_setting('transaction_isolation')<>'read committed' THEN
    RAISE EXCEPTION 'PUBLIC_READ_COMMITTED_REQUIRED' USING ERRCODE='25001';
  END IF;
  SELECT organization_id INTO oid FROM public.collaboration_base_sites WHERE token=requested;
  IF oid IS NULL THEN RETURN NULL; END IF;
  PERFORM 1 FROM public.organizations WHERE id=oid FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT jsonb_build_object('snapshot',p.snapshot,'settings',p.settings) INTO result
    FROM public.collaboration_base_sites p
    JOIN public.collaboration_rooms r ON r.organization_id=p.organization_id AND r.id=p.room_id
    JOIN public.collaboration_settings s ON s.organization_id=p.organization_id
    JOIN public.organization_lifecycle l ON l.organization_id=p.organization_id
    WHERE p.organization_id=oid AND p.token=requested AND l.state='ACTIVE'
      AND r.kind='page' AND r.personal_owner_id IS NULL AND NOT r.archived AND 'pages'=ANY(s.enabled);
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.collaboration_read_base_site(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collaboration_read_base_site(text) TO orgmap_app;

DO $migration$
DECLARE
  signature text;
  definition text;
  owned_marker constant text := '''collaboration_record_pages'',''collaboration_fluxer_checkpoints''';
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  drain constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_base_sites WHERE ctid IN (
       SELECT p.ctid FROM public.collaboration_base_sites p WHERE p.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_base_sites',affected),'blobReferences','[]'::jsonb);
     END IF;$sql$;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'public.work_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    definition := pg_get_functiondef(signature::regprocedure);
    IF (length(definition)-length(replace(definition,owned_marker,'')))/length(owned_marker) <> 1 THEN
      RAISE EXCEPTION 'COLLABORATION_BASE_SITES_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,owned_marker,'''collaboration_base_sites'','||owned_marker);
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_BASE_SITES_TEARDOWN_CONFLICT' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,drain);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
