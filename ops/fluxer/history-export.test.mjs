import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exportRooms,adoptExisting,previewRooms} from './history-export.mjs';
test('exporta tópico, resposta e citação e adota cópia verificada',async()=>{
 const messages=[{id:'t',authorId:'1',text:'**Oficina**\nAbertura'},{id:'r',authorId:'2',text:'Retorno',parentId:'t',quoteId:'t'}];
 const records=await exportRooms({base:'http://localhost:18789',org:'/organizations/qa',rooms:[{id:'f',forum:true}],cookie:'qa',origin:'http://qa.orgmap.localhost:5289',authors:{'1':'Ana','2':'Bia'},fetcher:async()=>({ok:true,json:async()=>({data:{messages}})})});
 assert.equal(records[0].title,'Oficina');assert.equal(records[1].topic,'t');assert.equal(records[1].replyTo,'t');assert.match(records[1].text,/channels\/f\/t/);
 const state={items:{}};
 const record={id:'t',channel:'f',text:'Oficina',author:'Ana', sourceUrl:records[0].sourceUrl};
 const args={record,sourceUrl:record.sourceUrl,targetUrl:'http://localhost:18780/channels/g/c/m',expectedOrigin:'http://localhost:18780',expectedPublisherId:'publisher',expectedGuildId:'g',expectedChannelId:'c'};
 const message={id:'m',channel_id:'c',author:{id:'publisher'},content:record.text+' '+record.sourceUrl};
 adoptExisting({state,...args,message});assert.equal(state.items.t.messageId,'m');
 assert.throws(()=>adoptExisting({state:{items:{}},...args,message:{...message,id:'other'}}),/não confere/);
});


test("expõe a identidade de homônimos e registra todas as respostas sem pai", async () => {
  const topic = { id: "t", authorId: "1", text: "**Oficina**\nAbertura" };
  const replies = [
    { id: "r1", authorId: "2", text: "Uma resposta", parentId: "t" },
    { id: "r2", authorId: "1", text: "Outra resposta", parentId: "t" },
  ];
  let messages = [topic, ...replies];
  const options = {
    base: "http://localhost:18789",
    org: "/organizations/qa",
    origin: "http://qa.orgmap.localhost:5289",
    rooms: [{ id: "f", forum: true }],
    cookie: "qa",
    authors: { 1: "Ana", 2: "Ana" },
    fetcher: async (_url, request) => {
      assert.equal(request.method ?? "GET", "GET");
      return { ok: true, json: async () => ({ data: { messages } }) };
    },
  };
  const preview = await previewRooms(options);
  assert.deepEqual(preview.pending, []);
  assert.deepEqual(preview.items.map(({ author, authorId }) => [author, authorId]), [
    ["Ana", "1"], ["Ana", "2"], ["Ana", "1"],
  ]);
  assert.deepEqual(preview.items.map(({ parentId }) => parentId), [null, "t", "t"]);
  assert.deepEqual(await exportRooms(options), preview.records);
  assert.ok(preview.records.every((record) => !Object.hasOwn(record, "authorId")));
  assert.deepEqual(preview.identifiedRecords.map((record) => record.authorId), ["1", "2", "1"]);

  messages = [{ ...topic, removed: true }, ...replies];
  const invalid = await previewRooms(options);
  assert.equal(invalid.records, null);
  assert.deepEqual(invalid.pending.map(({ id, parentId }) => [id, parentId]), [
    ["r1", "t"], ["r2", "t"],
  ]);
  await assert.rejects(exportRooms(options), /Pai ausente ou pendente: r1/);
});

test("preview reports an ambiguous author and does not invent an identity or allow its replies", async () => {
  const messages=[
    { id:"parent",authorId:null,text:"Mensagem sem autoria" },
    { id:"reply",authorId:"other",parentId:"parent",text:"Resposta" },
  ];
  const preview=await previewRooms({base:"http://localhost:18789",org:"/organizations/qa",
    rooms:[{id:"fixture"}],cookie:"qa",origin:"http://qa.orgmap.localhost:5289",
    fetcher:async()=>({ok:true,json:async()=>({data:{messages}})})});
  assert.deepEqual(preview.pending.map(item=>item.reason),["Autoria sem identidade verificável","Pai ausente ou pendente"]);
  assert.equal(preview.identifiedRecords,null);
  assert.equal(preview.records,null);
});
