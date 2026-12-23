CREATE TABLE collaboration_record_properties (
  organization_id uuid NOT NULL,
  room_id uuid NOT NULL,
  parent_path text NOT NULL,
  collection_id uuid NOT NULL,
  record_id uuid NOT NULL,
  sequence bigint NOT NULL CHECK (sequence > 0),
  asset_id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz,
  created_by uuid,
  edited_at timestamptz,
  edited_by uuid,
  PRIMARY KEY (organization_id, room_id, parent_path, collection_id, record_id),
  UNIQUE (organization_id, room_id, parent_path, collection_id, sequence),
  UNIQUE (organization_id, asset_id),
  FOREIGN KEY (organization_id, room_id) REFERENCES collaboration_rooms(organization_id,id) ON DELETE CASCADE
);

ALTER TABLE collaboration_record_properties ENABLE ROW LEVEL SECURITY;
CREATE POLICY visible_collection_record_properties ON collaboration_record_properties TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND EXISTS (
      SELECT 1 FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
      WHERE r.organization_id=collaboration_record_properties.organization_id
        AND r.id=collaboration_record_properties.room_id
        AND r.kind='page' AND NOT r.archived AND 'pages'=ANY(s.enabled)
    )
  );
GRANT SELECT, INSERT, UPDATE(edited_at, edited_by, asset_id, room_id) ON collaboration_record_properties TO orgmap_app;

DO $migration$
DECLARE
  signature text;
  definition text;
  owned_marker constant text := '''collaboration_record_pages'',''collaboration_fluxer_checkpoints''';
  rooms_marker constant text := 'IF t=''collaboration_rooms'' THEN';
  drain constant text := $sql$IF t='collaboration_rooms' THEN
     DELETE FROM public.collaboration_record_properties WHERE ctid IN (
       SELECT p.ctid FROM public.collaboration_record_properties p WHERE p.organization_id=p_org LIMIT p_limit);
     GET DIAGNOSTICS affected=ROW_COUNT;
     IF affected>0 THEN
       RETURN jsonb_build_object('done',false,'nextCursor',idx::text,
         'counts',jsonb_build_object('collaboration_record_properties',affected),'blobReferences','[]'::jsonb);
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
      RAISE EXCEPTION 'COLLABORATION_RECORD_PROPERTIES_LIFECYCLE_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    definition := replace(definition,owned_marker,'''collaboration_record_properties'','||owned_marker);
    IF signature LIKE 'public.work_teardown_batch(%' THEN
      IF (length(definition)-length(replace(definition,rooms_marker,'')))/length(rooms_marker) <> 1 THEN
        RAISE EXCEPTION 'COLLABORATION_RECORD_PROPERTIES_TEARDOWN_CONFLICT' USING ERRCODE='55000';
      END IF;
      definition := replace(definition,rooms_marker,drain);
    END IF;
    EXECUTE definition;
  END LOOP;
END $migration$;
