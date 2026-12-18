import { randomBytes } from 'crypto';
import { ShopierApiClient, ShopierApiConfig } from './api';
import {
  createShopierApiError,
  ShopierApiRequestError,
  ShopierError,
  ShopierFetchUnavailableError,
  ValidationError,
} from './errors';
import { safeJsonParse } from './utils';

export const DEFAULT_OAUTH_AUTHORIZE_URL = 'https://shopier.com/m/login.php';
export const DEFAULT_OAUTH_TOKEN_URL = 'https://api.shopier.com:8443/v1/oauth2/token';
export const DEFAULT_OAUTH_REVOKE_URL = 'https://api.shopier.com:8443/v1/oauth2/revoke';
export const DEFAULT_OAUTH_TIMEOUT_MS = 15000;
export const MIN_OAUTH_STATE_LENGTH = 8;

export const SHOPIER_OAUTH_SCOPES = [
  'orders:read',
  'orders:write',
  'products:read',
  'products:write',
  'shippings:read',
  'shippings:write',
  'discounts:read',
  'discounts:write',
  'payouts:read',
  'refunds:read',
  'refunds:write',
  'shop:read',
  'shop:write',
] as const;

export type ShopierOAuthScope = (typeof SHOPIER_OAUTH_SCOPES)[number];

export interface ShopierOAuthConfig {
  clientId: string;
  clientSecret: string;
  redirectUri?: string;
  authorizeUrl?: string;
  tokenUrl?: string;
  revokeUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface BuildOAuthAuthorizeUrlOptions {
  clientId?: string;
  redirectUri?: string;
  state?: string;
  scopes?: ReadonlyArray<ShopierOAuthScope | string>;
  authorizeUrl?: string;
}

export interface OAuthAuthorizeUrlResult {
  url: string;
  state: string;
}

export interface ShopierOAuthTokenResult {
  accessToken: string;
  tokenType: string;
  expiresIn?: number;
  expiresAt?: string;
  refreshToken?: string;
  scopes: string[];
  raw: Record<string, unknown>;
}

/**
 * Generates a cryptographically strong random OAuth `state` value (>= 8 characters).
 */
export function generateOAuthState(bytes = 16): string {
  if (!Number.isInteger(bytes) || bytes < 4) {
    throw new ValidationError('bytes must be an integer >= 4', { field: 'bytes' });
  }

  return randomBytes(bytes).toString('hex');
}

/**
 * Builds a Shopier OAuth 2.0 Authorization Code URL (`https://shopier.com/m/login.php`).
 */
export function buildShopierOAuthUrl(options: BuildOAuthAuthorizeUrlOptions): OAuthAuthorizeUrlResult {
  const clientId = requiredText(options.clientId, 'clientId');
  const redirectUri = requiredText(options.redirectUri, 'redirectUri');
  const state = options.state !== undefined ? options.state.trim() : generateOAuthState();

  if (state.length < MIN_OAUTH_STATE_LENGTH) {
    throw new ValidationError(`OAuth state must be at least ${MIN_OAUTH_STATE_LENGTH} characters`, {
      field: 'state',
    });
  }

  const baseUrl = options.authorizeUrl ?? DEFAULT_OAUTH_AUTHORIZE_URL;
  const url = new URL(baseUrl);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('state', state);

  if (options.scopes && options.scopes.length > 0) {
    url.searchParams.set('scope', options.scopes.join(' '));
  }

  return {
    url: url.toString(),
    state,
  };
}

/**
 * OAuth 2.0 client for Shopier App Store applications.
 *
 * Notes from the live Shopier OAuth 2.0 specification:
 * - Authorization codes expire in 10 minutes.
 * - Token & revoke endpoints run on port `8443` (`https://api.shopier.com:8443/v1/oauth2/...`).
 * - Access tokens expire in 3 days (`259200` seconds).
 * - Refresh tokens are single-use: every `refreshToken()` call returns a new access token
 *   and a new refresh token, invalidating the previous refresh token.
 */
export class ShopierOAuthClient {
  readonly clientId: string;
  readonly redirectUri?: string;
  readonly authorizeUrl: string;
  readonly tokenUrl: string;
  readonly revokeUrl: string;
  readonly timeoutMs: number;

  private readonly clientSecret: string;
  private readonly fetcher?: typeof fetch;

  constructor(config: ShopierOAuthConfig) {
    this.clientId = requiredText(config.clientId, 'clientId');
    this.clientSecret = requiredText(config.clientSecret, 'clientSecret');
    this.redirectUri = config.redirectUri?.trim() || undefined;
    this.authorizeUrl = config.authorizeUrl ?? DEFAULT_OAUTH_AUTHORIZE_URL;
    this.tokenUrl = config.tokenUrl ?? DEFAULT_OAUTH_TOKEN_URL;
    this.revokeUrl = config.revokeUrl ?? DEFAULT_OAUTH_REVOKE_URL;
    this.fetcher = config.fetch ?? globalThis.fetch;
    this.timeoutMs = config.timeoutMs ?? DEFAULT_OAUTH_TIMEOUT_MS;
  }

  buildAuthorizationUrl(
    options: Omit<BuildOAuthAuthorizeUrlOptions, 'clientId' | 'authorizeUrl'> = {}
  ): OAuthAuthorizeUrlResult {
    return buildShopierOAuthUrl({
      clientId: this.clientId,
      redirectUri: options.redirectUri ?? this.redirectUri,
      state: options.state,
      scopes: options.scopes,
      authorizeUrl: this.authorizeUrl,
    });
  }

  async exchangeCode(
    code: string,
    options: { redirectUri?: string; signal?: AbortSignal } = {}
  ): Promise<ShopierOAuthTokenResult> {
    const resolvedCode = requiredText(code, 'code');
    const redirectUri = requiredText(options.redirectUri ?? this.redirectUri, 'redirectUri');

    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: resolvedCode,
      client_id: this.clientId,
      client_secret: this.clientSecret,
      redirect_uri: redirectUri,
    });

    const raw = await this.postForm(this.tokenUrl, body, options.signal);
    return normalizeTokenResponse(raw);
  }

  async refreshToken(
    refreshToken: string,
    options: { signal?: AbortSignal } = {}
  ): Promise<ShopierOAuthTokenResult> {
    const resolvedRefreshToken = requiredText(refreshToken, 'refreshToken');

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: resolvedRefreshToken,
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });

    const raw = await this.postForm(this.tokenUrl, body, options.signal);
    return normalizeTokenResponse(raw);
  }

  async revokeToken(
    token: string,
    options: { tokenTypeHint?: 'access_token' | 'refresh_token'; signal?: AbortSignal } = {}
  ): Promise<void> {
    const resolvedToken = requiredText(token, 'token');
    const body = new URLSearchParams({
      token: resolvedToken,
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });

    if (options.tokenTypeHint) {
      body.set('token_type_hint', options.tokenTypeHint);
    }

    await this.postForm(this.revokeUrl, body, options.signal);
  }

  createApiClient(
    accessToken: string,
    options: Omit<ShopierApiConfig, 'accessToken' | 'pat' | 'personalAccessToken'> = {}
  ): ShopierApiClient {
    return new ShopierApiClient({
      ...options,
      accessToken: requiredText(accessToken, 'accessToken'),
      fetch: options.fetch ?? this.fetcher,
    });
  }

  private async postForm(
    url: string,
    form: URLSearchParams,
    externalSignal?: AbortSignal
  ): Promise<Record<string, unknown>> {
    if (!this.fetcher) {
      throw new ShopierFetchUnavailableError(undefined, { runtime: 'fetch_missing' });
    }

    const { signal, cleanup } = createRequestSignal(this.timeoutMs, externalSignal);

    try {
      const response = await this.fetcher(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: form.toString(),
        signal,
      });

      const responseBody = await readBody(response);

      if (!response.ok) {
        throw createShopierApiError('Shopier OAuth request was not successful', {
          status: response.status,
          statusText: response.statusText,
          body: responseBody,
          reason: 'http',
        });
      }

      if (!responseBody || typeof responseBody !== 'object' || Array.isArray(responseBody)) {
        return {};
      }

      return responseBody as Record<string, unknown>;
    } catch (error) {
      if (error instanceof ShopierError) {
        throw error;
      }

      if (error instanceof Error && error.name === 'AbortError') {
        if (externalSignal?.aborted) {
          throw new ShopierApiRequestError('Shopier OAuth request was aborted', {
            reason: 'aborted',
          });
        }

        throw new ShopierApiRequestError('Shopier OAuth request timed out', {
          reason: 'timeout',
          timeoutMs: this.timeoutMs,
        });
      }

      throw new ShopierApiRequestError('Shopier OAuth request failed', {
        reason: 'network',
        cause: error instanceof Error ? error.message : String(error),
      });
    } finally {
      cleanup();
    }
  }
}

function normalizeTokenResponse(raw: Record<string, unknown>): ShopierOAuthTokenResult {
  const accessToken = typeof raw.access_token === 'string' && raw.access_token.trim() !== ''
    ? raw.access_token.trim()
    : undefined;

  if (!accessToken) {
    throw new ValidationError('Shopier OAuth response did not include an access_token');
  }

  const tokenType = typeof raw.token_type === 'string' && raw.token_type.trim() !== ''
    ? raw.token_type.trim()
    : 'Bearer';
  const expiresIn = typeof raw.expires_in === 'number' && Number.isFinite(raw.expires_in)
    ? raw.expires_in
    : typeof raw.expires_in === 'string' && Number.isFinite(Number(raw.expires_in))
      ? Number(raw.expires_in)
      : undefined;
  const refreshToken = typeof raw.refresh_token === 'string' && raw.refresh_token.trim() !== ''
    ? raw.refresh_token.trim()
    : undefined;
  const scopes = typeof raw.scope === 'string'
    ? raw.scope.split(/\s+/).map((item) => item.trim()).filter(Boolean)
    : Array.isArray(raw.scopes)
      ? raw.scopes.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
      : [];

  return {
    accessToken,
    tokenType,
    ...(expiresIn !== undefined ? { expiresIn, expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString() } : {}),
    ...(refreshToken ? { refreshToken } : {}),
    scopes,
    raw,
  };
}

function requiredText(value: string | undefined, field: string): string {
  if (!value || value.trim() === '') {
    throw new ValidationError(`${field} is required`, { field });
  }

  return value.trim();
}

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204 || response.headers.get('content-length') === '0') {
    return undefined;
  }

  const text = await response.text();
  if (!text) {
    return undefined;
  }

  try {
    return safeJsonParse(text);
  } catch {
    return text;
  }
}

function createRequestSignal(timeoutMs: number, externalSignal?: AbortSignal): {
  signal?: AbortSignal;
  cleanup: () => void;
} {
  if (timeoutMs <= 0 && !externalSignal) {
    return { signal: undefined, cleanup: () => undefined };
  }

  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const forwardAbort = (): void => controller.abort();

  if (timeoutMs > 0) {
    timeout = setTimeout(forwardAbort, timeoutMs);
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', forwardAbort, { once: true });
    }
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      if (timeout) {
        clearTimeout(timeout);
      }

      externalSignal?.removeEventListener('abort', forwardAbort);
    },
  };
}
