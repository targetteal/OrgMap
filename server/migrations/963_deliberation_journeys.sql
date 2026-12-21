ALTER TABLE deliberations
  ADD COLUMN target_entity_id uuid,
  ADD COLUMN include_children boolean NOT NULL DEFAULT false,
  ADD COLUMN source_room_id uuid,
  ADD COLUMN source_message_id text CHECK (source_message_id ~ '^[1-9][0-9]{15,19}$'),
  ADD COLUMN original_author_id uuid,
  ADD CHECK ((source_room_id IS NULL) = (source_message_id IS NULL)),
  ADD CHECK (target_entity_id IS NOT NULL OR NOT include_children);

ALTER TABLE deliberation_rounds
  ADD COLUMN format text NOT NULL DEFAULT 'custom',
  ADD COLUMN deadline_notified_at timestamptz,
  ADD COLUMN reminder_sent_at timestamptz,
  ADD COLUMN cancelled_at timestamptz,
  ADD CONSTRAINT deliberation_round_format_method CHECK (
    format = 'custom'
    OR (method = 'POSITION' AND format IN ('direction','advice','gradient','proposal','optIn'))
    OR (method = 'CHOOSE' AND format = 'choice')
    OR (method = 'SCORE' AND format = 'score')
    OR (method = 'ALLOCATE' AND format = 'allocation')
    OR (method = 'RANK' AND format = 'ranking')
  );

UPDATE deliberation_rounds SET format = CASE method
  WHEN 'CHOOSE' THEN 'choice' WHEN 'SCORE' THEN 'score'
  WHEN 'ALLOCATE' THEN 'allocation' WHEN 'RANK' THEN 'ranking'
  ELSE 'custom' END;

ALTER TABLE deliberation_round_voters ADD COLUMN voted boolean NOT NULL DEFAULT false;
UPDATE deliberation_round_voters v SET voted=true FROM deliberation_ballots b
 WHERE (v.organization_id,v.round_id,v.member_id)=(b.organization_id,b.round_id,b.member_id);

-- Participation is recorded separately from responses so progress and reminders
-- can work while RLS still restricts ballot contents to their authors.
CREATE FUNCTION deliberation_record_participation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.deliberation_round_voters SET voted=false
     WHERE (organization_id,round_id,member_id)=(OLD.organization_id,OLD.round_id,OLD.member_id);
  ELSE
    UPDATE public.deliberation_round_voters SET voted=true
     WHERE (organization_id,round_id,member_id)=(NEW.organization_id,NEW.round_id,NEW.member_id);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION deliberation_record_participation() FROM PUBLIC;
CREATE TRIGGER deliberation_ballot_participation AFTER INSERT OR DELETE ON deliberation_ballots
FOR EACH ROW EXECUTE FUNCTION deliberation_record_participation();

CREATE INDEX deliberation_round_deadlines ON deliberation_rounds(organization_id,closes_at)
 WHERE state='OPEN' AND closes_at IS NOT NULL;

GRANT UPDATE(created_by,original_author_id,target_entity_id,include_children) ON deliberations TO orgmap_app;
GRANT UPDATE(created_by,format,method,options,config,deadline_notified_at,reminder_sent_at,cancelled_at) ON deliberation_rounds TO orgmap_app;
