import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { loadIntegrationOptions } from '../../server/integration/config.js';

test('operator SAML AMR mapping is optional and validates trusted method limits', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'orgmap-config-amr-'));
  const path = join(directory, 'host.json');
  const key = `${randomUUID()}:${randomUUID()}`;
  const provider = { entryPoint: 'https://idp.example.test/sso', issuer: 'https://orgmap.example.test/sp', idpIssuer: 'https://idp.example.test', callbackUrl: 'https://orgmap.example.test/callback', idpCert: 'synthetic-config-only' };
  const load = async (value: object) => {
    await writeFile(path, JSON.stringify({ saml: { [key]: value } }), { mode: 0o600 });
    return loadIntegrationOptions(path);
  };
  try {
    const absent = await load(provider);
    assert.equal(absent.saml?.[key].authnContextAmr, undefined);
    const mapping = { 'urn:orgmap:test:verified-factor': ['mfa', 'otp'] };
    assert.deepEqual((await load({ ...provider, authnContextAmr: mapping })).saml?.[key].authnContextAmr, mapping);
    for (const invalid of [
      { context: 'mfa' }, { context: [''] }, { context: ['x'.repeat(101)] },
      { context: Array.from({ length: 33 }, () => 'otp') }, { context: [true] },
    ]) await assert.rejects(load({ ...provider, authnContextAmr: invalid }), /INTEGRATION_CONFIG_INVALID/);
    await assert.rejects(load({ ...provider, untrustedAmr: ['mfa'] }), /INTEGRATION_CONFIG_INVALID/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("Fluxer operator bindings are local, subject scoped and absent from the route catalog", async () => {
  const directory = await mkdtemp(join(tmpdir(), "orgmap-config-fluxer-"));
  const path = join(directory, "host.json");
  const memberId=randomUUID(),accountId=randomUUID(),org=randomUUID(),room=randomUUID();
  const recipient={memberId,accountId,subject:"12345678901234567",subjectToken:randomUUID()};
  const config={org,api:"http://127.0.0.1:18780",guild:"12345678901234568",channels:{[room]:"12345678901234569"},recipients:[recipient]};
  const load=async(localFluxer:unknown)=>{
    await writeFile(path,JSON.stringify({localFluxer}),{mode:0o600});
    return loadIntegrationOptions(path);
  };
  try {
    const result=await load(config);
    const bridge=result.fluxer!;
    assert.equal(bridge.identity(org,accountId,memberId)?.subject,recipient.subject);
    assert.equal(bridge.identity(org,randomUUID(),memberId),undefined);
    assert.equal(bridge.identity(randomUUID(),accountId,memberId),undefined);
    assert.equal(bridge.identity(org,accountId,randomUUID()),undefined);
    assert(!JSON.stringify(result).includes(recipient.subjectToken));
    assert(!bridge.routes.includes(recipient.subject));
    for(const invalid of [
      {...config,api:"http://example.invalid"},
      {...config,api:"http://localhost:18780/redirect"},
      {...config,recipients:[recipient,recipient]},
      {...config,channels:{...config.channels,[randomUUID()]:config.channels[room]}},
      {...config,recipients:[{...recipient,guildAdminToken:"not allowed"}]},
    ]) await assert.rejects(load(invalid),/INTEGRATION_CONFIG_INVALID/);
  } finally {await rm(directory,{recursive:true,force:true});}
});
