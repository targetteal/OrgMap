ALTER TABLE deliberation_rounds
  ADD COLUMN channel_card_result_due_at timestamptz,
  ADD COLUMN channel_card_result_updated_at timestamptz,
  ADD COLUMN channel_card_result_attempts integer NOT NULL DEFAULT 0
    CHECK (channel_card_result_attempts BETWEEN 0 AND 3),
  ADD CONSTRAINT deliberation_channel_card_result_delivery CHECK (
    (channel_card_result_due_at IS NULL OR channel_card_result_updated_at IS NULL)
    AND (channel_card_result_updated_at IS NULL OR channel_card_status IS NOT DISTINCT FROM 'SENT')
  );

GRANT UPDATE (channel_card_result_due_at, channel_card_result_updated_at, channel_card_result_attempts)
  ON deliberation_rounds TO orgmap_app;

CREATE INDEX deliberation_channel_card_results_due
  ON deliberation_rounds(organization_id, created_by, channel_card_result_due_at, id)
  WHERE channel_card_status = 'SENT' AND channel_card_result_due_at IS NOT NULL;
