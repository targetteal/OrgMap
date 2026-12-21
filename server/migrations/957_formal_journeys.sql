ALTER TABLE organogram_levels DROP CONSTRAINT organogram_levels_organization_id_depth_key;
ALTER TABLE organogram_levels ADD CONSTRAINT organogram_level_order
  UNIQUE (organization_id, depth) DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE position_profiles ADD COLUMN successor_id uuid;
ALTER TABLE position_profiles ADD CONSTRAINT position_profile_successor
  FOREIGN KEY (organization_id,successor_id) REFERENCES position_profiles(organization_id,id);
ALTER TABLE position_profiles ADD CONSTRAINT position_profile_successor_distinct
  CHECK (successor_id IS DISTINCT FROM id);

CREATE INDEX organogram_occupancy_timeline
  ON organogram_occupancies(organization_id,position_id,starts_at);

ALTER TABLE administration_grants DROP CONSTRAINT administration_grants_action_check;
ALTER TABLE administration_grants ADD CONSTRAINT administration_grants_action_check
  CHECK(action IN ('settings.manage','policy.manage','field.manage','template.manage','group.manage','profile.manage','page.manage',
    'organogram.manage','organogram.import','positions.manage','positions.salary','positions.practice'));
