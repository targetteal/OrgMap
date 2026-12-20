import { constants } from 'node:fs';
import { open, readFile, stat } from 'node:fs/promises';
import type { LocalFluxerConfig } from './fluxer-client.js';
import { Ajv } from 'ajv';
import type { IntegrationOptions } from './index.js';
import type { FluxerDeliberationCardsConfig } from '../modules/collaboration/fluxer-deliberation-cards.js';

type HostConfiguration = Pick<IntegrationOptions, 'blobsDirectory' | 'smtp' | 'oidc' | 'saml' | 'deliveries' | 'enrollment'> & {
  localFluxer?: LocalFluxerConfig;
  webhookSecrets?: Record<string, string>;
  deliberationCards?: FluxerDeliberationCardsConfig;
};

const text = { type: 'string', minLength: 1 };
const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object', properties, required, additionalProperties: false,
});
const providers = (schema: object) => ({
  type: 'object', patternProperties: { '^[a-f0-9-]{36}:[a-f0-9-]{36}$': schema }, additionalProperties: false,
});
const uuid = {type:'string',pattern:'^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'};
const snowflake = {type:'string',pattern:'^[1-9][0-9]{15,19}$'};
const deliberationCardsSchema = object({
  apiOrigin: text,
  publicOrigin: text,
  channels: {
    type: 'array', maxItems: 500,
    items: object({
      organizationId: uuid, roomId: uuid, guildId: snowflake, channelId: snowflake,
      webhookId: snowflake, webhookToken: {type:'string',pattern:'^[A-Za-z0-9_.-]{16,256}$'},
    }, ['organizationId','roomId','guildId','channelId','webhookId','webhookToken']),
  },
}, ['apiOrigin','publicOrigin','channels']);
const ajv = new Ajv({ allErrors: false });
const validateCardGrants = ajv.compile<FluxerDeliberationCardsConfig>(deliberationCardsSchema);
const validate = ajv.compile<HostConfiguration>(object({
  localFluxer: object({
    api:text,publicUrl:text,org:uuid,guild:snowflake,
    channels:{type:'object', minProperties:1,propertyNames:uuid,additionalProperties:snowflake},
    managedCreation:object({
      serviceToken:{type:'string',pattern:'^[a-f0-9]{64}$'},
      receiptReaderMemberId:uuid,
      circleCategories:{type:'object',propertyNames:uuid,additionalProperties:snowflake},
    },['serviceToken','receiptReaderMemberId','circleCategories']),
    recipients:{type:'array', minItems:1,items:object({memberId:uuid,accountId:uuid,subject:snowflake,subjectToken:text},['memberId','accountId','subject','subjectToken'])}
  },['api','org','guild','channels','recipients']),
  blobsDirectory: text,
  deliberationCards: deliberationCardsSchema,
  smtp: object({ host: text, port: { type: 'integer', minimum: 1, maximum: 65535 } }, ['port']),
  oidc: providers(object({
    issuer: text, clientId: text, clientSecret: text, authorizationEndpoint: text,
    tokenEndpoint: text, jwksUri: text, redirectUri: text, allowLocalHttp: { type: 'boolean' },
  }, ['issuer', 'clientId', 'authorizationEndpoint', 'tokenEndpoint', 'jwksUri', 'redirectUri'])),
  saml: providers(object({
    entryPoint: text, issuer: text, idpIssuer: text, callbackUrl: text, idpCert: text, allowLocalHttp: { type: 'boolean' },
    authnContextAmr: { type: 'object', additionalProperties: { type: 'array', maxItems: 32, items: { type: 'string', minLength: 1, maxLength: 100 } } },
  }, ['entryPoint', 'issuer', 'idpIssuer', 'callbackUrl', 'idpCert'])),
  deliveries: providers(object({ endpoint: text, secret: text, baseAutomations: { type: 'boolean' }, allowLocalHttp: { type: 'boolean' } }, ['endpoint', 'secret'])),
  enrollment: providers(object({
    issuer: text,
    claim: { ...text, not: { enum: ['email', 'email_verified', 'preferred_username', 'userName'] } },
    mappingRevision: { type: 'integer', minimum: 1 },
    externalIdToValue: { type: 'object', additionalProperties: text },
    ssoRequired: { type: 'boolean' },
    requestedMemberType: { type: 'string', enum: ['MEMBER', 'GUEST'] },
  }, ['issuer', 'claim', 'mappingRevision', 'externalIdToValue'])),
  webhookSecrets: providers(text),
}));

// A local supervisor regenerates integration.json on each boot. Keep the
// opt-in binding in a separate private file so SMTP updates never overwrite it.
export async function loadFluxerInstallation(path: string, org: string, client: string) {
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const meta = await file.stat();
      if (!meta.isFile() || meta.size > 1024 * 1024 || (meta.mode & 0o077) !== 0 ||
          (process.getuid && meta.uid !== process.getuid())) throw Error();
      const doc: unknown = JSON.parse(await file.readFile("utf8"));
      if (!validate(doc) || Object.keys(doc).length !== 1 || !doc.localFluxer ||
          doc.localFluxer.org !== org || doc.localFluxer.api !== client) throw Error();
      const { localFluxerBridge } = await import('./fluxer-client.js');
      return localFluxerBridge(doc.localFluxer);
    } finally { await file.close(); }
  } catch { throw Error("FLUXER_INSTALLATION_INVALID"); }
}

import { join } from 'node:path';
import { createFluxerAdminClient } from '../modules/collaboration/fluxer-admin-client.js';

function loadMultiOrgFluxerOptions(env = process.env): Pick<IntegrationOptions, 'fluxerAdmin' | 'fluxerOidc'> {
  const apiOrigin = env.ORGMAP_FLUXER_API_URL?.trim();
  const publicOrigin = env.ORGMAP_FLUXER_PUBLIC_URL?.trim();
  if (!apiOrigin || !publicOrigin) return {};
  const dataDir = env.ORGMAP_DATA_DIR?.trim() || '.orgmap';
  const credentialsFile = env.ORGMAP_FLUXER_CREDENTIALS_FILE?.trim() || join(dataDir, 'fluxer-service.json');
  const shellOrigin = env.ORGMAP_PUBLIC_URL?.trim() || env.ALLOWED_ORIGINS?.split(',')[0]?.trim();
  if (!shellOrigin) return {};
  const fluxerAdmin = createFluxerAdminClient({
    apiOrigin,
    publicOrigin,
    credentialsFile,
  });
  return {
    fluxerAdmin,
    fluxerOidc: {
      publicOrigin: shellOrigin,
      issuerUrl: env.ORGMAP_FLUXER_ISSUER?.trim() || undefined,
      dataDir,
    },
  };
}

/** Operator-owned configuration shared by HTTP and background processes; no credentials in the repository. */
export async function loadIntegrationOptions(path = process.env.ORGMAP_INTEGRATION_CONFIG): Promise<IntegrationOptions> {
  const multiOrgFluxer = loadMultiOrgFluxerOptions();
  const grantFile = process.env.ORGMAP_DELIBERATION_CARDS_FILE?.trim();
  const cardGrants = grantFile ? await readDeliberationCardGrants(grantFile) : undefined;
  if (!path) return { ...multiOrgFluxer, ...(cardGrants ? { deliberationCards: cardGrants } : {}) };
  let document: unknown;
  let fluxer: IntegrationOptions["fluxer"];
  try {
    const metadata = await stat(path);
    if (!metadata.isFile() || metadata.size > 1024 * 1024 || (metadata.mode & 0o077) !== 0)
      throw Error('invalid configuration file');
    document = JSON.parse(await readFile(path, 'utf8'));
    if (!validate(document)) throw Error('invalid configuration document');
    if (cardGrants && document.deliberationCards) throw Error('duplicate deliberation cards configuration');
    if(document.localFluxer){const {localFluxerBridge}=await import('./fluxer-client.js');fluxer=localFluxerBridge(document.localFluxer);}
    if (process.env.ORGMAP_FLUXER_ACTIVE_CONFIG) {
      if (fluxer || !process.env.ORGMAP_FLUXER_ORG || !process.env.VITE_FLUXER_URL ||
          !process.env.VITE_FLUXER_SHELL || process.env.VITE_FLUXER_SHELL !== process.env.ALLOWED_ORIGINS)
        throw Error();
      fluxer = await loadFluxerInstallation(process.env.ORGMAP_FLUXER_ACTIVE_CONFIG,
        process.env.ORGMAP_FLUXER_ORG, process.env.VITE_FLUXER_URL);
    }
  } catch {
    // File paths, provider secrets and raw validation values never enter diagnostics.
    throw Error('INTEGRATION_CONFIG_INVALID');
  }
  const { webhookSecrets, localFluxer: _local, ...options } = document;
  return {
    ...options,
    ...(fluxer?{fluxer}:multiOrgFluxer),
    ...(cardGrants ? { deliberationCards: cardGrants } : {}),
    ...(webhookSecrets ? { webhooks: { secrets: webhookSecrets, ports: {} } } : {}),
  };
}

async function readDeliberationCardGrants(path: string): Promise<FluxerDeliberationCardsConfig> {
  try {
    const handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const meta = await handle.stat();
      if (!meta.isFile() || meta.size > 1024 * 1024 || (meta.mode & 0o077) !== 0 ||
          (process.getuid && meta.uid !== process.getuid())) throw Error();
      const data: unknown = JSON.parse(await handle.readFile('utf8'));
      if (!validateCardGrants(data)) throw Error();
      return data;
    } finally { await handle.close(); }
  } catch { throw Error('DELIBERATION_CARD_GRANTS_INVALID'); }
}
