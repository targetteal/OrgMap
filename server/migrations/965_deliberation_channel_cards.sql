ALTER TABLE deliberations
  ADD COLUMN publication_room_id uuid;

ALTER TABLE deliberation_rounds
  ADD COLUMN channel_card_target_id text CHECK (channel_card_target_id ~ '^[1-9][0-9]{15,19}$'),
  ADD COLUMN channel_card_status text CHECK (channel_card_status IN ('PENDING', 'SENT', 'UNCONFIRMED')),
  ADD COLUMN channel_card_message_id text CHECK (channel_card_message_id ~ '^[1-9][0-9]{15,19}$'),
  ADD COLUMN channel_card_attempts integer NOT NULL DEFAULT 0 CHECK (channel_card_attempts BETWEEN 0 AND 3),
  ADD COLUMN channel_card_started_at timestamptz,
  ADD COLUMN channel_card_due_at timestamptz,
  ADD CONSTRAINT deliberation_channel_card_delivery CHECK (
    (channel_card_status IS NULL) = (channel_card_target_id IS NULL)
    AND ((channel_card_status IS NOT DISTINCT FROM 'SENT') = (channel_card_message_id IS NOT NULL))
    AND ((channel_card_status IS NOT DISTINCT FROM 'PENDING') = (channel_card_due_at IS NOT NULL))
  );

CREATE INDEX deliberation_channel_cards_due
  ON deliberation_rounds(organization_id, created_by, channel_card_due_at, id)
  WHERE channel_card_status = 'PENDING';
