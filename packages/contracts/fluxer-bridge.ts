// Copied verbatim into the isolated Fluxer build. No dependencies or application state.
// The same field checks define the wire types and validate untrusted postMessage data.
type Check<T = unknown> = (value: unknown) => value is T;
type Fields = Record<string, Check>;
type Checked<T> = T extends Check<infer V> ? V : never;
type Payload<F extends Fields> = {
  [K in keyof F as undefined extends Checked<F[K]> ? never : K]: Checked<F[K]>;
} & {
  [K in keyof F as undefined extends Checked<F[K]> ? K : never]?: Checked<F[K]>;
};
type Messages<M extends Record<string, Fields>> = {
  [K in keyof M]: { type: K } & Payload<M[K]>;
}[keyof M];

const record = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const fields = <F extends Fields>(checks: F) =>
  (v: unknown): v is Payload<F> =>
    record(v) && Object.entries(checks).every(([key, check]) => check(v[key]));
const optional = <T>(check: Check<T>) =>
  (v: unknown): v is T | undefined => v === undefined || check(v);
const oneOf = <const T extends readonly (string | number)[]>(...values: T) =>
  (v: unknown): v is T[number] => values.some((value) => value === v);
const text = (v: unknown): v is string => typeof v === "string";
const bool = (v: unknown): v is boolean => typeof v === "boolean";
const matches = (pattern: RegExp) => (v: unknown): v is string => text(v) && pattern.test(v);
const uuid = matches(/^[a-f0-9-]{36}$/i);
const snowflake = matches(/^[1-9]\d{15,19}$/);
const decisionId = matches(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
const decisionSource = matches(/^\/channels\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}(?:\?fluxerMessage=[1-9]\d{15,19})?$/i);
const decisionNativePath = matches(/^\/channels\/[1-9]\d{15,19}\/[1-9]\d{15,19}(?:\/[1-9]\d{15,19})?$/);
const digest = matches(/^[a-f0-9]{64}$/);
const bits = matches(/^\d+$/);
const overwrite = fields({ id: snowflake, type: oneOf(0, 1), allow: bits, deny: bits });
const overwrites = (v: unknown): v is Checked<typeof overwrite>[] =>
  Array.isArray(v) && v.length <= 100 && v.every(overwrite);
const colors = (v: unknown): v is Record<string, string> =>
  record(v) && Object.values(v).every(text);

const channelKind = oneOf(0, 2, 5, 13, 15, 16, 998);
const kinds = (value: unknown): value is number[] =>
  Array.isArray(value) && value.length <= 7 && value.every(channelKind);
const coordinate = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 65536;
const shell = {
  "orgmap:navigation": { creation: oneOf("none", "space", "channel"), menuOpen: bool, compact: optional(bool) },
  "orgmap:channel-command": {
    action: oneOf("favorite", "favorite-options", "notifications", "focus-menu"), request: optional(uuid),
  },
  "orgmap:space-dialog": {
    request: uuid, action: oneOf("accept", "cancel", "submit"), requestId: optional(uuid),
    space: optional(fields({ type: channelKind, name: text, url: optional(text), isPrivate: optional(bool) })),
  },
  "orgmap:close-tools": {},
  "orgmap:restore-editor": {},
  "orgmap:toggle-right": {},
  "orgmap:switch-account": { previous: digest },
  "orgmap:room": {
    nativePath: text, roomPath: optional(text),
    deliberationLabel: optional(text), deliberationOrganization: optional(decisionId),
  },
  "orgmap:deliberation-panel": { open: bool },
  "orgmap:restore-deliberation-focus": {},
  "orgmap:switch": { direct: bool, fallback: optional(text) },
  "orgmap:theme": { mode: oneOf("light", "dark"), locale: text, colors },
  "orgmap:document": { active: bool },
  "orgmap:navigate": { path: text },
  "orgmap:resource": { request: uuid, id: optional(uuid), kind: optional(text), title: optional(text) },
  "orgmap:space-create": {
    requestId: uuid, guildId: snowflake,
    space: fields({ type: oneOf(0, 2, 5, 15, 16, 998), name: text, url: optional(text), isPrivate: optional(bool) }),
  },
  "orgmap:channel-create": {
    operationId: matches(/^[a-f0-9-]{36}$/), guildId: snowflake,
    draft: fields({
      type: oneOf(0), name: matches(/^[a-z0-9][a-z0-9_-]{0,99}$/),
      parent_id: (v: unknown): v is string | null => v === null || snowflake(v),
      permission_overwrites: overwrites,
    }),
  },
};
const client = {
  "orgmap:mobile-tools": { compact: bool, list: optional(bool) },
  "orgmap:navigation-ready": { enabled: bool },
  "orgmap:action": {
    action: oneOf("menu", "direct", "channels", "create"), x: coordinate, y: coordinate,
    favorite: optional(bool), notifications: optional(bool), request: optional(uuid),
  },
  "orgmap:ready": {},
  "orgmap:resume": {},
  "orgmap:viewer": { value: (v: unknown): v is string =>
    digest(v) || v === "login" || v === "checking" || v === "unavailable" },
  "orgmap:location": { path: text, threadId: optional(snowflake), parentPath: optional(text) },
  "orgmap:section": { direct: bool },
  "orgmap:open-deliberation": { id: decisionId, organization: decisionId, nativePath: decisionNativePath },
  "orgmap:deliberation-draft": { href: decisionSource },
  "orgmap:governance-draft": { kind: oneOf("tensions", "proposals"), href: optional(text) },
  "orgmap:pick": { guildId: snowflake, request: uuid },
  "orgmap:open-space-modal": {
    guildId: snowflake, request: optional(uuid), allowed: optional(kinds),
    category: optional(text), ageNote: optional(text), name: optional(text),
    channelType: optional(channelKind), isPrivate: optional(bool),
  },
  "orgmap:painted": { value: digest },
  "orgmap:space-result": { requestId: uuid, ok: bool, channelId: optional(snowflake), error: optional(text) },
  "orgmap:channel-result": { operationId: uuid, refused: bool },
  "orgmap:right": { kind: oneOf("thread", "activity", "members", "none"), open: bool },
  "orgmap:layout": { left: (v: unknown): v is number =>
    typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 640 },
  "orgmap:open-board": { boardId: uuid },
  "orgmap:open-channel-page": { pageId: uuid },
};

export type ShellMessage = Messages<typeof shell>;
export type FluxerMessage = Messages<typeof client>;

function receiver<M extends Record<string, Fields>>(schema: M) {
  return (event: MessageEvent<unknown>, source: Window | null | undefined, origin: string) => {
    if (!source || event.source !== source || !origin || event.origin !== origin) return;
    const data = event.data;
    if (record(data) && text(data.type) && Object.hasOwn(schema, data.type) &&
        fields(schema[data.type]!)(data)) return data as Messages<M>;
    return undefined;
  };
}
export const fromFluxer = receiver(client);
export const fromOrgMap = receiver(shell);

export function toFluxer(target: Window | null | undefined, message: ShellMessage, origin: string) {
  target?.postMessage(message, origin);
}
export function toOrgMap(message: FluxerMessage, origin: string) {
  window.parent.postMessage(message, origin);
}
