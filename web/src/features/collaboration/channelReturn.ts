export { channelReturn } from "../../../../packages/contracts/channel-link.js";

// Only the rail and plugin sharing this exact render context can exchange
// destinations. No account state or conversation IDs go into browser storage.
export const channelLocations = new WeakMap<object, (path?: string) => void>();
