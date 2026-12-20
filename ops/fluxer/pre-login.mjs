const bootstrap = "fluxer_app/src/app/AppBootstrap.tsx";
const authRoutes = "fluxer_app/src/app/router/routes/AuthRoutes.tsx";
const instanceStore = "fluxer_app/src/features/app/state/InstanceSnapshotStore.ts";
const rspack = "fluxer_app/rspack.config.mjs";

// Serialized into the HTML by the pinned upstream's preload plugin.
function preloadOrgMapLogin(preloads) {
  try {
    const { origin, pathname, search, hash } = window.location;
    const channelPath = /^\/channels\/(?:@me|[1-9]\d{15,19})(?:\/[1-9]\d{15,19})?(?:\/(?:threads\/)?[1-9]\d{15,19})?$/;
    if (window.parent === window || window.__ORGMAP_FLUXER_CONFIG__?.client !== origin ||
        !/^orgmap-guild-[1-9]\d{15,19}$/.test(window.name) || hash ||
        (search && !(pathname === "/login" && search === "?sso=1")) ||
        !(pathname === "/app" || pathname === "/login" || channelPath.test(pathname)) ||
        navigator.connection?.saveData || localStorage.getItem("fluxer:auth:active-account-key")) return;

    for (const { href, as, integrity } of preloads) {
      const url = new URL(href, origin);
      if (url.origin !== origin || !integrity) continue;
      const link = document.createElement("link");
      link.rel = "preload";
      link.as = as;
      link.href = url.href;
      link.crossOrigin = "anonymous";
      link.integrity = integrity;
      link.setAttribute("fetchpriority", "low");
      document.head.appendChild(link);
    }
  } catch {
    // The original route loader retries or surfaces its own error.
  }
}

export function patchPreLogin(amend, standalone) {
  for (const [file, module, group] of [
    [bootstrap, "@app/features/auth/flow/AuthFirstScreen", "orgmap-auth-first-screen"],
    [bootstrap, "@app/app/AuthRoot", "orgmap-auth-root"],
    [authRoutes, "@app/features/auth/components/pages/LoginPage", "orgmap-login"],
  ]) {
    amend(file, `import('${module}')`, `import(/* webpackChunkName: "${group}" */ '${module}')`);
  }

  amend(rspack, "function bootPreloadPlugin({withIntegrity}) {", `${preloadOrgMapLogin.toString()}\n\nfunction bootPreloadPlugin({withIntegrity}) {`);
  amend(rspack, "if (links === '' && signedInPreloadTags === '') {", String.raw`const loginPreloads = withIntegrity
							? collectFiles(['orgmap-auth-root', 'orgmap-auth-first-screen', 'orgmap-login'], new Set(bootFiles))
								.filter((file) => file.endsWith('.js') || file.endsWith('.css'))
								.map((file) => ({href: base + file, as: preloadType(file), integrity: integrity(file)}))
							: [];
						const loginPreloadData = JSON.stringify(loginPreloads).replaceAll('<', '\\u003c');
						const loginPreloadTag = loginPreloads.length === 0 ? '' :
							'<script data-cfasync="false" nonce="{{CSP_NONCE_PLACEHOLDER}}">(' +
							preloadOrgMapLogin.toString() + ')(' + loginPreloadData + ');</script>';
						if (links === '' && signedInPreloadTags === '' && loginPreloadTag === '') {`);
  amend(rspack, "${links}${signedInPreloadTags}</body>", "${links}${signedInPreloadTags}${loginPreloadTag}</body>");

  amend(instanceStore, "const now = Date.now();\n\t\tconst found = this.findBy((entry) => {\n\t\t\tconst age = now - entry.fetchedAt;", `const now = Date.now();
		const origin = browserDocumentOrigin();
		const matchesManagedDocument = origin !== null && !${standalone} &&
			(window.location.pathname === '/' || window.location.pathname === '/app' ||
				window.location.pathname === '/login' || window.location.pathname.startsWith('/channels/')) &&
			apiEndpoint === normalizeInstanceEndpoint(origin, InstanceEndpointKind.API);
		const found = this.findBy((entry) => {
			const age = now - entry.fetchedAt;`);
  amend(instanceStore, "return entry.snapshot.apiEndpoint === apiEndpoint && age >= 0 && age <= SNAPSHOT_CACHE_TTL_MS;", `if (entry.snapshot.apiEndpoint === apiEndpoint) {
				return age >= 0 && age <= SNAPSHOT_CACHE_TTL_MS;
			}
			// The migration probe can discover the public document just before auth
			// resolves the same origin, even when it advertised its API at /api.
			return matchesManagedDocument && age >= 0 && age <= 5_000 &&
				entry.snapshot.apiEndpoint === sameOriginApiEndpoint(origin) &&
				(entry.discoveryUrl === origin + '/.well-known/fluxer' ||
					entry.discoveryUrl === origin + '/api/.well-known/fluxer');`);
}
