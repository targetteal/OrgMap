import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import * as Y from "yjs";
import { childMap, collectionNode, collectionStore, writeCollection, type CollectionData } from "../../packages/content/collection-data.js";
import { relationAddress } from "../../packages/contracts/collection-property.js";
import { pagePropertiesRoot, type PageProperty } from "../../packages/contracts/page-properties.js";
import {
  automationPayloadData,
  createAutomationProjection,
} from "../../server/modules/collaboration/automation-projection.js";
import { automationContent } from "../../server/modules/collaboration/automation-document.js";
import type { Ctx } from "../../server/src/runtime.js";

const organizationId = randomUUID();
type Source = { title: string; snapshot: Buffer; protectedRows: Record<string, string> };

function fixture(pages: Map<string, Source>) {
  return {
    org: { id: organizationId, name: "Organização" },
    c: {
      async query(sql: string, args: string[]) {
        assert.equal(args[0], organizationId);
        if (/FROM collaboration_rooms/.test(sql)) {
          assert.match(sql, /personal_owner_id IS NULL AND NOT archived/);
          const page = pages.get(args[1]);
          return { rows: page ? [page] : [], rowCount: page ? 1 : 0 };
        }
        assert.match(sql, /FROM members/);
        return { rows: [], rowCount: 0 };
      },
    },
  } as unknown as Ctx;
}

function attach(doc: Y.Doc, id: string, collection: CollectionData) {
  const block = new Y.XmlElement(collectionNode);
  block.setAttribute("id", id);
  doc.getXmlFragment("default").push([block]);
  writeCollection(doc, id, collection);
}

function source(doc: Y.Doc, protectedRows = {}) {
  return { title: "Página", snapshot: Buffer.from(Y.encodeStateAsUpdate(doc)), protectedRows };
}

test("page projection uses stable IDs and exports only authorized references and selected body text", async () => {
  const pageId = randomUUID();
  const shared = randomUUID();
  const privatePage = randomUUID();
  const [number, label, approved, date, sharedRef, privateRef, personalMember] = Array.from({ length: 7 }, randomUUID);
  const doc = new Y.Doc();
  const pageProperties = doc.getMap<Y.Map<string>>(pagePropertiesRoot);
  const add = (id: string, kind: PageProperty["kind"], value: string) =>
    pageProperties.set(id, new Y.Map<string>(Object.entries({ label: "Mesmo rótulo", kind, value, mode: "normal" })));
  add(number, "number", "0");
  add(label, "text", "Antes");
  add(approved, "checkbox", "true");
  add(date, "date", "2026-12-18");
  add(sharedRef, "page", shared);
  add(privateRef, "page", privatePage);
  add(personalMember, "member", randomUUID());
  const paragraph = new Y.XmlElement("paragraph");

  const fold = new Y.XmlElement("fold");
  doc.getXmlFragment("default").push([paragraph, fold]);
  paragraph.push([new Y.XmlText("Texto compartilhado")]);
  fold.push([new Y.XmlText("Texto de conteúdo aninhado")]);

  const ctx = fixture(new Map([[pageId, source(doc)], [shared, source(doc)]]));
  const input = { scope: "page", pageId } as const;
  const catalog = await createAutomationProjection(ctx, input, undefined, []);
  assert.ok(catalog?.properties.some(property => property.id === number && property.kind === "number"));
  assert.deepEqual(catalog?.values, {});
  const data = await createAutomationProjection(ctx, input, undefined, [
    number, label, approved, date, sharedRef, privateRef, personalMember, "pageText", "organizationId",
  ]);
  assert.deepEqual(data?.values, {
    [number]: 0, [label]: "Antes", [approved]: true, [date]: "2026-12-18",
    [sharedRef]: shared, pageText: "Texto compartilhado", organizationId,
  });
  pageProperties.get(label)!.set("label", "Novo rótulo");
  pageProperties.get(label)!.set("value", "Depois");
  const after = await createAutomationProjection(ctx, input, source(doc), [label]);
  assert.deepEqual(after?.values, { [label]: "Depois" });
  assert.ok(after?.properties.some(property => property.id === label && property.label === "Novo rótulo"));
  assert.equal(await createAutomationProjection(ctx, { scope: "page", pageId: privatePage }), null);
  doc.destroy();
});

test("database projection computes typed formula and rollup from shared rows, with ACL-safe reference data", async () => {
  const pageId = randomUUID();
  const target = randomUUID();
  const origin = randomUUID();
  const publicRow = randomUUID();
  const privateRow = randomUUID();
  const joinedRow = randomUUID();
  const protectedContribution = randomUUID();
  const [quantity, rollup, relation, formula, hiddenRelation, duration, checkbox] = Array.from({ length: 7 }, randomUUID);
  const doc = new Y.Doc();
  attach(doc, target, {
    title: "Pedidos",
    fields: [
      { id: quantity, rank: 0, label: "Valor", spec: { kind: "number" } },
      { id: rollup, rank: 1, label: "Itens", spec: { kind: "rollup", collectionId: origin, relationId: relation, operation: "count" } },
      { id: formula, rank: 2, label: "Resultado", spec: { kind: "formula", left: quantity, right: rollup, operator: "*" } },
      { id: hiddenRelation, rank: 3, label: "Restrita", spec: { kind: "relation", collectionId: relationAddress(randomUUID(), origin) } },
      { id: duration, rank: 4, label: "Dias", spec: { kind: "duration" } },
      { id: checkbox, rank: 5, label: "Aprovado", spec: { kind: "checkbox" } },
    ],
    rows: [
      { id: privateRow, name: "Protegido", rank: 0, status: "todo", cells: {} },
      { id: publicRow, name: "Pedido", rank: 1, status: "doing", period: "2026-12-18/2026-12-20", location: "0,10",
        cells: { [quantity]: "12.5", [hiddenRelation]: joinedRow, [checkbox]: "false" } },
    ],
  });
  attach(doc, origin, {
    title: "Itens",
    fields: [{ id: relation, rank: 0, label: "Pedido", spec: { kind: "relation", collectionId: target } }],
    rows: [
      { id: joinedRow, name: "Compartilhado", rank: 0, status: "done", cells: { [relation]: publicRow } },
      { id: protectedContribution, name: "Protegido", rank: 1, status: "done", cells: { [relation]: publicRow } },
    ],
  });
  childMap(collectionStore(doc).get(target), "rows")?.get(privateRow)?.set("protectedRoomId", randomUUID());
  const ctx = fixture(new Map([[pageId, source(doc, {
    [target + "/" + privateRow]: randomUUID(),
    [origin + "/" + protectedContribution]: randomUUID(),
  })]]));
  const projection = await createAutomationProjection(ctx, {
    scope: "database", pageId, databaseId: target, sampleRecord: true,
  }, undefined, [quantity, rollup, formula, hiddenRelation, duration, checkbox, "recordPeriod", "recordLocation"]);
  assert.equal(projection?.recordId, publicRow);
  assert.deepEqual(projection?.records, [{ id: publicRow, label: "Pedido" }]);
  assert.deepEqual(automationPayloadData(projection), {
    [quantity]: 12.5, [rollup]: 1, [formula]: 12.5, [duration]: 3, [checkbox]: false,
    recordPeriod: { start: "2026-12-18", end: "2026-12-20" },
    recordLocation: { latitude: 0, longitude: 10 },
  });
  const relationProjection = await createAutomationProjection(ctx, {
    scope: "database", pageId, databaseId: origin, recordId: joinedRow, referenceOptions: true,
  }, undefined, [relation]);
  assert.deepEqual(relationProjection?.values, { [relation]: publicRow });
  assert.deepEqual(relationProjection?.properties.find(prop => prop.id === relation)?.options, [{ value: publicRow, label: "Pedido" }]);
  assert.deepEqual(automationPayloadData(relationProjection), {
    [relation]: { id: publicRow, pageId, databaseId: target, label: "Pedido" },
  });
  doc.destroy();
});

test("full rich content preserves authored layout and formatting without exporting reference or embed sources", () => {
  const doc = new Y.Doc();
  const heading = new Y.XmlElement("heading");
  const paragraph = new Y.XmlElement("paragraph");
  const fold = new Y.XmlElement("pageFold");
  const image = new Y.XmlElement("pageImage");
  const reference = new Y.XmlElement("roomReference");
  const embed = new Y.XmlElement("htmlEmbed");
  doc.getXmlFragment("default").push([heading, paragraph, fold, image, reference, embed]);
  (heading as unknown as Y.XmlElement<{ level: number }>).setAttribute("level", 2);
  heading.push([new Y.XmlText("Título")]);
  const text = new Y.XmlText();
  paragraph.push([text, new Y.XmlElement("hardBreak"), new Y.XmlText("Continua")]);
  text.insert(0, "Olá  mundo", { italic: {}, link: { href: "https://example.test?token=SECRET" } });
  const nested = new Y.XmlElement("paragraph");
  fold.push([nested]);
  nested.push([new Y.XmlText("Texto da seção recolhível")]);
  image.setAttribute("alt", "Foto de capa");
  image.setAttribute("src", "data:image/png;base64,IMAGEM_RESERVADA");
  reference.setAttribute("roomId", randomUUID());
  embed.setAttribute("code", "<p>Segredo incorporado</p>");
  embed.setAttribute("prompt", "Configuração interna");
  const content = automationContent(source(doc).snapshot);
  assert.deepEqual(content, {
    text: "Título\nOlá  mundo\nContinua\nTexto da seção recolhível\nFoto de capa",
    blocks: [
      { type: "heading", attrs: { level: 2 }, blocks: [{ type: "text", text: "Título" }] },
      { type: "paragraph", blocks: [
        { type: "text", text: "Olá  mundo", marks: ["italic"] },
        { type: "hardBreak" },
        { type: "text", text: "Continua" },
      ] },
      { type: "pageFold", blocks: [
        { type: "paragraph", blocks: [{ type: "text", text: "Texto da seção recolhível" }] },
      ] },
      { type: "pageImage", attrs: { alt: "Foto de capa" } },
    ],
  });
  assert.deepEqual(automationContent(null), { text: "", blocks: [] });
  assert.deepEqual(automationContent(Buffer.from([0, 0])), { text: "", blocks: [] });
  assert.equal(automationContent(Buffer.from("invalid snapshot")), null);
  doc.destroy();
});
