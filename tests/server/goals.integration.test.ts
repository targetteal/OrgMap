import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {buildApp} from '../../server/src/app.js';
import {pool} from '../../server/src/db.js';
import {createOrgMapIntegration} from '../../server/integration/index.js';
const origin='http://goals-integration.localhost:5367';
process.env.ALLOWED_ORIGINS=origin;
after(()=>pool.end());
test('composed goals statistics and adapters respect module disablement',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'orgmap-goals-composition-'));
 const app=await buildApp([createOrgMapIntegration({blobsDirectory:directory})],{migrationMaxPrefix:999});
 let cookie='',csrf='';
 async function call(method:string,url:string,payload?:any,version?:number){return app.inject({method:method as any,url:'/api/v1'+url,payload,headers:{origin,cookie,'x-csrf-token':csrf,'idempotency-key':randomUUID(),...(version!==undefined?{'if-match':'"'+version+'"'}:{})}});}
 const ok=(r:any,status=200)=>{assert.equal(r.statusCode,status,r.body);return r.json().data;};
 try{
  const registration=await call('POST','/auth/register',{email:randomUUID()+'@example.test',displayName:'Goals composition tester',password:'synthetic-goals-password-123'});const account=ok(registration,201);cookie='orgmap_session='+registration.cookies.find(c=>c.name==='orgmap_session')!.value;csrf=account.csrfToken;
  const org=ok(await call('POST','/organizations',{name:'Goals module policy'},undefined),201),base='/organizations/'+org.organization.id;
  const initialSettings=ok(await call('GET',base+'/administration/settings'));
  initialSettings.settings.modules.goals=true;
  ok(await call('PUT',base+'/administration/settings',{settings:initialSettings.settings},initialSettings.version));
  const period=ok(await call('POST',base+'/goal-periods',{title:'Integration period',startsOn:'2000-01-01',endsOn:'2100-12-31'}),201);
  const goal=ok(await call('POST',base+'/goals',{title:'Searchable composed goal',ownerType:'MEMBER',ownerId:org.membership.id,periodIds:[period.id]}),201);
  assert.equal(ok(await call('GET',base+'/goals/statistics')).denominator,1);
  const settings=ok(await call('GET',base+'/administration/settings'));settings.settings.modules.goals=false;
  const disabled=ok(await call('PUT',base+'/administration/settings',{settings:settings.settings},settings.version));
  for(const path of ['/goals','/goals/'+goal.id,'/goals/statistics','/goal-periods']){const r=await call('GET',base+path);assert.equal(r.statusCode,403,r.body);assert.equal(r.json().error.code,'MODULE_DISABLED');}
  assert.equal((await call('GET',base+'/goal-statistics')).statusCode,404,'No unguarded statistics alias remains');
  assert.ok(!ok(await call('GET',base+'/platform/search?q=Searchable')).items.some((i:any)=>i.type==='goal'));
  settings.settings.modules.goals=true;ok(await call('PUT',base+'/administration/settings',{settings:settings.settings},disabled.version));
  assert.equal(ok(await call('GET',base+'/goals/statistics')).denominator,1);
 }finally{await app.close();await rm(directory,{recursive:true,force:true});}
});

test("structural review handles duplicate roles, vacancy, succession and stale approvals", async () => {
 const directory = await mkdtemp(join(tmpdir(), "orgmap-goal-roster-"));
 const app = await buildApp([createOrgMapIntegration({ blobsDirectory: directory })], { migrationMaxPrefix: 999 });
 async function actor(displayName: string) {
   const registration = await app.inject({
     method: "POST", url: "/api/v1/auth/register", headers: { origin },
     payload: { email: randomUUID() + "@example.test", displayName, password: "synthetic-goals-password-123" },
   });
   assert.equal(registration.statusCode, 201, registration.body);
   const { csrfToken, account } = registration.json().data;
   const cookie = "orgmap_session=" + registration.cookies.find(c => c.name === "orgmap_session")!.value;
   async function call(url: string, payload?: any, expected: number | number[] = 200, version?: number | string, method?: "PUT") {
     const response = await app.inject({
       method: method ?? (payload ? "POST" : "GET"), url: "/api/v1" + url, payload,
       headers: { origin, cookie, "x-csrf-token": csrfToken, "idempotency-key": randomUUID(),
         ...(version === undefined ? {} : { "if-match": '"' + version + '"' }) },
     });
     if (Array.isArray(expected)) assert.ok(expected.includes(response.statusCode), url + " " + response.body);
     else assert.equal(response.statusCode, expected, url + " " + response.body);
     return response.json().data;
   }
   return { call, accountId: account.id };
 }
 try {
   const admin = await actor("Lia"), first = await actor("Rui"), next = await actor("Ana"), recipient = await actor("Bia");
   const org = await admin.call("/organizations", { name: "Example" }, 201);
   const base = "/organizations/" + org.organization.id;
   const api = admin.call;
   const settings = await api(base + "/administration/settings");
   Object.assign(settings.settings.modules, { organogram: true, goals: true });
   await api(base + "/administration/settings", { settings: settings.settings }, 200, settings.version, "PUT");
   async function addMember(accountId: string) {
     return (await api(base + "/members", { accountId }, 201)).membership.id;
   }
   const rui = await addMember(first.accountId), ana = await addMember(next.accountId), bia = await addMember(recipient.accountId);
   const period = await api(base + "/goal-periods", { title: "Cycle", startsOn: "2026-01-01", endsOn: "2026-12-31" }, 201);
   const map = base + "/organogram";
   const level = await api(map + "/levels", { name: "Office", depth: 0 });
   const unit = await api(map + "/units", { name: "Care", levelId: level.id });
   const seat = await api(map + "/positions", { label: "Manager", unitId: unit.id, head: true });
   async function assign(memberId: string | null) {
     await api(map + "/positions/" + seat.id + "/occupancy", { memberId }, 200, (await api(map)).revision);
   }
   await assign(rui);
   const contracts = base + "/goals/contracts";
   const selections = (memberId: string) => [
     { id: unit.id, kind: "UNIT", duty: "REVIEW", memberIds: [memberId] },
     { id: seat.id, kind: "POSITION", duty: "REVIEW", memberIds: [memberId] },
   ];
   const input = { title: "Structural review", participantIds: [bia], reviewerIds: [], periodId: period.id };
   await api(contracts, { ...input, selections: selections(ana) }, 409);
   const plan = await api(contracts, { ...input, selections: selections(rui) }, 201);
   assert.deepEqual(plan.reviewerIds, [rui]);
   const url = contracts + "/" + plan.id;
   const actions = url + "/actions";
   const added = await api(actions, {
     action: "ADD", origin: "TEAM", rule: "ACCEPT", required: true, recipientId: bia, goalId: null,
     terms: { title: "Response", outcome: "Five hours", support: "", dueOn: "2026-10-31" },
   });
   const confirmed = await recipient.call(actions, { action: "CONFIRM", itemId: added.items[0].id, offerVersion: 1, note: "" });
   const review = await api(actions, { action: "SUBMIT", version: confirmed.version });
   const approve = { action: "APPROVE", round: 1, note: "" };
   await assign(null);
   assert.deepEqual((await api(url)).currentSelections[0].memberIds, []);
   await first.call(actions, approve, 404);
   await api(url + "/refresh", { version: review.version, selections: selections(rui) }, 409);
   await assign(ana);
   const proposed = { version: review.version, selections: selections(ana) };
   await recipient.call(url + "/refresh", proposed, 403);
   await next.call(url, undefined, 404);
   const refreshed = await api(url + "/refresh", proposed);
   assert.equal(refreshed.state, "NEGOTIATING");
   assert.deepEqual(refreshed.reviewerIds, [ana]);
   await first.call(url, undefined, 404);
   await api(actions, { action: "SUBMIT", version: refreshed.version });
   await next.call(actions, approve, 409);
   // Two different submissions cannot publish the same round twice.
   const race = await Promise.all([1,2].map(() => next.call(actions, { ...approve, round: 2 }, [200,409])));
   assert.equal(race.filter(Boolean).length, 1);
   const result = await api(url);
   assert.equal(result.reviews[1].decisions.length, 1);
   assert.equal(result.state, "ACTIVE");
   assert.equal(result.reviews[0].roster.selections[0].memberIds[0], rui);
   assert.equal(result.reviews[1].roster.selections[0].memberIds[0], ana);
 } finally { await app.close(); await rm(directory, { recursive: true, force: true }); }
});
