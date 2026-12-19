import {test} from 'node:test';
import assert from 'node:assert/strict';
import {deliver} from './agent-delivery.mjs';
test('nega canal diferente antes de chamar webhook',async()=>{
 let n=0;const fetcher=async()=>{n++;return {ok:true,json:async()=>({data:{account:{id:'a'},organizations:[{id:'o',memberId:'m'}]}})}};
 await assert.rejects(()=>deliver({cookie:'orgmap_session=abc',organizationId:'o',channelId:'other',content:'oi',policy:{accountId:'a',memberId:'m',organizationId:'o',channelId:'c',enabled:true},secret:{},fetcher}),/não autorizados/);
 assert.equal(n,1);
});
