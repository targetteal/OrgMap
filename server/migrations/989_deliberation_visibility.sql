-- NULL preserves existing organization-wide publication. An empty array marks
-- a restricted draft. Opening captures exactly the ids used for voting.
ALTER TABLE deliberations ADD COLUMN audience_ids uuid[],
  ADD CONSTRAINT deliberation_private_destination CHECK (
    audience_ids IS NULL OR (target_entity_id IS NOT NULL AND publication_room_id IS NULL)
  );
GRANT UPDATE(audience_ids) ON deliberations TO orgmap_app;

-- The existing policies still enforce organization, plugin, active membership
-- and draft ownership. These restrictive policies can only narrow visibility.
CREATE POLICY selected_audience ON deliberations AS RESTRICTIVE FOR SELECT TO orgmap_app
USING (
  audience_ids IS NULL OR
  nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid = ANY(audience_ids) OR
  created_by = nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid OR
  EXISTS (SELECT 1 FROM members m WHERE m.organization_id=deliberations.organization_id
          AND m.id=nullif(current_setting('orgmap.deliberation_member_id', true), '')::uuid
          AND m.org_role='OWNER')
);

CREATE POLICY selected_audience ON deliberation_rounds AS RESTRICTIVE FOR SELECT TO orgmap_app
USING (EXISTS (SELECT 1 FROM deliberations d
               WHERE d.organization_id=deliberation_rounds.organization_id AND d.id=deliberation_rounds.deliberation_id));

-- The voter policy already requires access to the round.
CREATE POLICY selected_audience ON deliberation_ballots AS RESTRICTIVE FOR SELECT TO orgmap_app
USING (EXISTS (SELECT 1 FROM deliberation_rounds r
               WHERE r.organization_id=deliberation_ballots.organization_id AND r.id=deliberation_ballots.round_id));

CREATE POLICY selected_audience ON deliberation_outcomes AS RESTRICTIVE FOR SELECT TO orgmap_app
USING (EXISTS (SELECT 1 FROM deliberation_rounds r
               WHERE r.organization_id=deliberation_outcomes.organization_id AND r.id=deliberation_outcomes.round_id));
