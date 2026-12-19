import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {importHistory} from './history.mjs';
test('preserva vínculos e reexecução; interrompe escrita incerta',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'orgmap-history-')), stateFile=path.join(dir,'state.json');
 const records=[{id:'a',channel:'c',author:'Ana',text:'Olá',sourceUrl:'http://localhost/a'},{id:'b',channel:'c',author:'Bia',text:'Resposta',sourceUrl:'http://localhost/b',replyTo:'a'},{id:'t',channel:'f',kind:'topic',title:'Ideia',author:'Ana',text:'Abertura',sourceUrl:'http://localhost/t'},{id:'r',channel:'f',topic:'t',replyTo:'t',author:'Bia',text:'Retorno',sourceUrl:'http://localhost/r'}];
 const calls=[];const call=async(method,url,body)=>{calls.push({url,body});return {id:String(calls.length),message_reference:body.message_reference}};
 const args={records,channels:{c:'10',f:'20'},guild:'1',call,stateFile};
 const first=await importHistory(args);await importHistory(args);
 assert.equal(calls.length,4);assert.equal(calls[1].body.message_reference.message_id,'1');assert.equal(calls[3].body.message_reference.message_id,'3');assert.equal(first.items.r.channelId,'3');assert.match(calls[0].body.content,/Ana/);
 await assert.rejects(()=>importHistory({...args,records:[{...records[0],text:'alterado'}]}),/Origem alterada/);
 const other=path.join(dir,'uncertain.json');await assert.rejects(()=>importHistory({...args,records:[records[0]],stateFile:other,call:async()=>{throw Error('timeout')}}),/timeout/);
 await assert.rejects(()=>importHistory({...args,records:[records[0]],stateFile:other}),/Resultado de envio incerto/);
 fs.rmSync(dir,{recursive:true,force:true});
});
