// Keep Fluxer's normal setup order outside the signed-out OrgMap iframe.
export function patchEmbeddedBoot(amend, standalone) {
  const bootstrap = "fluxer_app/src/app/AppBootstrap.tsx";
  const afterLogin = "async function loadSignedInAppAfterLogin(): Promise<ComponentType> {";
  amend(bootstrap, afterLogin, `function loadMessagingAndVoice() {
	return Promise.all([
		loadLazyModule(() => import('@app/features/messaging/utils/markdown/EmojiProviderSetup')),
		loadLazyModule(() => import('@app/features/app/domain_migration/DomainMigrationDeviceRemap')),
	]);
}

async function loadSignedInAppAfterLogin(embeddedAuth: boolean): Promise<ComponentType> {`);
  amend(bootstrap,
    "const {App, initialize, preloadAfterMount} = await loadSignedInApp();",
    `const [{App, initialize, preloadAfterMount}] = await Promise.all([
		loadSignedInApp(),
		embeddedAuth
			? loadMessagingAndVoice().then(async ([{initializeEmojiParser}, {installMigratedDeviceRemap}]) => {
					await installMigratedDeviceRemap();
					initializeEmojiParser();
				})
			: null,
	]);`);

  const signedOut = "const signedOut = SessionManager.currentAccount === null && !isAccountHandoffArrival(window.location.pathname);";
  amend(bootstrap, signedOut, `${signedOut}
	const {pathname} = window.location;
	// Recovery and link routes may make HTTP requests during first-screen preparation.
	const embeddedAuth = signedOut && !${standalone} && (
		pathname === '/' || pathname === '/app' || pathname === '/login' ||
		pathname === '/auth/sso/callback' || pathname.startsWith('/channels/')
	);`);
  amend(bootstrap,
    `loadLazyModule(() => import('@app/features/messaging/utils/markdown/EmojiProviderSetup')),
				loadLazyModule(() => import('@app/features/app/domain_migration/DomainMigrationDeviceRemap')),`,
    "embeddedAuth ? null : loadMessagingAndVoice(),");
  amend(bootstrap,
    `async ([{setupHttp}, {default: CaptchaInterceptor}, {initializeEmojiParser}, {installMigratedDeviceRemap}]) => {
				CaptchaInterceptor.setI18n(reactiveI18n);
				await installMigratedDeviceRemap();
				return {setupHttp, initializeEmojiParser};
			},`,
    `async ([{setupHttp}, {default: CaptchaInterceptor}, messagingAndVoice]) => {
				CaptchaInterceptor.setI18n(reactiveI18n);
				await messagingAndVoice?.[1].installMigratedDeviceRemap();
				return {setupHttp, initializeEmojiParser: messagingAndVoice?.[0].initializeEmojiParser};
			},`);
  amend(bootstrap,
    "const preparedForMount = Promise.all([storageReady, i18nReady, infrastructure]).then(",
    `// The browser runtime and login route can warm up while the HTTP and captcha modules load.
	const embeddedFirstScreen = embeddedAuth
		? storageReady.then(() => Promise.all([
				activateSignedOutDocumentInstance(),
				i18nReady.then(prepareSignedOutFirstScreen),
			]))
		: null;
	const preparedForMount = Promise.all([storageReady, i18nReady, infrastructure, embeddedFirstScreen]).then(`);
  amend(bootstrap,
    `if (signedOut) {
				await Promise.all([activateSignedOutDocumentInstance(), prepareSignedOutFirstScreen()]);`,
    `if (signedOut && !embeddedAuth) {
				await Promise.all([activateSignedOutDocumentInstance(), prepareSignedOutFirstScreen()]);`);
  amend(bootstrap, "} else if (SessionManager.currentAccount === null) {",
    "} else if (!signedOut && SessionManager.currentAccount === null) {");
  amend(bootstrap, "initializeEmojiParser();\n\t\t},", "initializeEmojiParser?.();\n\t\t},");
  amend(bootstrap, "loadApp={loadSignedInAppAfterLogin}",
    "loadApp={() => loadSignedInAppAfterLogin(embeddedAuth)}");
}
