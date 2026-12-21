-- A member's own circles map style, per organization. The organization's style
-- stays in administration_settings (display.map); this row only exists when a
-- member chose something different. Guests never have one.
CREATE TABLE administration_map_style_personal (
  organization_id uuid NOT NULL,
  member_id uuid NOT NULL,
  style jsonb NOT NULL CHECK (jsonb_typeof(style)='object' AND octet_length(style::text)<=4096),
  version integer NOT NULL DEFAULT 1 CHECK (version>0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (organization_id,member_id),
  FOREIGN KEY (organization_id,member_id) REFERENCES members(organization_id,id)
);
ALTER TABLE administration_map_style_personal ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_map_style ON administration_map_style_personal TO orgmap_app
  USING (
    organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND member_id=nullif(current_setting('orgmap.map_style_member_id',true),'')::uuid
    AND EXISTS (SELECT 1 FROM members m WHERE m.organization_id=administration_map_style_personal.organization_id
      AND m.id=administration_map_style_personal.member_id AND m.status='ACTIVE' AND m.member_type='MEMBER')
  );
GRANT SELECT,INSERT,UPDATE(style,version,updated_at),DELETE ON administration_map_style_personal TO orgmap_app;

-- Organization deletion. The administration teardown walks its tables by
-- cursor position, so the new table goes last and in-flight cursors keep
-- pointing at the same tables. The emptiness checks are unordered sets.
DO $migration$
DECLARE
  signature text;
  definition text;
  teardown_marker constant text := quote_literal('administration_branding_gc')||','||quote_literal('administration_branding_assets')||']';
  set_marker constant text := quote_literal('administration_assistant_personal')||',';
BEGIN
  SELECT pg_get_functiondef('public.orgmap_administration_platform_teardown_batch(text,uuid,uuid,bigint,uuid,text,text,integer)'::regprocedure) INTO definition;
  IF (length(definition)-length(replace(definition,teardown_marker,'')))/length(teardown_marker) <> 1 THEN
    RAISE EXCEPTION 'MAP_STYLE_TEARDOWN_SHAPE_UNEXPECTED' USING ERRCODE='55000';
  END IF;
  EXECUTE replace(definition,teardown_marker,quote_literal('administration_branding_gc')||','||quote_literal('administration_branding_assets')||','||quote_literal('administration_map_style_personal')||']');
  FOREACH signature IN ARRAY ARRAY[
    'public.foundation_teardown_batch(uuid,uuid,bigint,uuid,text,text,integer)',
    'public.orgmap_deletion_assert_tenant_owned_empty(uuid,uuid,bigint,uuid)',
    'public.orgmap_deletion_assert_owner_empty(uuid,uuid,bigint,uuid,text)'
  ] LOOP
    SELECT pg_get_functiondef(signature::regprocedure) INTO definition;
    IF (length(definition)-length(replace(definition,set_marker,'')))/length(set_marker) <> 1 THEN
      RAISE EXCEPTION 'MAP_STYLE_LIFECYCLE_EXTENSION_CONFLICT: %',signature USING ERRCODE='55000';
    END IF;
    EXECUTE replace(definition,set_marker,set_marker||quote_literal('administration_map_style_personal')||',');
  END LOOP;
END $migration$;
