// Cognito OAuth2 implicit flow (Hosted UI)
// Config is baked in at build time via VITE_ env vars.

const COGNITO_DOMAIN = import.meta.env.VITE_COGNITO_DOMAIN || '';
const CLIENT_ID = import.meta.env.VITE_USER_POOL_CLIENT_ID || '';
const REDIRECT_URI = `${window.location.origin}/callback`;

export function getLoginUrl(): string {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'token',
    scope: 'openid email profile',
    redirect_uri: REDIRECT_URI,
  });
  return `https://${COGNITO_DOMAIN}/login?${params}`;
}

export function getLogoutUrl(): string {
  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    logout_uri: window.location.origin + '/',
  });
  return `https://${COGNITO_DOMAIN}/logout?${params}`;
}

/** Parse tokens from the URL hash after Cognito redirect */
export function parseTokensFromHash(): { idToken: string; accessToken: string; expiresIn: number } | null {
  const hash = window.location.hash.substring(1);
  if (!hash) return null;
  const params = new URLSearchParams(hash);
  const idToken = params.get('id_token');
  const accessToken = params.get('access_token');
  const expiresIn = parseInt(params.get('expires_in') || '0', 10);
  if (!idToken || !accessToken) return null;
  return { idToken, accessToken, expiresIn };
}

const ID_TOKEN_KEY = 'rbm_id_token';
const EXPIRY_KEY = 'rbm_token_expiry';

export function saveTokens(idToken: string, expiresIn: number) {
  sessionStorage.setItem(ID_TOKEN_KEY, idToken);
  sessionStorage.setItem(EXPIRY_KEY, String(Date.now() + expiresIn * 1000));
}

/** Returns the ID token for API Gateway Cognito authorizer */
export function getToken(): string | null {
  const expiry = sessionStorage.getItem(EXPIRY_KEY);
  if (expiry && Date.now() > parseInt(expiry, 10)) {
    clearToken();
    return null;
  }
  return sessionStorage.getItem(ID_TOKEN_KEY);
}

export function clearToken() {
  sessionStorage.removeItem(ID_TOKEN_KEY);
  sessionStorage.removeItem(EXPIRY_KEY);
}

export function isAuthenticated(): boolean {
  return !!getToken();
}
