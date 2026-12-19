import { useState } from "react";
import type { FeatureContext } from "../../feature-contract";
import type { Room, Kind } from "./model";
export function circles(c: FeatureContext) {
  return c.structure.nodes.filter(
    (n) => n.kind === "CIRCLE" && !n.pathRedacted,
  );
}
export function possibleParents(
  rooms: Room[],
  kind: Kind,
  personal: boolean,
  current?: string,
) {
  const excluded = new Set([current]);
  let count = 0;
  while (count !== excluded.size) {
    count = excluded.size;
    for (const r of rooms)
      if (r.parentId && excluded.has(r.parentId)) excluded.add(r.id);
  }
  return rooms.filter(
    (r) => !r.forum && r.kind === kind && !!r.personal === personal && !excluded.has(r.id),
  );
}
export function Placement({
  c,
  rooms,
  kind,
  personal,
  parentId,
  circleId,
  current,
  allowedCircles,
}: {
  c: FeatureContext;
  rooms: Room[];
  kind: Kind;
  personal: boolean;
  parentId?: string | null;
  circleId?: string | null;
  current?: string;
  allowedCircles?: string[];
}) {
  const available = circles(c).filter(
    (n) => !allowedCircles || allowedCircles.includes(n.entityId),
  );
  const [chosen, choose] = useState(circleId ?? "");
  const selected =
    allowedCircles && !available.some((n) => n.entityId === chosen)
      ? (available[0]?.entityId ?? "")
      : chosen;
  const parents = possibleParents(rooms, kind, personal, current).filter(
    (r) => !allowedCircles || r.circleId === selected,
  );
  return (
    <>
      {kind !== "board" && !!parents.length && (
        <label>
          Dentro de
          <select
            key={allowedCircles ? selected : "all"}
            name="parentId"
            defaultValue={
              parents.some((r) => r.id === parentId) ? (parentId ?? "") : ""
            }
          >
            <option value="">Nível principal</option>
            {parents.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {!personal && (!allowedCircles || available.length > 0) && (
        <label>
          Círculo
          <select
            name="circleId"
            value={selected}
            required={!!allowedCircles}
            onChange={(e) => choose(e.target.value)}
          >
            {!allowedCircles && <option value="">Sem vínculo</option>}
            {available.map((n) => (
              <option key={n.entityId} value={n.entityId}>
                {n.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {!!allowedCircles?.length && (
        <p>
          Seu papel permite criar canais apenas nos círculos disponíveis aqui.
        </p>
      )}
      <p>
        {personal
          ? "Só você pode abrir este conteúdo nesta organização."
          : "Visível para todos os membros internos da organização. O vínculo com um círculo ajuda a encontrar o conteúdo."}
      </p>
    </>
  );
}
