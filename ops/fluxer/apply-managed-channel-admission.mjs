// SPDX-License-Identifier: AGPL-3.0-or-later

import { createHash } from "node:crypto";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const releaseRevision = "e49c7a77163bbadc8bbbaa0165a4bff257eecc7c";
const artifactName = "chunk-DLIYJXHD.js";
const artifactHash = "2a7a602a27993796c65e43fe6f9bd48921d6d8c53804d71072bb1d1b36ea0a6c";

export function patchChannelOperations(artifact) {
  if (createHash("sha256").update(artifact).digest("hex") !== artifactHash)
    throw Error("Artefato Fluxer incompatível com a guarda de criação.");
  let source = artifact.toString("utf8");
  const entry = "// src/api/guild/services/channel/ChannelOperationsService.ts\n";
  const operationStart = source.indexOf(entry);
  const serviceStart = source.indexOf("// src/api/guild/services/GuildChannelService.ts\n");
  if (operationStart < 0 || serviceStart <= operationStart)
    throw Error("Pontos de serviço do Fluxer não encontrados.");
  const spliceOnce = (segment, marker, replacement) => {
    if (segment.split(marker).length !== 2)
      throw Error("Forma de criação do Fluxer inesperada.");
    return segment.replace(marker, () => replacement);
  };
  const service = spliceOnce(
    source.slice(serviceStart),
    "  async createChannel(params, auditLogReason) {\n    await this.checkPermission({",
    "  async createChannel(params, auditLogReason) {\n    if (!orgMapChannelAdmission.manages(params.guildId)) await this.checkPermission({",
  );
  let operation = spliceOnce(
    source.slice(operationStart, serviceStart),
    "    await this.ensureGuildHasCapacity(params.guildId);",
    [
      "    const managed = orgMapChannelAdmission.manages(params.guildId);",
      "    const approved = managed ? managedChannelOverwrites(params.guildId, params.data) : undefined;",
      "    if (managed) {",
      "      if (!approved || params.viewer?.kind !== 'user' || params.viewer.bot)",
      "        throw new MissingPermissionsError();",
      "      const member = await this.guildRepository.getMember(params.guildId, params.userId);",
      "      if (!member || member.isTemporary || member.communicationDisabledUntil?.getTime() > Date.now())",
      "        throw new MissingPermissionsError();",
      "    }",
      "    await this.ensureGuildHasCapacity(params.guildId);",
    ].join("\n"),
  );
  operation = spliceOnce(operation, "    if (requestedOverwrites) {",
    [
      "    if (approved) {",
      "      permissionOverwrites = new Map(approved.map(({ id, ...overwrite }) => [",
      "        overwrite.type === 0 ? createRoleID(id) : createUserID(id),",
      "        new ChannelPermissionOverwrite(overwrite).toPermissionOverwrite(),",
      "      ]));",
      "    } else if (requestedOverwrites) {",
    ].join("\n"),
  );
  source = source.slice(0, operationStart) + operation + service;
  const insertion = "    const channel = await this.channelRepository.channelData.create({";
  const offset = source.indexOf(insertion, source.indexOf(entry));
  if (offset < 0 || source.split(entry).length !== 2)
    throw Error("Ponto de criação do Fluxer não encontrado.");
  const gate = [
    "    if (!await orgMapChannelAdmission({",
    "      guildId: params.guildId, subject: params.userId,",
    "      channelId, parentId, type: params.data.type, name: channelName,",
    "      operationId: /^orgmap-create:([a-f0-9-]{36})$/.exec(auditLogReason ?? '')?.[1] ?? null,",
    "      explicitAudience: requestedOverwrites !== null,",
    "      overwrites: permissionOverwrites ? Array.from(permissionOverwrites, ([id, value]) => ({id, ...value})) : [],",
    "    })) throw new MissingPermissionsError();",
    "",
  ].join("\n");
  return [
    'import { channelAdmission, managedChannelOverwrites } from "./managed-channel-admission.mjs";',
    'import { readFileSync as readOrgMapConfig } from "node:fs";',
    'const orgMapChannelAdmission = channelAdmission(JSON.parse(readOrgMapConfig("/etc/orgmap-fluxer-channel-admission.json", "utf8")));',
    source.slice(0, offset) + gate + source.slice(offset),
  ].join("\n");
}

const [directory, revision] = process.argv.slice(2);
if (revision !== releaseRevision || !directory)
  throw Error("Informe o diretório dist de QA e a revisão exata da imagem Fluxer.");
const target = join(directory, artifactName);
const patched = patchChannelOperations(readFileSync(target));
copyFileSync(
  new URL("./managed-channel-admission.mjs", import.meta.url),
  join(directory, "managed-channel-admission.mjs"),
);
writeFileSync(target, patched);
