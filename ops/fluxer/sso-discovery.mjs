// Do not expose a standalone password prompt when the provider is disabled.
export function supportsOrgMapLogin(discovery, client) {
  return discovery?.sso?.enabled === true &&
    discovery.sso.redirect_uri === client + "/auth/sso/callback";
}
