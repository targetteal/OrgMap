// Keep the authenticated frame on Fluxer's normal gateway and route guards.
export function patchConversationStart(amend, standalone) {
  const bootstrap = "fluxer_app/src/app/AppBootstrap.tsx";
  const bootRead = "const bootStateRead = startBootStateRead(SessionManager.currentAccount);";
  amend(bootstrap, bootRead, `// Warm the same codec the gateway will use while the authenticated app loads.
	if (!${standalone} && SessionManager.currentAccount !== null && location.pathname.startsWith('/channels/')) {
		void loadLazyModule(() => import('@app/features/platform/utils/LibFluxcore'))
			.then(({ensureLibfluxcoreReady}) => ensureLibfluxcoreReady())
			.catch((error: unknown) => logger.debug('Gateway codec early warmup failed; the gateway will retry', error));
	}
	${bootRead}`);

  amend(bootstrap, "preloadAfterMount: () => QuickSwitcher.preloadModal(),", `preloadAfterMount: () => {
			// The quick switcher still loads on demand when opened.
			if (${standalone}) {
				QuickSwitcher.preloadModal();
			} else if (typeof window.requestIdleCallback === 'function') {
				window.requestIdleCallback(() => QuickSwitcher.preloadModal(), {timeout: 1000});
			} else {
				window.setTimeout(() => QuickSwitcher.preloadModal(), 0);
			}
		},`);

  const connection = "fluxer_app/src/features/gateway/transport/PooledGatewayConnection.ts";
  const clientInfo = "import {getGatewayClientProperties} from '@app/features/platform/utils/ClientInfo';";
  amend(connection, clientInfo, `${clientInfo}
import {ensureLibfluxcoreReady} from '@app/features/platform/utils/LibFluxcore';`);
  const properties = "let properties: GatewaySocketProperties;";
  amend(connection, properties, `// The authenticated foreground session can warm the codec alongside client metadata.
			if (!${standalone} && accountKey !== null && SessionManager.currentAccountKey === accountKey) {
				void ensureLibfluxcoreReady().catch((error: unknown) => {
					logger.debug('Gateway codec early warmup failed; the gateway will retry', error);
				});
			}
			${properties}`);

  const media = "fluxer_app/src/features/voice/components/MediaDeviceStartupPreloadManager.ts";
  const load = `		void loadLazyModule(() => import('@app/features/voice/utils/MediaDeviceStartupPreload'))
			.then(({startMediaDeviceStartupPreload}) => {
				if (disposed) return;
				stopPreload = startMediaDeviceStartupPreload();
			})
			.catch((error) => {
				logger.warn('Failed to load media device startup preload', {error});
			});`;
  amend(media, load, `		const preload = () => {
			if (disposed) return;
${load.split("\n").map((line) => "\t" + line).join("\n")}
		};
		// Voice actions initialize devices on demand, independently of this speculative work.
		let cancelPreload: (() => void) | undefined;
		if (${standalone}) {
			preload();
		} else if (typeof window.requestIdleCallback === 'function') {
			const id = window.requestIdleCallback(preload, {timeout: 1000});
			cancelPreload = () => window.cancelIdleCallback(id);
		} else {
			const id = window.setTimeout(preload, 0);
			cancelPreload = () => window.clearTimeout(id);
		}`);
  amend(media, "disposed = true;\n\t\t\tstopPreload?.();",
    "disposed = true;\n\t\t\tcancelPreload?.();\n\t\t\tstopPreload?.();");
}
