ALTER TABLE organizations
  ADD COLUMN sole_owner_closure_after timestamptz,
  ADD COLUMN closure_requested_by uuid,
  ADD COLUMN closure_requested_at timestamptz,
  ADD COLUMN closure_request_id uuid,
  ADD CONSTRAINT organization_closure_request_complete CHECK (
    num_nonnulls(closure_requested_by, closure_requested_at, closure_request_id) IN (0, 3)
  );

-- All membership paths share this guard, including provisioning and SCIM.
-- Normal writers take the same organization lock before locking member rows.
CREATE FUNCTION orgmap_protect_active_ownership() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE
  org uuid;
  was_owner boolean := false;
  is_owner boolean := false;
  was_active boolean := false;
  is_active boolean := false;
  remaining integer;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    was_owner := OLD.org_role = 'OWNER';
    was_active := was_owner AND OLD.status = 'ACTIVE' AND OLD.member_type = 'MEMBER';
  END IF;
  IF TG_OP <> 'DELETE' THEN
    is_owner := NEW.org_role = 'OWNER';
    is_active := is_owner AND NEW.status = 'ACTIVE' AND NEW.member_type = 'MEMBER';
  END IF;
  IF was_owner = is_owner AND was_active = is_active THEN RETURN NULL; END IF;

  org := CASE WHEN TG_OP = 'DELETE' THEN OLD.organization_id ELSE NEW.organization_id END;
  PERFORM 1 FROM public.organizations WHERE id = org FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.organization_lifecycle WHERE organization_id = org AND state = 'ACTIVE') THEN
    RETURN NULL;
  END IF;
  SELECT count(*) INTO remaining FROM public.members
    WHERE organization_id = org AND org_role = 'OWNER' AND status = 'ACTIVE' AND member_type = 'MEMBER';
  IF was_active AND NOT is_active AND remaining = 0 THEN
    RAISE EXCEPTION 'LAST_OWNER_PROTECTED' USING ERRCODE = '23514', CONSTRAINT = 'orgmap_active_owner';
  END IF;

  UPDATE public.organizations SET
    closure_requested_by = NULL, closure_requested_at = NULL, closure_request_id = NULL,
    sole_owner_closure_after = CASE WHEN was_active AND NOT is_active AND remaining = 1
      THEN clock_timestamp() + interval '7 days' ELSE sole_owner_closure_after END
    WHERE id = org;
  RETURN NULL;
END $$;

CREATE TRIGGER protect_active_ownership
AFTER INSERT OR UPDATE OF org_role, status, member_type OR DELETE ON members
FOR EACH ROW EXECUTE FUNCTION orgmap_protect_active_ownership();
