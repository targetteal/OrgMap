-- Existing publications remain single-page until their next explicit review.
ALTER TABLE collaboration_base_sites
  ADD COLUMN tree_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN inherited_from uuid,
  ADD COLUMN navigation_parent uuid,
  ADD CONSTRAINT valid_site_source CHECK (inherited_from IS NULL OR (NOT tree_enabled AND inherited_from<>room_id));
GRANT INSERT(tree_enabled,inherited_from,navigation_parent), UPDATE(tree_enabled,inherited_from,navigation_parent)
  ON collaboration_base_sites TO orgmap_app;

-- Even maintenance writes outside the collaboration API fail closed.
CREATE FUNCTION public.collaboration_site_detach() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF OLD.inherited_from IS NULL THEN
    UPDATE public.collaboration_base_sites SET token=NULL,version=version+1
      WHERE organization_id=OLD.organization_id AND inherited_from=OLD.room_id AND token IS NOT NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.collaboration_site_detach() FROM PUBLIC;
CREATE TRIGGER detach_site_tree AFTER UPDATE OF token ON collaboration_base_sites
FOR EACH ROW WHEN (OLD.token IS NOT NULL AND NEW.token IS NULL)
EXECUTE FUNCTION public.collaboration_site_detach();

-- Transaction-local dirty list. The tenant command projects only permitted
-- fields in TypeScript before commit. No anonymous query can select Yjs data.
CREATE FUNCTION public.collaboration_site_dirty() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE change_kind text := 'content';
BEGIN
  IF TG_OP='INSERT' OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
    OR NEW.personal_owner_id IS DISTINCT FROM OLD.personal_owner_id THEN
    change_kind:='attach';
  ELSIF NEW.archived IS DISTINCT FROM OLD.archived OR NEW.site_blocked IS DISTINCT FROM OLD.site_blocked
    OR NEW.descendants_blocked IS DISTINCT FROM OLD.descendants_blocked THEN
    change_kind:='policy';
  ELSIF NOT EXISTS (SELECT FROM public.collaboration_base_sites WHERE organization_id=NEW.organization_id
    AND room_id=NEW.id AND token IS NOT NULL AND inherited_from IS NOT NULL) THEN RETURN NEW;
  END IF;
  IF TG_OP='UPDATE' AND (NEW.parent_id IS DISTINCT FROM OLD.parent_id OR NEW.archived OR NEW.personal_owner_id IS NOT NULL) THEN
    WITH RECURSIVE branch(id) AS (
      SELECT NEW.id UNION SELECT r.id FROM public.collaboration_rooms r JOIN branch b ON r.parent_id=b.id
        WHERE r.organization_id=NEW.organization_id
    )
    UPDATE public.collaboration_base_sites SET token=NULL,version=version+1
      WHERE organization_id=NEW.organization_id AND inherited_from IS NOT NULL AND token IS NOT NULL
        AND room_id IN (SELECT id FROM branch) AND inherited_from NOT IN (SELECT id FROM branch);
    UPDATE public.collaboration_base_sites SET navigation_parent=NULL
      WHERE organization_id=NEW.organization_id AND room_id=NEW.id;
  END IF;
  PERFORM set_config('orgmap.site_changes',concat_ws(',',nullif(current_setting('orgmap.site_changes',true),''),change_kind||':'||NEW.id),true);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.collaboration_site_dirty() FROM PUBLIC;
CREATE TRIGGER site_dirty AFTER INSERT OR UPDATE OF snapshot,title,archived,parent_id,personal_owner_id,site_blocked,descendants_blocked
ON collaboration_rooms FOR EACH ROW WHEN (NEW.kind='page') EXECUTE FUNCTION public.collaboration_site_dirty();

-- Navigation contains only current public titles and opaque links.
CREATE FUNCTION public.collaboration_read_site_tree(requested text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb; current_site record;
BEGIN
  result:=public.collaboration_read_base_site(requested);
  IF result IS NULL THEN RETURN NULL; END IF;
  SELECT organization_id,room_id,navigation_parent INTO current_site FROM public.collaboration_base_sites WHERE token=requested;
  RETURN result || jsonb_build_object('navigation',(
    SELECT coalesce(jsonb_agg(jsonb_build_object('title',s.snapshot->>'title','token',s.token,
      'parent',s.room_id=current_site.navigation_parent) ORDER BY s.snapshot->>'title',s.room_id),'[]'::jsonb)
    FROM public.collaboration_base_sites s
    WHERE s.organization_id=current_site.organization_id AND s.token IS NOT NULL
      AND (s.navigation_parent=current_site.room_id OR s.room_id=current_site.navigation_parent)
  ));
END $$;
REVOKE ALL ON FUNCTION public.collaboration_read_site_tree(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.collaboration_read_site_tree(text) TO orgmap_app;
