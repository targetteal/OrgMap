import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {buildApp} from '../../server/src/app.js';
import {pool} from '../../server/src/db.js';
import {createOrgMapIntegration} from '../../server/integration/index.js';
if(!/^\/orgmap_integration_[a-f0-9]{32}$/.test(new URL(process.env.DATABASE_URL??'postgres://invalid/').pathname))throw Error('ISOLATED_FIXTURE_REQUIRED');
const previousRelease=process.env.ORGMAP_MAP_STYLE_ORGANIZATIONS;process.env.ORGMAP_MAP_STYLE_ORGANIZATIONS='*';
const app=await buildApp([createOrgMapIntegration()],{migrationMaxPrefix:999});
after(async()=>{await app.close();await pool.end();if(previousRelease===undefined)delete process.env.ORGMAP_MAP_STYLE_ORGANIZATIONS;else process.env.ORGMAP_MAP_STYLE_ORGANIZATIONS=previousRelease;});
type Actor={id:string;cookie:string;csrf:string};
async function call(method:string,path:string,payload?:any,user?:Actor,version?:number){return app.inject({method:method as any,url:'/api/v1'+path,payload,headers:{origin:'http://localhost:5173','idempotency-key':randomUUID(),...(user?{cookie:user.cookie,'x-csrf-token':user.csrf}:{}),...(version!==undefined?{'if-match':`"${version}"`}:{})}});}
function data(r:any){assert.ok([200,201].includes(r.statusCode),r.body);return r.json().data;}
async function user(){const r=await call('POST','/auth/register',{email:randomUUID()+'@fixture.invalid',password:'Synthetic-password-1234',displayName:'Map style'});return {id:r.json().data.account.id,cookie:`orgmap_session=${r.cookies.find((c:any)=>c.name==='orgmap_session')!.value}`,csrf:r.json().data.csrfToken};}

test('a personal map style follows the member across devices and stays private to them',async()=>{
 const owner=await user(),member=await user(),guest=await user(),outsider=await user();
 const org=data(await call('POST','/organizations',{name:'Map style org'},owner)).organization.id;
 const other=data(await call('POST','/organizations',{name:'Other org'},outsider)).organization.id;
 const base='/organizations/'+org, mine=base+'/administration/map-style/personal';
 data(await call('POST',base+'/members',{accountId:member.id},owner));
 data(await call('POST',base+'/members',{accountId:guest.id,memberType:'GUEST'},owner));
 assert.deepEqual(data(await call('GET',mine,undefined,member)),{style:null,version:0});
 assert.equal((await call('PUT',mine,{style:{texture:'dots'}},member)).statusCode,428,'saving needs the version it read');
 const saved=data(await call('PUT',mine,{style:{texture:'dots',border:'<b>',borderWeight:40,extra:1}},member,0));
 assert.equal(saved.version,1);assert.equal(saved.style.texture,'dots');assert.equal(saved.style.border,'line');assert.equal(saved.style.borderWeight,2.5);assert.equal('extra' in saved.style,false);
 assert.equal((await call('PUT',mine,{style:{texture:'grain'}},member,0)).statusCode,409,'a stale device cannot overwrite');
 assert.equal(data(await call('GET',mine,undefined,member)).style.texture,'dots','another session of the same person reads it');
 assert.deepEqual(data(await call('GET',mine,undefined,owner)),{style:null,version:0},'each member only sees their own');
 assert.ok([403,404].includes((await call('GET',mine,undefined,guest)).statusCode),'guests always use the organization style');
 assert.ok([403,404].includes((await call('PUT',mine,{style:{texture:'dots'}},guest,0)).statusCode));
 assert.equal((await call('GET',mine,undefined,outsider)).statusCode,404);
 assert.deepEqual(data(await call('GET','/organizations/'+other+'/administration/map-style/personal',undefined,outsider)),{style:null,version:0});
 assert.equal((await call('PUT',mine,{style:['dots']},member,1)).statusCode,422);
 assert.deepEqual(data(await call('PUT',mine,{style:null},member,1)),{style:null,version:0},'back to the organization style');
 assert.deepEqual(data(await call('GET',mine,undefined,member)),{style:null,version:0});
 const appearance=data(await call('GET',base+'/branding/workspace',undefined,guest)).appearance;
 assert.equal(appearance.mapStyleReleased,true);assert.equal(appearance.mapStyle.allowPersonal,true);
 const rows=(await pool.query("SELECT count(*)::int n FROM administration_map_style_personal WHERE organization_id=$1",[org])).rows[0].n;
 assert.equal(rows,0,'the application role sees no rows without the member context');
});
