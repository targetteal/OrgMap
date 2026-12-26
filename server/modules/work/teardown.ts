import type { OrganizationTeardownParticipant } from "../../src/organization-lifecycle-contract.js";

/** Database grants and 510 verify authority; creation of this object does not. */
export function createWorkTeardownParticipant(): OrganizationTeardownParticipant {
  const ownedSets = ["work_assignments","work_dependencies","work_checklist","work_comments","work_links","work_role_assignments","work_task_observations","work_subtask_groups","work_tasks","work_access","work_layouts","work_created_projects","work_circle_provisioning","work_project_import_items","work_sections","work_projects","work_settings","work_templates","work_export_selections","collaboration_messages","collaboration_rooms","collaboration_settings","collaboration_reactions","collaboration_agent_jobs","collaboration_message_reads","collaboration_table_preferences","collaboration_saved_messages","collaboration_bot_installations","collaboration_channel_bots","collaboration_workshop_choices","collaboration_workshop_rounds","collaboration_record_properties","collaboration_base_sites","collaboration_record_pages","collaboration_fluxer_checkpoints","collaboration_library_layouts","collaboration_fluxer_channel_links","collaboration_fluxer_channel_intents","collaboration_automation_rules","collaboration_automation_runs","collaboration_fluxer_guilds","collaboration_fluxer_identities","collaboration_fluxer_channels","collaboration_fluxer_sync_jobs","collaboration_fluxer_categories","collaboration_fluxer_webhooks","position_profile_proposals","position_practice_answers","position_practice_cycles","position_profile_revisions","position_profile_fields","position_profiles","organogram_imports","structure_decisions","structure_capacity","organogram_captures","organogram_journal","organogram_occupancies","organogram_positions","organogram_units","organogram_levels","goal_pattern_instances","goal_patterns","deliberation_outcomes","deliberation_ballots","deliberation_round_voters","deliberation_rounds","deliberations","deliberation_settings"] as const;
  return {
    contextId: "work", version: 1,
    describe: () => ({ ownedSets, after: [] }),
    async runBatch(ctx, input) {
      const { rows } = await ctx.c.query(
        "SELECT public.work_teardown_batch($1,$2,$3,$4,$5,$6,$7) AS result",
        [ctx.organizationId,ctx.jobId,ctx.lifecycleFence,ctx.leaseToken,input.phase,input.cursor,input.limit],
      );
      const result = rows[0]?.result;
      if (!result || typeof result.done !== "boolean" || !Array.isArray(result.blobReferences))
        throw Error("INVALID_TEARDOWN_BATCH_RESULT");
      return result;
    },
  };
}
