ALTER TABLE collaboration_rooms
  ADD COLUMN site_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN descendants_blocked boolean NOT NULL DEFAULT false,
  ADD COLUMN site_policy_version integer NOT NULL DEFAULT 0;
GRANT UPDATE(site_blocked,descendants_blocked) ON collaboration_rooms TO orgmap_app;

-- Walk through archived ancestors too. Return only the effective flag.
CREATE FUNCTION public.collaboration_site_inherited(org uuid, page uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
  WITH RECURSIVE tree(id,parent_id,blocked) AS (
    SELECT id,parent_id,descendants_blocked FROM public.collaboration_rooms
      WHERE organization_id=org AND id=page
    UNION
    SELECT r.id,r.parent_id,r.descendants_blocked FROM public.collaboration_rooms r
      JOIN tree t ON t.parent_id=r.id WHERE r.organization_id=org
  )
  SELECT org=nullif(current_setting('orgmap.organization_id',true),'')::uuid
    AND EXISTS(SELECT FROM tree WHERE id<>page AND blocked)
$$;
REVOKE ALL ON FUNCTION public.collaboration_site_inherited(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collaboration_site_inherited(uuid,uuid) TO orgmap_app;

CREATE FUNCTION public.collaboration_guard_site_policy() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='INSERT' THEN
    IF NEW.site_blocked OR NEW.descendants_blocked OR NEW.site_policy_version<>0 THEN
      RAISE EXCEPTION 'INVALID_INITIAL_SITE_POLICY' USING ERRCODE='42501';
    END IF;
  ELSE
    IF NEW.kind<>'page' OR NEW.archived OR NEW.personal_owner_id IS NOT NULL OR NOT EXISTS (
      SELECT FROM public.members WHERE organization_id=NEW.organization_id
        AND id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
        AND status='ACTIVE' AND member_type='MEMBER' AND org_role='OWNER'
    ) THEN RAISE EXCEPTION 'SITE_POLICY_DENIED' USING ERRCODE='42501'; END IF;
    NEW.site_policy_version := OLD.site_policy_version+1;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_site_policy BEFORE INSERT OR UPDATE OF site_blocked,descendants_blocked ON collaboration_rooms
FOR EACH ROW EXECUTE FUNCTION public.collaboration_guard_site_policy();

-- Retire affected URLs in the same transaction, including moves into a restricted subtree.
CREATE FUNCTION public.collaboration_retire_blocked_sites() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE inherited boolean := public.collaboration_site_inherited(NEW.organization_id,NEW.id);
BEGIN
  WITH RECURSIVE affected(id) AS (
    SELECT NEW.id
    UNION
    SELECT r.id FROM public.collaboration_rooms r JOIN affected a ON a.id=r.parent_id
      WHERE r.organization_id=NEW.organization_id AND (NEW.descendants_blocked OR inherited)
  )
  UPDATE public.collaboration_base_sites SET token=NULL,version=version+1
    WHERE organization_id=NEW.organization_id AND token IS NOT NULL
      AND (room_id<>NEW.id OR NEW.site_blocked OR inherited) AND room_id IN (SELECT id FROM affected);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.collaboration_retire_blocked_sites() FROM PUBLIC;
CREATE TRIGGER retire_blocked_sites AFTER UPDATE OF site_blocked,descendants_blocked,parent_id ON collaboration_rooms
FOR EACH ROW EXECUTE FUNCTION public.collaboration_retire_blocked_sites();

ALTER POLICY manage_base_sites ON collaboration_base_sites USING (
  organization_id=nullif(current_setting('orgmap.organization_id',true),'')::uuid
  AND EXISTS (
    SELECT FROM members m WHERE m.organization_id=collaboration_base_sites.organization_id
      AND m.id=nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid
      AND m.status='ACTIVE' AND m.member_type='MEMBER'
  )
  AND EXISTS (
    SELECT FROM collaboration_rooms r JOIN collaboration_settings s ON s.organization_id=r.organization_id
    WHERE r.organization_id=collaboration_base_sites.organization_id AND r.id=collaboration_base_sites.room_id
      AND r.kind='page' AND r.personal_owner_id IS NULL AND NOT r.archived AND 'pages'=ANY(s.enabled)
      AND NOT r.site_blocked AND NOT public.collaboration_site_inherited(r.organization_id,r.id)
  )
);
