export const siteTreeAttestation = "986_collaboration_site_tree_reviewed_baseline.sql";
const siteTreeMigration = "985_collaboration_site_tree.sql";
const siteTreeDigest = "8856e08820624f06bb011040207e386a3eb4fa59bceee9aebb80a02f654a0898";
export const structureDecisionsAttestation = "988_structure_decisions_reviewed_baseline.sql";
const structureDecisionsMigration = "987_structure_decisions.sql";
const structureDecisionsDigest = "457b88471f10b616f7e5f34374298ff86e3066c9b5d7c63c1511fdda7bb48e2a";
export const deliberationVisibilityAttestation = "990_deliberation_visibility_reviewed_baseline.sql";
const deliberationVisibilityMigration = "989_deliberation_visibility.sql";
const deliberationVisibilityDigest = "f88d066be38f9c43da5de65b72407da284714181ef511e5ef998757c73abec0e";
export const structureCapacityAttestation = "992_structure_capacity_reviewed_baseline.sql";
const structureCapacityMigration = "991_structure_capacity.sql";
const structureCapacityDigest = "94616700bce95108cc2de037c0871df4e17b8d838f1dac8148a62c5c3a4adcbd";
export const sitePolicyAttestation = "984_collaboration_site_policy_reviewed_baseline.sql";
const sitePolicyMigration = "983_collaboration_site_policy.sql";
const sitePolicyDigest = "bfcf2a889cbab4128592feb0d5d23a33609fe8030810c5e225c20797a11af389";
export const baseSitesAttestation = "982_collaboration_base_sites_reviewed_baseline.sql";
const baseSitesMigration = "981_collaboration_base_sites.sql";
const baseSitesDigest = "182ab3fd04bebd82c1009e663f214d21667f282f4a8d5d282c90b50263892289";
export const recordStudioAttestation = "980_collaboration_record_page_studio_reviewed_baseline.sql";
const recordStudioMigration = "979_collaboration_record_page_studio.sql";
const recordStudioDigest = "09d6bcb2fd4a24ed0f2c4026cfadae8c743e299d76b2db668e0270df8bac6552";
export const buttonAutomationsAttestation = "978_collaboration_button_automations_reviewed_baseline.sql";
const buttonAutomationsMigration = "977_collaboration_button_automations.sql";
const buttonAutomationsDigest = "bbfa9320665694bb45e64a6e32ee0807ae58ef101af1be73da9364e260c14ed3";
export const recordPropertiesAttestation = "976_collaboration_record_properties_reviewed_baseline.sql";
const recordPropertiesMigration = "975_collaboration_record_properties.sql";
const recordPropertiesDigest = "441cd0b6100db1a877ce9c3c7713c487c724b6106a30c455a4e0c68c7644fc60";
export const positionSuccessorAttestation = "960_position_successor_teardown_reviewed_baseline.sql";
const positionSuccessorMigration = "959_position_successor_teardown.sql";
const positionSuccessorDigest = "26c0498b28d786bce18a76ec83bbdd6314f7b8b0faa5017e54ddc2747ea292af";
export const formalJourneysAttestation = "958_formal_journeys_reviewed_baseline.sql";
const formalJourneysMigration = "957_formal_journeys.sql";
const formalJourneysDigest = "11c54ed6f3942497a8a4e3fdcbdb686893719cb380149cff4a170027847390fc";
export const formalOrganizationAttestation = "956_formal_organization_reviewed_baseline.sql";
const formalOrganizationMigration = "955_formal_organization.sql";
const formalOrganizationDigest = "6eebace96000f232c89237cd4d5a8a2f3939c9b2e67edd41d95e6eefaaa4501d";
export const goalContractingAttestation = "972_goal_contracting_reviewed_baseline.sql";
const goalContractingMigration = "971_goal_contracting.sql";
const goalContractingDigest = "fd6085a750e74902fc9c88d75b2c70efa113b42c0d55e0f533a81cd68fa54664";
export const mapStyleAttestation = "974_administration_map_style_reviewed_baseline.sql";
const mapStyleMigration = "973_administration_map_style.sql";
const mapStyleDigest = "6316acca937e5839b90bd4d5f50240143d93f2ad34032439c27251dd6cb2cee3";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import type { PoolClient } from "pg";
import { selectMigrationNames, type MigrationSelection } from "./migration-selection.js";

export const receiptAttestation = "930_organization_deletion_receipt_reviewed_baseline.sql";
export const integratedAttestation = "934_integrated_reviewed_schema_baseline.sql";
export const mareAttestation = "938_mare_reviewed_schema_baseline.sql";
export const workAttestation = "940_work_mare_reviewed_schema_baseline.sql";
export const tenantCommandAttestation = "942_tenant_command_reviewed_baseline.sql";
export const invitationLifecycleAttestation = "944_invitation_lifecycle_reviewed_baseline.sql";
export const notificationContextAttestation = "946_notification_context_reviewed_baseline.sql";
export const ownershipAttestation = "948_organization_ownership_reviewed_baseline.sql";
export const collaborationAttestation = "950_collaboration_reviewed_baseline.sql";
export const fluxerProvisioningAttestation = "952_collaboration_fluxer_provisioning_reviewed_baseline.sql";
export const fluxerMarco2Attestation = "954_collaboration_fluxer_marco_2_reviewed_baseline.sql";
export const deliberationAttestation = "962_deliberation_core_reviewed_baseline.sql";
const deliberationMigration = "961_deliberation_core.sql";
const deliberationDigest = "3eb4a89cc8f7035e7c464f9992b18ab8fa72709e3ce85c863a221e0730858314";
export const deliberationJourneysAttestation = "964_deliberation_journeys_reviewed_baseline.sql";
const deliberationJourneysMigration = "963_deliberation_journeys.sql";
const deliberationJourneysDigest = "3b75bee55b794a7a39c3464c79fe7832f8a39b98a7714faaa3d734304adbe239";
export const deliberationCardsAttestation = "966_deliberation_channel_cards_reviewed_baseline.sql";
const deliberationCardsMigration = "965_deliberation_channel_cards.sql";
const deliberationCardsDigest = "2f43625e36d39d20c0787c188b36efee74a85a318852c91758292e9c66ddefdc";
export const deliberationCardWriterAttestation = "968_deliberation_channel_card_writer_reviewed_baseline.sql";
const deliberationCardWriterMigration = "967_deliberation_channel_card_writer.sql";
const deliberationCardWriterDigest = "d21f7a708c50495f1d5e6d8807070e692f1240d6ab9b421906f79ccb9eb553ce";
export const deliberationCardResultsAttestation = "970_deliberation_channel_card_results_reviewed_baseline.sql";
const deliberationCardResultsMigration = "969_deliberation_channel_card_results.sql";
const deliberationCardResultsDigest = "e2262059b3c9a8d5cd14931ef294e66b44066c375520e25a59f2fb997ae44297";
const ownershipDigest = "9d14d6f8b4a7e3e053ffd0764033807b88736b128c0ca0b21625a45b07d46019";
const ownershipMigration = "947_organization_ownership.sql";
const collaborationDigest = "7cabe56f39ede922d1f35b05365205ea948dd7c98d24d69d9bb101ff491a68bb";
const collaborationMigration = "949_collaboration.sql";
const fluxerProvisioningDigest = "231c93031f7db0e4ac93abc1abc13edc5928a6b9c400ece6cbb2042835e43c8d";
const fluxerProvisioningMigration = "951_collaboration_fluxer_provisioning.sql";
const fluxerMarco2Digest = "77800263ba35719694a4bb9800849600a79c25496ad4686c6070800d3f20838d";
const fluxerMarco2Migration = "953_collaboration_fluxer_marco_2.sql";
const notificationContextDigest = "f0945012aefce28d53349c5167b0c3bb33da19efba9197f09a1b71fe28586b3b";
const invitationLifecycleDigest = "58bdec00a6f1d0c7d14dfeba763ce932e3da112af0e21788c32857661890b4ef";
const integratedDigest = "bda8c73b1ad3cd8b824c643ab5b8d5709719bc291a216c7ed92a77fcc3a3ec31";
const mareDigest = "280d4aae4b1e80e22369c610be819f31c42ef37daab025534b46c3563a2ead2a";
const workDigest = "bb282a2c4cf9593107b79eac81120d84c3bd9198aae49e2d0e2caa142f491d22";
const tenantCommandDigest = "124213c62b53f1680e064e3f5444b578a30a9378009ae50655300675e056a592";
const publicationMigration = "931_meeting_report_publication.sql";
const receiptMigration = "929_organization_deletion_operator_receipt.sql";
const transition = "CORE_928_PUBLICATION_931_TO_934";
const priorFingerprint = "bf26181b4fb02c3941673a3378cb2076665458f8f4f6388bce97eb19569fb4f2";
const priorSource = "1bec073c3e3ce3add94bfe4fe20a406be0c00d2bc46252be68a38f7b7f0c59f7";
const historicalSourceDigest = "fa7fecf8a79eaf40436e27bbfe2150b7b61b569654bee32ca214c62549216175";
const historicalReceiptChecksum = "ffb9e346339bbd7d31e6746a20cd36d751aff59985afca65d2304f14c8b2b2a9";
// Independently reproduced from the immutable historical manifest plus 931.
// This constant is never learned from the target database.
export const corePublicationFingerprint = "77ff37118d0f491e9a44b832ef9ba16d0a3b4feef229c4ebb718ca6aa77f1f97";
const migrationsDirectory = new URL("../migrations/", import.meta.url);
export type MigrationSource = { name: string; source: string; checksum: string };
export type MigrationPlan = {
  selected: MigrationSource[];
  sources: Map<string, MigrationSource>;
  historical: Map<string, string>;
  deferred: string[];
  review?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  mareReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  workReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  tenantCommandReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  invitationLifecycleReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  ownershipReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  notificationContextReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  collaborationReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  fluxerProvisioningReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  deliberationJourneysReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  deliberationCardsReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  deliberationCardWriterReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  goalContractingReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  mapStyleReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  baseSitesReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  sitePolicyReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  siteTreeReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  structureDecisionsReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  deliberationVisibilityReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  structureCapacityReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  recordStudioReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  buttonAutomationsReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  recordPropertiesReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  deliberationCardResultsReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  deliberationReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  fluxerMarco2Review?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  positionSuccessorReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  formalJourneysReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
  formalOrganizationReview?: { schemaFingerprint: string; sourceSnapshotSha256: string };
};
const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Selection remains literal. Only the execution order around the original
 * reviewed checkpoints is changed, using a closed, checksum-verified manifest. */
export async function loadMigrationPlan(selection: MigrationSelection, directory = migrationsDirectory): Promise<MigrationPlan> {
  const migrationsDirectory = directory;
  const names = (await readdir(migrationsDirectory)).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name));
  const sources = new Map<string, MigrationSource>();
  for (const name of names) {
    const source = await readFile(new URL(name, migrationsDirectory), "utf8");
    sources.set(name, { name, source, checksum: sha256(source) });
  }
  const manifest = JSON.parse(await readFile(new URL("reviewed/historical-930.json", migrationsDirectory), "utf8")) as {
    migrations: { name: string; checksum: string }[]; deferredAfter930: string[];
  };
  const historical = new Map(manifest.migrations.map(item => [item.name, item.checksum]));
  if (historical.size !== 154 || historical.size !== manifest.migrations.length)
    throw Error("INVALID_HISTORICAL_MIGRATION_MANIFEST");
  const snapshot = await readFile(new URL(`reviewed/orgmap-reviewed-source-${historicalSourceDigest}.sha256`, migrationsDirectory), "utf8");
  if (sha256(snapshot) !== historicalSourceDigest) throw Error("HISTORICAL_SOURCE_SNAPSHOT_MISMATCH");
  const original = new Map<string, string>();
  for (const line of snapshot.trimEnd().split("\n")) {
    const match = /^([a-f0-9]{64})  server\/migrations\/(\d{3}_[a-z0-9_]+\.sql)$/.exec(line);
    if (match) original.set(match[2], match[1]);
  }
  original.set(receiptAttestation, historicalReceiptChecksum);
  if (original.size !== historical.size || [...original].some(([name, checksum]) => historical.get(name) !== checksum))
    throw Error("HISTORICAL_MIGRATION_MANIFEST_MISMATCH");
  for (const [name, checksum] of historical) {
    if (sources.get(name)?.checksum !== checksum) throw Error(`HISTORICAL_MIGRATION_SOURCE_MISMATCH: ${name}`);
  }
  const deferred = manifest.deferredAfter930;
  if (JSON.stringify(deferred) !== JSON.stringify([
    "033_structure_definition_items.sql", "034_governance_model.sql",
    "050_o2_meeting_panel.sql", "051_o2_meeting_configuration.sql",
  ])) throw Error("INVALID_DEFERRED_MIGRATION_MANIFEST");
  const selected = selectMigrationNames(names, selection);
  if (selected.some(name => /^93[5-7]_/.test(name)) && !selected.includes(mareAttestation))
    throw Error("MIGRATION_MARE_REQUIRES_938");
  if (selected.some(name => /^939_/.test(name)) && !selected.includes(workAttestation))
    throw Error("MIGRATION_WORK_REQUIRES_940");
  if (selected.some(name => /^941_/.test(name)) && !selected.includes(tenantCommandAttestation))
    throw Error("MIGRATION_TENANT_COMMAND_REQUIRES_942");
  if (selected.includes(integratedAttestation) && selected.some(name => /^943_/.test(name)) && !selected.includes(invitationLifecycleAttestation))
    throw Error("MIGRATION_INVITATION_LIFECYCLE_REQUIRES_944");
  if (selected.includes(integratedAttestation) && selected.some(name => /^945_/.test(name)) && !selected.includes(notificationContextAttestation))
    throw Error("MIGRATION_NOTIFICATION_CONTEXT_REQUIRES_946");
  if (selected.includes(integratedAttestation) && selected.includes(ownershipMigration) && !selected.includes(ownershipAttestation))
    throw Error("MIGRATION_OWNERSHIP_REQUIRES_948");
  if (selected.includes(integratedAttestation) && selected.includes(collaborationMigration) && !selected.includes(collaborationAttestation))
    throw Error("MIGRATION_COLLABORATION_REQUIRES_950");
  if (selected.includes(integratedAttestation) && selected.includes(fluxerProvisioningMigration) && !selected.includes(fluxerProvisioningAttestation))
    throw Error("MIGRATION_FLUXER_PROVISIONING_REQUIRES_952");
  if (selected.includes(integratedAttestation) && selected.includes(fluxerMarco2Migration) && !selected.includes(fluxerMarco2Attestation))
    throw Error("MIGRATION_FLUXER_MARCO_2_REQUIRES_954");
  if (selected.includes(integratedAttestation) && selected.includes(positionSuccessorMigration) && !selected.includes(positionSuccessorAttestation))
    throw Error("MIGRATION_POSITION_SUCCESSOR_REQUIRES_960");
  if (selected.includes(integratedAttestation) && selected.includes(formalJourneysMigration) && !selected.includes(formalJourneysAttestation))
    throw Error("MIGRATION_FORMAL_JOURNEYS_ATTESTATION_REQUIRED");
  if (selected.includes(integratedAttestation) && selected.includes(formalOrganizationMigration) && !selected.includes(formalOrganizationAttestation))
    throw Error("MIGRATION_FORMAL_ORGANIZATION_REQUIRES_956");
  if (selected.includes(deliberationMigration) && !selected.includes(deliberationAttestation))
    throw Error("MIGRATION_DELIBERATION_REQUIRES_962");
  if (selected.includes(deliberationJourneysMigration) && !selected.includes(deliberationJourneysAttestation))
    throw Error("MIGRATION_DELIBERATION_JOURNEYS_REQUIRES_964");
  if (selected.includes(deliberationCardsMigration) && !selected.includes(deliberationCardsAttestation))
    throw Error("MIGRATION_DELIBERATION_CARDS_REQUIRES_966");
  if (selected.includes(deliberationCardWriterMigration) && !selected.includes(deliberationCardWriterAttestation))
    throw Error("MIGRATION_DELIBERATION_CARD_WRITER_REQUIRES_968");
  if (selected.includes(goalContractingMigration) && !selected.includes(goalContractingAttestation))
    throw Error("MIGRATION_GOAL_CONTRACTING_REQUIRES_972");
  if (selected.includes(mapStyleMigration) && !selected.includes(mapStyleAttestation))
    throw Error("MIGRATION_MAP_STYLE_REQUIRES_974");
  if (selected.includes(deliberationCardResultsMigration) && !selected.includes(deliberationCardResultsAttestation))
    throw Error("MIGRATION_DELIBERATION_CARD_RESULTS_REQUIRES_970");
  if (selected.includes(recordPropertiesMigration) && !selected.includes(recordPropertiesAttestation))
    throw Error("MIGRATION_RECORD_PROPERTIES_REQUIRES_976");
  if (selected.includes(buttonAutomationsMigration) && !selected.includes(buttonAutomationsAttestation))
    throw Error("MIGRATION_BUTTON_AUTOMATIONS_REQUIRES_978");
  if (selected.includes(recordStudioMigration) && !selected.includes(recordStudioAttestation))
    throw Error("MIGRATION_RECORD_STUDIO_REQUIRES_980");
  if (selected.includes(baseSitesMigration) && !selected.includes(baseSitesAttestation))
    throw Error("MIGRATION_BASE_SITES_REQUIRES_982");
  if (selected.includes(sitePolicyMigration) && !selected.includes(sitePolicyAttestation))
    throw Error("MIGRATION_SITE_POLICY_REQUIRES_984");
  if (selected.includes(siteTreeMigration) && !selected.includes(siteTreeAttestation))
    throw Error("MIGRATION_SITE_TREE_REQUIRES_986");
  if (selected.includes(structureDecisionsMigration) && !selected.includes(structureDecisionsAttestation))
    throw Error("MIGRATION_STRUCTURE_DECISIONS_REQUIRES_988");
  if (selected.includes(deliberationVisibilityMigration) && !selected.includes(deliberationVisibilityAttestation))
    throw Error("MIGRATION_DELIBERATION_VISIBILITY_REQUIRES_990");
  if (selected.includes(structureCapacityMigration) && !selected.includes(structureCapacityAttestation))
    throw Error("MIGRATION_STRUCTURE_CAPACITY_REQUIRES_992");
  let ordered = selected;
  if (selected.includes(receiptAttestation)) {
    for (const name of selected) {
      if (Number(name.slice(0, 3)) <= 930 && !historical.has(name) && !deferred.includes(name))
        throw Error(`UNREVIEWED_PRE_BASELINE_MIGRATION: ${name}`);
    }
    ordered = [
      ...selected.filter(name => historical.has(name)),
      ...deferred.filter(name => selected.includes(name)),
      ...selected.filter(name => !historical.has(name) && !deferred.includes(name)),
    ];
  } else if (selected.some(name => /^92[89]_/.test(name)) && deferred.some(name => selected.includes(name))) {
    throw Error("HISTORICAL_CHECKPOINT_REQUIRES_COMPLETE_PLAN");
  }
  let review: MigrationPlan["review"];
  if (selected.includes(integratedAttestation)) {
    const source = await readFile(new URL("reviewed/integrated-934.json", migrationsDirectory), "utf8");
    if (sha256(source) !== integratedDigest) throw Error("INTEGRATED_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as { schemaFingerprint: string; migrations: { name: string; checksum: string }[] };
    for (const entry of reviewed.migrations) {
      if (sources.get(entry.name)?.checksum !== entry.checksum) throw Error(`REVIEWED_MIGRATION_SOURCE_MISMATCH: ${entry.name}`);
    }
    review = { schemaFingerprint: reviewed.schemaFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let mareReview: MigrationPlan["mareReview"];
  if (sources.has(mareAttestation)) {
    const source = await readFile(new URL("reviewed/mare-938.json", migrationsDirectory), "utf8");
    if (sha256(source) !== mareDigest) throw Error("MARE_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as { format: string; postgresMajor: number; through: number; predecessorSnapshotSha256: string; schemaFingerprint: string; migrations: {name:string; checksum:string}[] };
    if (reviewed.format !== "orgmap-mare-reviewed-schema-v1" || reviewed.postgresMajor !== 18 || reviewed.through !== 937 || reviewed.predecessorSnapshotSha256 !== integratedDigest || !/^[a-f0-9]{64}$/.test(reviewed.schemaFingerprint)) throw Error("INVALID_MARE_REVIEW");
    const integrated = JSON.parse(await readFile(new URL("reviewed/integrated-934.json", migrationsDirectory), "utf8")) as {migrations:{name:string;checksum:string}[]};
    const expectedNames = names.filter(name => Number(name.slice(0,3)) <= 937).sort();
    const all = [...integrated.migrations, ...reviewed.migrations];
    if (reviewed.migrations.length !== 4 || all.length !== 165 || new Set(all.map(e => e.name)).size !== all.length || JSON.stringify(all.map(e => e.name).sort()) !== JSON.stringify(expectedNames) || reviewed.migrations.some((e,i) => Number(e.name.slice(0,3)) !== 934+i || sources.get(e.name)?.checksum !== e.checksum)) throw Error("MARE_REVIEW_SOURCE_MISMATCH");
    mareReview = { schemaFingerprint: reviewed.schemaFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let workReview: MigrationPlan["workReview"];
  if (sources.has(workAttestation)) {
    const source = await readFile(new URL("reviewed/work-940.json", migrationsDirectory), "utf8");
    if (sha256(source) !== workDigest) throw Error("WORK_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as { format: string; postgresMajor: number; through: number; predecessorSnapshotSha256: string; schemaFingerprint: string; migrations: {name:string; checksum:string}[] };
    if (reviewed.format !== "orgmap-work-reviewed-schema-v1" || reviewed.postgresMajor !== 18 || reviewed.through !== 939 || reviewed.predecessorSnapshotSha256 !== mareDigest || !/^[a-f0-9]{64}$/.test(reviewed.schemaFingerprint)) throw Error("INVALID_WORK_REVIEW");
    const integrated = JSON.parse(await readFile(new URL("reviewed/integrated-934.json", migrationsDirectory), "utf8")) as {migrations:{name:string;checksum:string}[]};
    const mare = JSON.parse(await readFile(new URL("reviewed/mare-938.json", migrationsDirectory), "utf8")) as {migrations:{name:string;checksum:string}[]};
    const all = [...integrated.migrations, ...mare.migrations, ...reviewed.migrations];
    const expectedNames = names.filter(name => Number(name.slice(0,3)) <= 939).sort();
    if (!mareReview || reviewed.migrations.length !== 2 || all.length !== 167 || new Set(all.map(e => e.name)).size !== all.length || JSON.stringify(all.map(e => e.name).sort()) !== JSON.stringify(expectedNames) || reviewed.migrations.some((e,i) => Number(e.name.slice(0,3)) !== 938+i || sources.get(e.name)?.checksum !== e.checksum)) throw Error("WORK_REVIEW_SOURCE_MISMATCH");
    workReview = { schemaFingerprint: reviewed.schemaFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let tenantCommandReview: MigrationPlan["tenantCommandReview"];
  if (sources.has(tenantCommandAttestation)) {
    const source = await readFile(new URL("reviewed/tenant-command-942.json", migrationsDirectory), "utf8");
    if (sha256(source) !== tenantCommandDigest) throw Error("TENANT_COMMAND_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {
      scope: string; sourceSha256: string; previousReviewedFingerprint: string;
      previousReviewedSnapshotSha256: string; measuredFingerprint: string;
    };
    if (!workReview || reviewed.scope !== "941_tenant_command_root_definitions.sql" ||
      reviewed.sourceSha256 !== sources.get(reviewed.scope)?.checksum ||
      reviewed.previousReviewedFingerprint !== workReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== workReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint) ||
      !sources.has(tenantCommandAttestation)) throw Error("TENANT_COMMAND_REVIEW_SOURCE_MISMATCH");
    tenantCommandReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let invitationLifecycleReview: MigrationPlan["invitationLifecycleReview"];
  if (sources.has(invitationLifecycleAttestation)) {
    const source = await readFile(new URL("reviewed/invitation-lifecycle-944.json", migrationsDirectory), "utf8");
    if (sha256(source) !== invitationLifecycleDigest) throw Error("INVITATION_LIFECYCLE_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as { scope: string; sourceSha256: string; previousReviewedFingerprint: string; previousReviewedSnapshotSha256: string; measuredFingerprint: string };
    if (!tenantCommandReview || reviewed.scope !== "943_invitation_lifecycle.sql" || reviewed.sourceSha256 !== sources.get(reviewed.scope)?.checksum ||
      reviewed.previousReviewedFingerprint !== tenantCommandReview.schemaFingerprint || reviewed.previousReviewedSnapshotSha256 !== tenantCommandReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("INVITATION_LIFECYCLE_REVIEW_SOURCE_MISMATCH");
    invitationLifecycleReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let notificationContextReview: MigrationPlan["notificationContextReview"];
  if (sources.has(notificationContextAttestation)) {
    const source = await readFile(new URL("reviewed/notification-context-946.json", migrationsDirectory), "utf8");
    if (sha256(source) !== notificationContextDigest) throw Error("NOTIFICATION_CONTEXT_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!invitationLifecycleReview || reviewed.scope !== "945_notification_context.sql" || reviewed.sourceSha256 !== sources.get(reviewed.scope)?.checksum ||
      reviewed.previousReviewedFingerprint !== invitationLifecycleReview.schemaFingerprint || reviewed.previousReviewedSnapshotSha256 !== invitationLifecycleReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("NOTIFICATION_CONTEXT_REVIEW_SOURCE_MISMATCH");
    notificationContextReview={schemaFingerprint:reviewed.measuredFingerprint,sourceSnapshotSha256:sha256(source)};
  }
  let ownershipReview: MigrationPlan["ownershipReview"];
  if (sources.has(ownershipAttestation)) {
    const source = await readFile(new URL("reviewed/organization-ownership-948.json", migrationsDirectory), "utf8");
    if (sha256(source) !== ownershipDigest) throw Error("OWNERSHIP_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source);
    if (!notificationContextReview || reviewed.scope !== ownershipMigration ||
      reviewed.sourceSha256 !== sources.get(ownershipMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== notificationContextReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== notificationContextReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("OWNERSHIP_REVIEW_SOURCE_MISMATCH");
    ownershipReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let collaborationReview: MigrationPlan["collaborationReview"];
  if (sources.has(collaborationAttestation)) {
    const source = await readFile(new URL("reviewed/collaboration-950.json", migrationsDirectory), "utf8");
    if (sha256(source) !== collaborationDigest) throw Error("COLLABORATION_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!ownershipReview || reviewed.scope !== collaborationMigration ||
      reviewed.sourceSha256 !== sources.get(collaborationMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== ownershipReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== ownershipReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("COLLABORATION_REVIEW_SOURCE_MISMATCH");
    collaborationReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let fluxerProvisioningReview: MigrationPlan["fluxerProvisioningReview"];
  if (sources.has(fluxerProvisioningAttestation)) {
    const source = await readFile(new URL("reviewed/collaboration-fluxer-provisioning-952.json", migrationsDirectory), "utf8");
    if (sha256(source) !== fluxerProvisioningDigest) throw Error("FLUXER_PROVISIONING_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!collaborationReview || reviewed.scope !== fluxerProvisioningMigration ||
      reviewed.sourceSha256 !== sources.get(fluxerProvisioningMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== collaborationReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== collaborationReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("FLUXER_PROVISIONING_REVIEW_SOURCE_MISMATCH");
    fluxerProvisioningReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let fluxerMarco2Review: MigrationPlan["fluxerMarco2Review"];
  if (sources.has(fluxerMarco2Attestation)) {
    const source = await readFile(new URL("reviewed/collaboration-fluxer-marco-2-954.json", migrationsDirectory), "utf8");
    if (sha256(source) !== fluxerMarco2Digest) throw Error("FLUXER_MARCO_2_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!fluxerProvisioningReview || reviewed.scope !== fluxerMarco2Migration ||
      reviewed.sourceSha256 !== sources.get(fluxerMarco2Migration)?.checksum ||
      reviewed.previousReviewedFingerprint !== fluxerProvisioningReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== fluxerProvisioningReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("FLUXER_MARCO_2_REVIEW_SOURCE_MISMATCH");
    fluxerMarco2Review = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let formalOrganizationReview: MigrationPlan["formalOrganizationReview"];
  if (sources.has(formalOrganizationAttestation)) {
    const source = await readFile(new URL("reviewed/formal-organization-956.json", migrationsDirectory), "utf8");
    if (sha256(source) !== formalOrganizationDigest) throw Error("FORMAL_ORGANIZATION_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!fluxerMarco2Review || reviewed.scope !== formalOrganizationMigration ||
      reviewed.sourceSha256 !== sources.get(formalOrganizationMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== fluxerMarco2Review.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== fluxerMarco2Review.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("FORMAL_ORGANIZATION_REVIEW_SOURCE_MISMATCH");
    formalOrganizationReview={schemaFingerprint:reviewed.measuredFingerprint,sourceSnapshotSha256:sha256(source)};
  }
  let formalJourneysReview: MigrationPlan["formalJourneysReview"];
  if (sources.has(formalJourneysAttestation)) {
    const source = await readFile(new URL("reviewed/formal-journeys-958.json", migrationsDirectory), "utf8");
    if (sha256(source) !== formalJourneysDigest) throw Error("FORMAL_JOURNEYS_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!formalOrganizationReview || reviewed.scope !== formalJourneysMigration ||
      reviewed.sourceSha256 !== sources.get(formalJourneysMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== formalOrganizationReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== formalOrganizationReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("FORMAL_JOURNEYS_REVIEW_SOURCE_MISMATCH");
    formalJourneysReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let positionSuccessorReview: MigrationPlan["positionSuccessorReview"];
  if (sources.has(positionSuccessorAttestation)) {
    const source = await readFile(new URL("reviewed/position-successor-960.json", migrationsDirectory), "utf8");
    if (sha256(source) !== positionSuccessorDigest) throw Error("POSITION_SUCCESSOR_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!formalJourneysReview || reviewed.scope !== positionSuccessorMigration ||
      reviewed.sourceSha256 !== sources.get(positionSuccessorMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== formalJourneysReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== formalJourneysReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("POSITION_SUCCESSOR_REVIEW_SOURCE_MISMATCH");
    positionSuccessorReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let deliberationReview: MigrationPlan["deliberationReview"];
  if (sources.has(deliberationAttestation)) {
    const source = await readFile(new URL("reviewed/deliberation-core-962.json", migrationsDirectory), "utf8");
    if (sha256(source) !== deliberationDigest) throw Error("DELIBERATION_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!positionSuccessorReview || reviewed.scope !== deliberationMigration ||
      reviewed.sourceSha256 !== sources.get(deliberationMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== positionSuccessorReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== positionSuccessorReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("DELIBERATION_REVIEW_SOURCE_MISMATCH");
    deliberationReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let deliberationJourneysReview: MigrationPlan["deliberationJourneysReview"];
  if (sources.has(deliberationJourneysAttestation)) {
    const source = await readFile(new URL("reviewed/deliberation-journeys-964.json", migrationsDirectory), "utf8");
    if (sha256(source) !== deliberationJourneysDigest) throw Error("DELIBERATION_JOURNEYS_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!deliberationReview || reviewed.scope !== deliberationJourneysMigration ||
      reviewed.sourceSha256 !== sources.get(deliberationJourneysMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== deliberationReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== deliberationReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("DELIBERATION_JOURNEYS_REVIEW_SOURCE_MISMATCH");
    deliberationJourneysReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let deliberationCardsReview: MigrationPlan["deliberationCardsReview"];
  if (sources.has(deliberationCardsAttestation)) {
    const source = await readFile(new URL("reviewed/deliberation-channel-cards-966.json", migrationsDirectory), "utf8");
    if (sha256(source) !== deliberationCardsDigest) throw Error("DELIBERATION_CARDS_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!deliberationJourneysReview || reviewed.scope !== deliberationCardsMigration ||
      reviewed.sourceSha256 !== sources.get(deliberationCardsMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== deliberationJourneysReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== deliberationJourneysReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("DELIBERATION_CARDS_REVIEW_SOURCE_MISMATCH");
    deliberationCardsReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let deliberationCardWriterReview: MigrationPlan["deliberationCardWriterReview"];
  if (sources.has(deliberationCardWriterAttestation)) {
    const source = await readFile(new URL("reviewed/deliberation-channel-card-writer-968.json", migrationsDirectory), "utf8");
    if (sha256(source) !== deliberationCardWriterDigest) throw Error("DELIBERATION_CARD_WRITER_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!deliberationCardsReview || reviewed.scope !== deliberationCardWriterMigration ||
      reviewed.sourceSha256 !== sources.get(deliberationCardWriterMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== deliberationCardsReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== deliberationCardsReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("DELIBERATION_CARD_WRITER_REVIEW_SOURCE_MISMATCH");
    deliberationCardWriterReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let deliberationCardResultsReview: MigrationPlan["deliberationCardResultsReview"];
  if (sources.has(deliberationCardResultsAttestation)) {
    const source = await readFile(new URL("reviewed/deliberation-channel-card-results-970.json", migrationsDirectory), "utf8");
    if (sha256(source) !== deliberationCardResultsDigest) throw Error("DELIBERATION_CARD_RESULTS_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!deliberationCardWriterReview || reviewed.scope !== deliberationCardResultsMigration ||
      reviewed.sourceSha256 !== sources.get(deliberationCardResultsMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== deliberationCardWriterReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== deliberationCardWriterReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("DELIBERATION_CARD_RESULTS_REVIEW_SOURCE_MISMATCH");
    deliberationCardResultsReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let goalContractingReview: MigrationPlan["goalContractingReview"];
  if (sources.has(goalContractingAttestation)) {
    const source = await readFile(new URL("reviewed/goal-contracting-972.json", migrationsDirectory), "utf8");
    if (sha256(source) !== goalContractingDigest) throw Error("GOAL_CONTRACTING_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!deliberationCardResultsReview || reviewed.scope !== goalContractingMigration ||
      reviewed.sourceSha256 !== sources.get(goalContractingMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== deliberationCardResultsReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== deliberationCardResultsReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("GOAL_CONTRACTING_REVIEW_SOURCE_MISMATCH");
    goalContractingReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let mapStyleReview: MigrationPlan["mapStyleReview"];
  if (sources.has(mapStyleAttestation)) {
    const source = await readFile(new URL("reviewed/administration-map-style-974.json", migrationsDirectory), "utf8");
    if (sha256(source) !== mapStyleDigest) throw Error("MAP_STYLE_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!goalContractingReview || reviewed.scope !== mapStyleMigration ||
      reviewed.sourceSha256 !== sources.get(mapStyleMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== goalContractingReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== goalContractingReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("MAP_STYLE_REVIEW_SOURCE_MISMATCH");
    mapStyleReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let recordPropertiesReview: MigrationPlan["recordPropertiesReview"];
  if (sources.has(recordPropertiesAttestation)) {
    const source = await readFile(new URL("reviewed/collaboration-record-properties-976.json", migrationsDirectory), "utf8");
    if (sha256(source) !== recordPropertiesDigest) throw Error("RECORD_PROPERTIES_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!mapStyleReview || reviewed.scope !== recordPropertiesMigration ||
      reviewed.sourceSha256 !== sources.get(recordPropertiesMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== mapStyleReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== mapStyleReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("RECORD_PROPERTIES_REVIEW_SOURCE_MISMATCH");
    recordPropertiesReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let buttonAutomationsReview: MigrationPlan["buttonAutomationsReview"];
  if (sources.has(buttonAutomationsAttestation)) {
    const source = await readFile(new URL("reviewed/collaboration-button-automations-978.json", migrationsDirectory), "utf8");
    if (sha256(source) !== buttonAutomationsDigest) throw Error("BUTTON_AUTOMATIONS_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!recordPropertiesReview || reviewed.scope !== buttonAutomationsMigration ||
      reviewed.sourceSha256 !== sources.get(buttonAutomationsMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== recordPropertiesReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== recordPropertiesReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("BUTTON_AUTOMATIONS_REVIEW_SOURCE_MISMATCH");
    buttonAutomationsReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let recordStudioReview: MigrationPlan["recordStudioReview"];
  if (sources.has(recordStudioAttestation)) {
    const source = await readFile(new URL("reviewed/collaboration-record-page-studio-980.json", migrationsDirectory), "utf8");
    if (sha256(source) !== recordStudioDigest) throw Error("RECORD_STUDIO_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!buttonAutomationsReview || reviewed.scope !== recordStudioMigration ||
      reviewed.sourceSha256 !== sources.get(recordStudioMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== buttonAutomationsReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== buttonAutomationsReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("RECORD_STUDIO_REVIEW_SOURCE_MISMATCH");
    recordStudioReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let baseSitesReview: MigrationPlan["baseSitesReview"];
  if (sources.has(baseSitesAttestation)) {
    const source = await readFile(new URL("reviewed/collaboration-base-sites-982.json", migrationsDirectory), "utf8");
    if (sha256(source) !== baseSitesDigest) throw Error("BASE_SITES_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!recordStudioReview || reviewed.scope !== baseSitesMigration ||
      reviewed.sourceSha256 !== sources.get(baseSitesMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== recordStudioReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== recordStudioReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("BASE_SITES_REVIEW_SOURCE_MISMATCH");
    baseSitesReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let sitePolicyReview: MigrationPlan["sitePolicyReview"];
  if (sources.has(sitePolicyAttestation)) {
    const source = await readFile(new URL("reviewed/collaboration-site-policy-984.json", migrationsDirectory), "utf8");
    if (sha256(source) !== sitePolicyDigest) throw Error("SITE_POLICY_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!baseSitesReview || reviewed.scope !== sitePolicyMigration ||
      reviewed.sourceSha256 !== sources.get(sitePolicyMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== baseSitesReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== baseSitesReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("SITE_POLICY_REVIEW_SOURCE_MISMATCH");
    sitePolicyReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let siteTreeReview: MigrationPlan["siteTreeReview"];
  if (sources.has(siteTreeAttestation)) {
    const source = await readFile(new URL("reviewed/collaboration-site-tree-986.json", migrationsDirectory), "utf8");
    if (sha256(source) !== siteTreeDigest) throw Error("SITE_TREE_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!sitePolicyReview || reviewed.scope !== siteTreeMigration ||
      reviewed.sourceSha256 !== sources.get(siteTreeMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== sitePolicyReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== sitePolicyReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("SITE_TREE_REVIEW_SOURCE_MISMATCH");
    siteTreeReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let structureDecisionsReview: MigrationPlan["structureDecisionsReview"];
  if (sources.has(structureDecisionsAttestation)) {
    const source = await readFile(new URL("reviewed/structure-decisions-988.json", migrationsDirectory), "utf8");
    if (sha256(source) !== structureDecisionsDigest) throw Error("STRUCTURE_DECISIONS_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!siteTreeReview || reviewed.scope !== structureDecisionsMigration ||
      reviewed.sourceSha256 !== sources.get(structureDecisionsMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== siteTreeReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== siteTreeReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("STRUCTURE_DECISIONS_REVIEW_SOURCE_MISMATCH");
    structureDecisionsReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let deliberationVisibilityReview: MigrationPlan["deliberationVisibilityReview"];
  if (sources.has(deliberationVisibilityAttestation)) {
    const source = await readFile(new URL("reviewed/deliberation-visibility-990.json", migrationsDirectory), "utf8");
    if (sha256(source) !== deliberationVisibilityDigest) throw Error("DELIBERATION_VISIBILITY_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!structureDecisionsReview || reviewed.scope !== deliberationVisibilityMigration ||
      reviewed.sourceSha256 !== sources.get(deliberationVisibilityMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== structureDecisionsReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== structureDecisionsReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("DELIBERATION_VISIBILITY_REVIEW_SOURCE_MISMATCH");
    deliberationVisibilityReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  let structureCapacityReview: MigrationPlan["structureCapacityReview"];
  if (sources.has(structureCapacityAttestation)) {
    const source = await readFile(new URL("reviewed/structure-capacity-992.json", migrationsDirectory), "utf8");
    if (sha256(source) !== structureCapacityDigest) throw Error("STRUCTURE_CAPACITY_REVIEW_DIGEST_MISMATCH");
    const reviewed = JSON.parse(source) as {scope:string;sourceSha256:string;previousReviewedFingerprint:string;previousReviewedSnapshotSha256:string;measuredFingerprint:string};
    if (!deliberationVisibilityReview || reviewed.scope !== structureCapacityMigration ||
      reviewed.sourceSha256 !== sources.get(structureCapacityMigration)?.checksum ||
      reviewed.previousReviewedFingerprint !== deliberationVisibilityReview.schemaFingerprint ||
      reviewed.previousReviewedSnapshotSha256 !== deliberationVisibilityReview.sourceSnapshotSha256 ||
      !/^[a-f0-9]{64}$/.test(reviewed.measuredFingerprint)) throw Error("STRUCTURE_CAPACITY_REVIEW_SOURCE_MISMATCH");
    structureCapacityReview = { schemaFingerprint: reviewed.measuredFingerprint, sourceSnapshotSha256: sha256(source) };
  }
  return { structureCapacityReview, deliberationVisibilityReview, structureDecisionsReview, siteTreeReview, sitePolicyReview, baseSitesReview, recordStudioReview, buttonAutomationsReview, recordPropertiesReview, sources, historical, deferred, selected: ordered.map(name => sources.get(name)!), review, mareReview, workReview, tenantCommandReview, invitationLifecycleReview, notificationContextReview, ownershipReview, collaborationReview, fluxerProvisioningReview, fluxerMarco2Review, formalOrganizationReview, formalJourneysReview, positionSuccessorReview, deliberationReview, deliberationJourneysReview, deliberationCardsReview, deliberationCardWriterReview, deliberationCardResultsReview, goalContractingReview, mapStyleReview };
}

/** Replay may select an older prefix; authority follows the latest applied pin. */
function appliedReview(plan: MigrationPlan, applied: ReadonlyMap<string, string | null>) {
  return applied.has(structureCapacityAttestation) ? plan.structureCapacityReview : applied.has(deliberationVisibilityAttestation) ? plan.deliberationVisibilityReview : applied.has(structureDecisionsAttestation) ? plan.structureDecisionsReview : applied.has(siteTreeAttestation) ? plan.siteTreeReview : applied.has(sitePolicyAttestation) ? plan.sitePolicyReview : applied.has(baseSitesAttestation) ? plan.baseSitesReview : applied.has(recordStudioAttestation) ? plan.recordStudioReview : applied.has(buttonAutomationsAttestation) ? plan.buttonAutomationsReview : applied.has(recordPropertiesAttestation) ? plan.recordPropertiesReview : applied.has(mapStyleAttestation) ? plan.mapStyleReview : applied.has(goalContractingAttestation) ? plan.goalContractingReview : applied.has(deliberationCardResultsAttestation) ? plan.deliberationCardResultsReview : applied.has(deliberationCardWriterAttestation) ? plan.deliberationCardWriterReview : applied.has(deliberationCardsAttestation) ? plan.deliberationCardsReview : applied.has(deliberationJourneysAttestation) ? plan.deliberationJourneysReview : applied.has(deliberationAttestation) ? plan.deliberationReview : applied.has(positionSuccessorAttestation) ? plan.positionSuccessorReview : applied.has(formalJourneysAttestation) ? plan.formalJourneysReview : applied.has(formalOrganizationAttestation) ? plan.formalOrganizationReview : applied.has(fluxerMarco2Attestation) ? plan.fluxerMarco2Review : applied.has(fluxerProvisioningAttestation) ? plan.fluxerProvisioningReview : applied.has(collaborationAttestation) ? plan.collaborationReview : applied.has(ownershipAttestation) ? plan.ownershipReview : applied.has(notificationContextAttestation) ? plan.notificationContextReview : applied.has(invitationLifecycleAttestation) ? plan.invitationLifecycleReview : applied.has(tenantCommandAttestation) ? plan.tenantCommandReview : applied.has(workAttestation) ? plan.workReview : applied.has(mareAttestation) ? plan.mareReview : plan.review;
}

/** Only the recorded 930 attestation can be superseded. It remains absent from
 * schema_migrations: the journal never claims that its SQL was executed. */
export async function hasReviewedReceiptReconciliation(
  c: Pick<PoolClient, "query">, plan: MigrationPlan, applied: ReadonlyMap<string, string | null>,
  baselineAccess: "private" | "readiness" = "private",
): Promise<boolean> {
  if (applied.has(receiptAttestation)) return false;
  const superseding = plan.sources.get(integratedAttestation);
  if (!superseding || applied.get(integratedAttestation) !== superseding.checksum || !plan.review) return false;
  if (!(await c.query("SELECT to_regclass('public.schema_migration_reconciliations') AS relation")).rows[0]?.relation) return false;
  const row = (await c.query(
    "SELECT * FROM schema_migration_reconciliations WHERE migration_name=$1", [receiptAttestation],
  )).rows[0];
  const journalValid = !!row && row.migration_checksum === plan.sources.get(receiptAttestation)?.checksum &&
    row.superseding_migration === integratedAttestation && row.superseding_checksum === superseding.checksum &&
    row.transition === transition && row.from_schema_fingerprint === corePublicationFingerprint &&
    row.from_baseline_fingerprint === priorFingerprint && row.from_reviewed_snapshot_sha256 === priorSource;
  if (!journalValid) return false;
  // The application cannot read the private baseline. Its existing restricted
  // boolean function validates the live schema against that authoritative pin.
  // Migrator replay additionally checks the exact reviewed source/fingerprint.
  if (baselineAccess === "readiness")
    return (await c.query("SELECT orgmap_migration_schema_ready() AS ready")).rows[0]?.ready === true;
  const baseline = (await c.query("SELECT fingerprint,reviewed_snapshot_sha256 FROM organization_deletion_schema_baseline WHERE singleton")).rows[0];
  const review = appliedReview(plan, applied);
  return !!review && baseline?.fingerprint === review.schemaFingerprint && baseline.reviewed_snapshot_sha256 === review.sourceSnapshotSha256;
}

/** Called under the migrator's transaction and schema lock, before applying any
 * pending SQL. Unknown partial fixture states are held for explicit recovery. */
export async function classifyMigrationUpgrade(
  c: Pick<PoolClient, "query">, plan: MigrationPlan, applied: ReadonlyMap<string, string | null>,
): Promise<"NATIVE" | "RECONCILED" | "CORE_PUBLICATION" | "LEGACY_PRE_508"> {
  if ([...applied.keys()].some(name => !plan.sources.has(name))) throw Error("MIGRATION_LEDGER_NOT_RECOGNIZED");
  if (applied.has(integratedAttestation) && applied.has(positionSuccessorMigration) && !applied.has(positionSuccessorAttestation)) throw Error("MIGRATION_POSITION_SUCCESSOR_LEDGER_INCOMPLETE");
  if (applied.has(positionSuccessorAttestation) && (!plan.positionSuccessorReview || [formalJourneysAttestation, positionSuccessorMigration, positionSuccessorAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_POSITION_SUCCESSOR_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(formalJourneysMigration) && !applied.has(formalJourneysAttestation)) throw Error("MIGRATION_FORMAL_JOURNEYS_LEDGER_INCOMPLETE");
  if (applied.has(formalJourneysAttestation) && (!plan.formalJourneysReview || [formalOrganizationAttestation,formalJourneysMigration,formalJourneysAttestation].some(name=>applied.get(name)!==plan.sources.get(name)?.checksum))) throw Error("MIGRATION_FORMAL_JOURNEYS_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(formalOrganizationMigration) && !applied.has(formalOrganizationAttestation)) throw Error("MIGRATION_FORMAL_ORGANIZATION_LEDGER_INCOMPLETE");
  if (applied.has(formalOrganizationAttestation) && (!plan.formalOrganizationReview || [fluxerMarco2Attestation,formalOrganizationMigration,formalOrganizationAttestation].some(name=>applied.get(name)!==plan.sources.get(name)?.checksum))) throw Error("MIGRATION_FORMAL_ORGANIZATION_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(ownershipMigration) && !applied.has(ownershipAttestation)) throw Error("MIGRATION_OWNERSHIP_LEDGER_INCOMPLETE");
  if (applied.has(ownershipAttestation) && (!plan.ownershipReview || [notificationContextAttestation, ownershipMigration, ownershipAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_OWNERSHIP_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(collaborationMigration) && !applied.has(collaborationAttestation)) throw Error("MIGRATION_COLLABORATION_LEDGER_INCOMPLETE");
  if (applied.has(collaborationAttestation) && (!plan.collaborationReview || [ownershipAttestation, collaborationMigration, collaborationAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_COLLABORATION_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(fluxerProvisioningMigration) && !applied.has(fluxerProvisioningAttestation)) throw Error("MIGRATION_FLUXER_PROVISIONING_LEDGER_INCOMPLETE");
  if (applied.has(fluxerProvisioningAttestation) && (!plan.fluxerProvisioningReview || [collaborationAttestation, fluxerProvisioningMigration, fluxerProvisioningAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_FLUXER_PROVISIONING_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(fluxerMarco2Migration) && !applied.has(fluxerMarco2Attestation)) throw Error("MIGRATION_FLUXER_MARCO_2_LEDGER_INCOMPLETE");
  if (applied.has(fluxerMarco2Attestation) && (!plan.fluxerMarco2Review || [fluxerProvisioningAttestation, fluxerMarco2Migration, fluxerMarco2Attestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_FLUXER_MARCO_2_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(deliberationMigration) && !applied.has(deliberationAttestation)) throw Error("MIGRATION_DELIBERATION_LEDGER_INCOMPLETE");
  if (applied.has(deliberationAttestation) && (!plan.deliberationReview || [positionSuccessorAttestation, deliberationMigration, deliberationAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_DELIBERATION_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(deliberationJourneysMigration) && !applied.has(deliberationJourneysAttestation)) throw Error("MIGRATION_DELIBERATION_JOURNEYS_LEDGER_INCOMPLETE");
  if (applied.has(deliberationJourneysAttestation) && (!plan.deliberationJourneysReview || [deliberationAttestation, deliberationJourneysMigration, deliberationJourneysAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_DELIBERATION_JOURNEYS_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(deliberationCardsMigration) && !applied.has(deliberationCardsAttestation)) throw Error("MIGRATION_DELIBERATION_CARDS_LEDGER_INCOMPLETE");
  if (applied.has(deliberationCardsAttestation) && (!plan.deliberationCardsReview || [deliberationJourneysAttestation, deliberationCardsMigration, deliberationCardsAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_DELIBERATION_CARDS_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(deliberationCardWriterMigration) && !applied.has(deliberationCardWriterAttestation)) throw Error("MIGRATION_DELIBERATION_CARD_WRITER_LEDGER_INCOMPLETE");
  if (applied.has(deliberationCardWriterAttestation) && (!plan.deliberationCardWriterReview || [deliberationCardsAttestation, deliberationCardWriterMigration, deliberationCardWriterAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_DELIBERATION_CARD_WRITER_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(goalContractingMigration) && !applied.has(goalContractingAttestation)) throw Error("MIGRATION_GOAL_CONTRACTING_LEDGER_INCOMPLETE");
  if (applied.has(goalContractingAttestation) && (!plan.goalContractingReview || [deliberationCardResultsAttestation, goalContractingMigration, goalContractingAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_GOAL_CONTRACTING_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(mapStyleMigration) && !applied.has(mapStyleAttestation)) throw Error("MIGRATION_MAP_STYLE_LEDGER_INCOMPLETE");
  if (applied.has(mapStyleAttestation) && (!plan.mapStyleReview || [goalContractingAttestation, mapStyleMigration, mapStyleAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_MAP_STYLE_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(recordStudioMigration) && !applied.has(recordStudioAttestation)) throw Error("MIGRATION_RECORD_STUDIO_LEDGER_INCOMPLETE");
  if (applied.has(recordStudioAttestation) && (!plan.recordStudioReview || [buttonAutomationsAttestation, recordStudioMigration, recordStudioAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_RECORD_STUDIO_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(baseSitesMigration) && !applied.has(baseSitesAttestation)) throw Error("MIGRATION_BASE_SITES_LEDGER_INCOMPLETE");
  if (applied.has(baseSitesAttestation) && (!plan.baseSitesReview || [recordStudioAttestation, baseSitesMigration, baseSitesAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_BASE_SITES_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(sitePolicyMigration) && !applied.has(sitePolicyAttestation)) throw Error("MIGRATION_SITE_POLICY_LEDGER_INCOMPLETE");
  if (applied.has(sitePolicyAttestation) && (!plan.sitePolicyReview || [baseSitesAttestation, sitePolicyMigration, sitePolicyAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_SITE_POLICY_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(siteTreeMigration) && !applied.has(siteTreeAttestation)) throw Error("MIGRATION_SITE_TREE_LEDGER_INCOMPLETE");
  if (applied.has(siteTreeAttestation) && (!plan.siteTreeReview || [sitePolicyAttestation, siteTreeMigration, siteTreeAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_SITE_TREE_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(structureDecisionsMigration) && !applied.has(structureDecisionsAttestation)) throw Error("MIGRATION_STRUCTURE_DECISIONS_LEDGER_INCOMPLETE");
  if (applied.has(structureDecisionsAttestation) && (!plan.structureDecisionsReview || [siteTreeAttestation, structureDecisionsMigration, structureDecisionsAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_STRUCTURE_DECISIONS_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(deliberationVisibilityMigration) && !applied.has(deliberationVisibilityAttestation)) throw Error("MIGRATION_DELIBERATION_VISIBILITY_LEDGER_INCOMPLETE");
  if (applied.has(deliberationVisibilityAttestation) && (!plan.deliberationVisibilityReview || [structureDecisionsAttestation, deliberationVisibilityMigration, deliberationVisibilityAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_DELIBERATION_VISIBILITY_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(structureCapacityMigration) && !applied.has(structureCapacityAttestation)) throw Error("MIGRATION_STRUCTURE_CAPACITY_LEDGER_INCOMPLETE");
  if (applied.has(structureCapacityAttestation) && (!plan.structureCapacityReview || [deliberationVisibilityAttestation, structureCapacityMigration, structureCapacityAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_STRUCTURE_CAPACITY_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(buttonAutomationsMigration) && !applied.has(buttonAutomationsAttestation)) throw Error("MIGRATION_BUTTON_AUTOMATIONS_LEDGER_INCOMPLETE");
  if (applied.has(buttonAutomationsAttestation) && (!plan.buttonAutomationsReview || [recordPropertiesAttestation, buttonAutomationsMigration, buttonAutomationsAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_BUTTON_AUTOMATIONS_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(recordPropertiesMigration) && !applied.has(recordPropertiesAttestation)) throw Error("MIGRATION_RECORD_PROPERTIES_LEDGER_INCOMPLETE");
  if (applied.has(recordPropertiesAttestation) && (!plan.recordPropertiesReview || [mapStyleAttestation, recordPropertiesMigration, recordPropertiesAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_RECORD_PROPERTIES_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && applied.has(deliberationCardResultsMigration) && !applied.has(deliberationCardResultsAttestation)) throw Error("MIGRATION_DELIBERATION_CARD_RESULTS_LEDGER_INCOMPLETE");
  if (applied.has(deliberationCardResultsAttestation) && (!plan.deliberationCardResultsReview || [deliberationCardWriterAttestation, deliberationCardResultsMigration, deliberationCardResultsAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_DELIBERATION_CARD_RESULTS_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && [...applied.keys()].some(name => /^943_/.test(name)) && !applied.has(invitationLifecycleAttestation)) throw Error("MIGRATION_INVITATION_LIFECYCLE_LEDGER_INCOMPLETE");
  if (applied.has(invitationLifecycleAttestation) && (!plan.invitationLifecycleReview || [tenantCommandAttestation, "943_invitation_lifecycle.sql", invitationLifecycleAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_INVITATION_LIFECYCLE_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && [...applied.keys()].some(name => /^945_/.test(name)) && !applied.has(notificationContextAttestation)) throw Error("MIGRATION_NOTIFICATION_CONTEXT_LEDGER_INCOMPLETE");
  if (applied.has(notificationContextAttestation) && (!plan.notificationContextReview || [invitationLifecycleAttestation,"945_notification_context.sql",notificationContextAttestation].some(name=>applied.get(name)!==plan.sources.get(name)?.checksum))) throw Error("MIGRATION_NOTIFICATION_CONTEXT_LEDGER_INCOMPLETE");
  if ([...applied.keys()].some(name => /^941_/.test(name)) && !applied.has(tenantCommandAttestation)) throw Error("MIGRATION_TENANT_COMMAND_LEDGER_INCOMPLETE");
  if (applied.has(tenantCommandAttestation) && (!plan.tenantCommandReview || [workAttestation, "941_tenant_command_root_definitions.sql", tenantCommandAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_TENANT_COMMAND_LEDGER_INCOMPLETE");
  if ([...applied.keys()].some(name => /^939_/.test(name)) && !applied.has(workAttestation)) throw Error("MIGRATION_WORK_LEDGER_INCOMPLETE");
  if (applied.has(workAttestation) && (!plan.workReview || [mareAttestation, "939_work_project_extensions.sql", workAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_WORK_LEDGER_INCOMPLETE");
  if ([...applied.keys()].some(name => /^93[5-7]_/.test(name)) && !applied.has(mareAttestation)) throw Error("MIGRATION_MARE_LEDGER_INCOMPLETE");
  if (applied.has(mareAttestation) && (!plan.mareReview || [integratedAttestation, ...[...plan.sources.keys()].filter(name => /^93[5-7]_/.test(name)), mareAttestation].some(name => applied.get(name) !== plan.sources.get(name)?.checksum))) throw Error("MIGRATION_MARE_LEDGER_INCOMPLETE");
  if (applied.has(integratedAttestation) && plan.selected.some(item => item.name === integratedAttestation)) {
    const actual = (await c.query("SELECT orgmap_deletion_schema_fingerprint_internal() AS fingerprint")).rows[0]?.fingerprint;
    const review = appliedReview(plan, applied);
    const checkpoint = applied.has(structureCapacityAttestation) ? 992 : applied.has(deliberationVisibilityAttestation) ? 990 : applied.has(structureDecisionsAttestation) ? 988 : applied.has(siteTreeAttestation) ? 986 : applied.has(sitePolicyAttestation) ? 984 : applied.has(baseSitesAttestation) ? 982 : applied.has(recordStudioAttestation) ? 980 : applied.has(buttonAutomationsAttestation) ? 978 : applied.has(recordPropertiesAttestation) ? 976 : applied.has(mapStyleAttestation) ? 974 : applied.has(goalContractingAttestation) ? 972 : applied.has(deliberationCardResultsAttestation) ? 970 : applied.has(deliberationCardWriterAttestation) ? 968 : applied.has(deliberationCardsAttestation) ? 966 : applied.has(deliberationJourneysAttestation) ? 964 : applied.has(deliberationAttestation) ? 962 : applied.has(positionSuccessorAttestation) ? 960 : applied.has(formalJourneysAttestation) ? 958 : applied.has(formalOrganizationAttestation) ? 956 : applied.has(fluxerMarco2Attestation) ? 954 : applied.has(fluxerProvisioningAttestation) ? 952 : applied.has(collaborationAttestation) ? 950 : applied.has(ownershipAttestation) ? 948 : applied.has(notificationContextAttestation) ? 946 : applied.has(invitationLifecycleAttestation) ? 944 : applied.has(tenantCommandAttestation) ? 942 : applied.has(workAttestation) ? 940 : applied.has(mareAttestation) ? 938 : 934;
    if ([...plan.sources.values()].some(item => Number(item.name.slice(0,3)) <= checkpoint && item.name !== receiptAttestation && applied.get(item.name) !== item.checksum)) throw Error("MIGRATION_REVIEWED_LEDGER_INCOMPLETE");
    if (!review || actual !== review.schemaFingerprint) throw Error("MIGRATION_REVIEWED_SCHEMA_MISMATCH");
    const baseline = (await c.query("SELECT fingerprint,reviewed_snapshot_sha256 FROM organization_deletion_schema_baseline WHERE singleton")).rows[0];
    if (baseline?.fingerprint !== review.schemaFingerprint || baseline.reviewed_snapshot_sha256 !== review.sourceSnapshotSha256)
      throw Error("MIGRATION_REVIEWED_BASELINE_MISMATCH");
  }
  if (!plan.selected.some(item => item.name === receiptAttestation) || applied.has(receiptAttestation)) return "NATIVE";
  if (await hasReviewedReceiptReconciliation(c, plan, applied)) return "RECONCILED";
  // Old installations through 507 include all four later-deferred additive
  // migrations. Recognize only the complete, checksum-matched 507 ledger; the
  // bridge independently verifies its live schema at the 927 boundary.
  const legacy507 = [...plan.sources.values()].filter(item => Number(item.name.slice(0,3)) <= 507);
  if (applied.size === legacy507.length && legacy507.every(item => applied.get(item.name) === item.checksum)) {
    if (!plan.selected.some(item => item.name === integratedAttestation)) throw Error('MIGRATION_LEGACY_REQUIRES_934');
    return "LEGACY_PRE_508";
  }
  if (applied.has(integratedAttestation) || plan.deferred.some(name => applied.has(name)))
    throw Error("MIGRATION_REVIEWED_BASELINE_RECOVERY_REQUIRED");
  if (!applied.has(publicationMigration)) return "NATIVE";
  if (!plan.selected.some(item => item.name === integratedAttestation))
    throw Error("MIGRATION_CORE_UPGRADE_REQUIRES_934");
  const expected = new Map([...plan.historical].filter(([name]) => name !== receiptAttestation && name !== receiptMigration));
  expected.set(publicationMigration, plan.sources.get(publicationMigration)!.checksum);
  if (applied.size !== expected.size || [...expected].some(([name, checksum]) => applied.get(name) !== checksum))
    throw Error("MIGRATION_CORE_LEDGER_NOT_RECOGNIZED");
  const baseline = (await c.query("SELECT fingerprint,reviewed_snapshot_sha256 FROM organization_deletion_schema_baseline WHERE singleton")).rows[0];
  if (baseline?.fingerprint !== priorFingerprint || baseline.reviewed_snapshot_sha256 !== priorSource)
    throw Error("MIGRATION_CORE_BASELINE_NOT_RECOGNIZED");
  const actual = (await c.query("SELECT orgmap_deletion_schema_fingerprint_internal() AS fingerprint")).rows[0]?.fingerprint;
  if (actual !== corePublicationFingerprint) throw Error("MIGRATION_CORE_SCHEMA_NOT_RECOGNIZED");
  return "CORE_PUBLICATION";
}

export async function recordReceiptReconciliation(
  c: Pick<PoolClient, "query">, plan: MigrationPlan, applied: ReadonlyMap<string, string | null>,
): Promise<void> {
  const superseding = plan.sources.get(integratedAttestation)!;
  if (applied.get(integratedAttestation) !== superseding.checksum || !plan.review)
    throw Error("MIGRATION_RECONCILIATION_ATTESTATION_REQUIRED");
  const baseline = (await c.query("SELECT fingerprint,reviewed_snapshot_sha256 FROM organization_deletion_schema_baseline WHERE singleton")).rows[0];
  if (baseline?.fingerprint !== plan.review.schemaFingerprint || baseline.reviewed_snapshot_sha256 !== plan.review.sourceSnapshotSha256)
    throw Error("MIGRATION_RECONCILIATION_ATTESTATION_REQUIRED");
  await c.query(`INSERT INTO schema_migration_reconciliations
    (migration_name,migration_checksum,superseding_migration,superseding_checksum,transition,
     from_schema_fingerprint,from_baseline_fingerprint,from_reviewed_snapshot_sha256)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [receiptAttestation, plan.sources.get(receiptAttestation)!.checksum,
    integratedAttestation, superseding.checksum, transition, corePublicationFingerprint, priorFingerprint, priorSource]);
}
