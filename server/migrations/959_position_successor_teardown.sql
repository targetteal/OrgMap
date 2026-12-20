-- Bounded organization teardown may remove a successor before its predecessor.
ALTER TABLE position_profiles DROP CONSTRAINT position_profile_successor;
ALTER TABLE position_profiles ADD CONSTRAINT position_profile_successor
  FOREIGN KEY (organization_id, successor_id)
  REFERENCES position_profiles (organization_id, id)
  ON DELETE SET NULL (successor_id);
