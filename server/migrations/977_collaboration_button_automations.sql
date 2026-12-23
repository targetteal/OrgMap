ALTER TABLE collaboration_automation_rules
  DROP CONSTRAINT collaboration_automation_rules_event_check,
  ADD CONSTRAINT collaboration_automation_rules_event_check CHECK (
    event IN ('page.updated','record.created','record.updated','record.deleted','property.changed')
    OR (event='button.clicked' AND scope='database')
  );

ALTER TABLE collaboration_automation_runs
  DROP CONSTRAINT collaboration_automation_runs_event_check,
  ADD CONSTRAINT collaboration_automation_runs_event_check CHECK (
    event IN ('page.updated','record.created','record.updated','record.deleted','property.changed','button.clicked')
  );
