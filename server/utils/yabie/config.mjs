// Backstage's public config tells us client id, scope and API base — nothing is hard-coded here.
export const YABIE_CONFIG_URL = 'https://backstage.yabie.com/config.json'
export const YABIE_REDIRECT_URI = 'https://backstage.yabie.com/oauth/wso2'

/** @returns {Promise<{ clientId: string, scope: string, tokenUrl: string, authorizeUrl: string, redirectUri: string, apiBase: string }>} */
export const loadYabieConfig = async (fetchImpl = fetch) => {
  const response = await fetchImpl(YABIE_CONFIG_URL, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(`Kunde inte läsa Backstages config.json (${response.status}).`)
  const env = (await response.json())?.env ?? {}
  if (!env.WSO2_CLIENT_ID) throw new Error('config.json saknar WSO2_CLIENT_ID – Yabie kan ha ändrat formatet.')

  const authority = String(env.WSO2_AUTHORITY || 'https://idp-mgt.yabie.com/oauth2/token/').replace(/\/$/, '')
  return {
    clientId: String(env.WSO2_CLIENT_ID),
    scope: String(env.WSO2_SCOPE || 'openid'),
    tokenUrl: authority,
    authorizeUrl: authority.replace(/\/token$/, '/authorize'),
    redirectUri: YABIE_REDIRECT_URI,
    apiBase: `${String(env.BASE_URL || 'https://api.yabie.com').replace(/\/$/, '')}/api`
  }
}
