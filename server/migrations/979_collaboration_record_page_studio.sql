ALTER TABLE collaboration_record_pages
  ADD COLUMN page_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN page_edits bigint NOT NULL DEFAULT 1,
  ADD COLUMN page_edited_at timestamptz,
  ADD COLUMN page_editor uuid,
  ADD COLUMN page_history jsonb NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(page_history)='array' AND jsonb_array_length(page_history)<=8);
GRANT UPDATE(page_locked) ON collaboration_record_pages TO orgmap_app;

CREATE FUNCTION public.track_collaboration_record_version() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='INSERT' OR NEW.snapshot IS DISTINCT FROM OLD.snapshot THEN
    NEW.page_edited_at := statement_timestamp();
    NEW.page_editor := nullif(current_setting('orgmap.collaboration_member_id',true),'')::uuid;
    IF TG_OP='UPDATE' THEN
      NEW.page_edits := OLD.page_edits + 1;
      NEW.page_history := jsonb_build_array(jsonb_build_object(
        'version', OLD.page_edits::text, 'at', OLD.page_edited_at, 'author', OLD.page_editor,
        'source', encode(OLD.snapshot,'base64')
      )) || (OLD.page_history - 7);
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER collaboration_record_version
  BEFORE INSERT OR UPDATE OF snapshot ON collaboration_record_pages
  FOR EACH ROW EXECUTE FUNCTION public.track_collaboration_record_version();
