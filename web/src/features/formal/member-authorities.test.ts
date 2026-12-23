import test from "node:test";
import assert from "node:assert/strict";
import { memberAuthorities } from "./member-authorities";

const refs = [
  { id: "position", kind: "POSITION", parentId: "sales", people: [{id:"ana"}] },
  { id: "sales", kind: "UNIT", parentId: "division", people: [{id:"bia"}] },
  { id: "role", kind: "ROLE", parentId: "product", people: [{id:"ana"}] },
  { id: "role2", kind:"ROLE", parentId:"product", people:[{id:"ana"}] },
] satisfies Parameters<typeof memberAuthorities>[2];
function policy(scopeId: string | null, subject: string) {
  return { scopeId, subject, kind:"AUTHORITY" as const, startsOn:null, endsOn:null };
}
const day = "2026-05-07";
test("local authorities follow each active seat, with no implicit inheritance or duplicate rows", () => {
  const rules = [policy(null, "Geral"), policy("sales","Carreira"), policy("role","Atendimento"),
    policy("product","Prioridades"), policy("division","Diretoria"), policy("committee","Recursos")];
  const results = memberAuthorities("ana", ["committee"], refs, rules, day);
  assert.deepEqual(results.map(r => r.subject), ["Atendimento","Carreira","Prioridades","Recursos","Geral"]);
  assert.deepEqual(memberAuthorities("bia", [], refs, rules, day).map(r => r.subject), ["Carreira","Geral"]);
  assert.deepEqual(memberAuthorities("ana", [], refs.slice(0,2), rules, day).map(r => r.subject), ["Carreira","Geral"]);
});
test("only effective authorities are shown, with both boundary days included", () => {
  const rule = policy("sales","Carreira");
  const result = memberAuthorities("ana", [], refs, [
    {...rule, endsOn:"2026-05-06"}, {...rule, startsOn:"2026-05-08"},
    {...rule, kind:"LINK"}, {...rule, startsOn:day, endsOn:day}
  ], day);
  assert.equal(result.length,1);
  assert.equal(result[0].startsOn,day);
});
