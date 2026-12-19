import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { loadFluxerInstallation } from "./config.js";

// Optional local-dev adapter. Never serialize a private binding in Vite config.
export async function localFluxerHost(shell: string, env: NodeJS.ProcessEnv) {
  const file = env.ORGMAP_FLUXER_CONFIG;
  if (!file) return;
  const org = env.ORGMAP_FLUXER_ORG;
  const client = env.VITE_FLUXER_URL;
  if (
    !org ||
    !client ||
    !env.ORGMAP_FLUXER_CA ||
    shell !== env.VITE_FLUXER_SHELL
  )
    throw Error("FLUXER_INSTALLATION_INVALID");
  await loadFluxerInstallation(file, org, client);
  const plugin = pathToFileURL(resolve("ops/fluxer/qa-authorization.mjs")).href;
  // Read and validate the public CA and exact local origins before any supervisor work.
  const { qaAuthorization } = await import(plugin);
  qaAuthorization(env);
  return {
    privateFile: resolve(file),
    vite: `import {qaAuthorization} from ${JSON.stringify(plugin)};\nexport default {plugins:[qaAuthorization()], ...`,
  };
}
