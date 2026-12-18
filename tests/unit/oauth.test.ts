import {
  buildShopierOAuthUrl,
  DEFAULT_OAUTH_AUTHORIZE_URL,
  DEFAULT_OAUTH_REVOKE_URL,
  DEFAULT_OAUTH_TOKEN_URL,
  generateOAuthState,
  SHOPIER_OAUTH_SCOPES,
  ShopierApiRequestError,
  ShopierFetchUnavailableError,
  ShopierOAuthClient,
  ShopierUnauthorizedPatError,
  ValidationError,
} from '../../src';

describe('Shopier OAuth 2.0 client', () => {
  it('should expose all 13 documented Shopier OAuth scopes', () => {
    expect(SHOPIER_OAUTH_SCOPES).toHaveLength(13);
    expect(SHOPIER_OAUTH_SCOPES).toContain('orders:read');
    expect(SHOPIER_OAUTH_SCOPES).toContain('shop:write');
  });

  it('should generate secure random state strings and validate byte length', () => {
    const state = generateOAuthState();
    expect(state).toMatch(/^[a-f0-9]{32}$/);
    expect(generateOAuthState(8)).toMatch(/^[a-f0-9]{16}$/);
    expect(() => generateOAuthState(3)).toThrow(ValidationError);
  });

  it('should build a documented authorization URL with auto-generated state and scopes', () => {
    const result = buildShopierOAuthUrl({
      clientId: 'app-client-1',
      redirectUri: 'https://app.example.com/oauth/callback',
      scopes: ['orders:read', 'products:write'],
    });

    const parsed = new URL(result.url);
    expect(`${parsed.origin}${parsed.pathname}`).toBe(DEFAULT_OAUTH_AUTHORIZE_URL);
    expect(parsed.searchParams.get('response_type')).toBe('code');
    expect(parsed.searchParams.get('client_id')).toBe('app-client-1');
    expect(parsed.searchParams.get('redirect_uri')).toBe('https://app.example.com/oauth/callback');
    expect(parsed.searchParams.get('state')).toBe(result.state);
    expect(result.state.length).toBeGreaterThanOrEqual(8);
    expect(parsed.searchParams.get('scope')).toBe('orders:read products:write');
  });

  it('should reject missing clientId, redirectUri, or state shorter than 8 characters', () => {
    expect(() =>
      buildShopierOAuthUrl({ clientId: '', redirectUri: 'https://app.example.com/cb' })
    ).toThrow(ValidationError);
    expect(() =>
      buildShopierOAuthUrl({ clientId: 'cid', redirectUri: '' })
    ).toThrow(ValidationError);
    expect(() =>
      buildShopierOAuthUrl({ clientId: 'cid', redirectUri: 'https://app.example.com/cb', state: 'short' })
    ).toThrow(ValidationError);
  });

  it('should exchange an authorization code at port 8443 token endpoint', async () => {
    const fetcher = jest.fn(async () =>
      new Response(
        JSON.stringify({
          access_token: 'oauth-access-1',
          token_type: 'Bearer',
          expires_in: 259200,
          refresh_token: 'oauth-refresh-1',
          scope: 'orders:read products:read',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    ) as unknown as typeof fetch;

    const oauth = new ShopierOAuthClient({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      redirectUri: 'https://app.example.com/callback',
      fetch: fetcher,
    });

    const auth = oauth.buildAuthorizationUrl({ state: 'custom-state-123' });
    expect(auth.state).toBe('custom-state-123');

    const tokens = await oauth.exchangeCode('auth-code-123');
    expect(tokens.accessToken).toBe('oauth-access-1');
    expect(tokens.tokenType).toBe('Bearer');
    expect(tokens.expiresIn).toBe(259200);
    expect(tokens.expiresAt).toBeDefined();
    expect(tokens.refreshToken).toBe('oauth-refresh-1');
    expect(tokens.scopes).toEqual(['orders:read', 'products:read']);

    const [calledUrl, init] = (fetcher as unknown as jest.Mock).mock.calls[0];
    expect(calledUrl).toBe(DEFAULT_OAUTH_TOKEN_URL);
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const sentParams = new URLSearchParams(init.body as string);
    expect(sentParams.get('grant_type')).toBe('authorization_code');
    expect(sentParams.get('code')).toBe('auth-code-123');
    expect(sentParams.get('client_id')).toBe('client-1');
    expect(sentParams.get('client_secret')).toBe('secret-1');
    expect(sentParams.get('redirect_uri')).toBe('https://app.example.com/callback');
  });

  it('should refresh a single-use refresh token and create a bearer-authenticated API client', async () => {
    const fetcher = jest.fn(async (url: string) => {
      if (url === DEFAULT_OAUTH_TOKEN_URL) {
        return new Response(
          JSON.stringify({
            access_token: 'oauth-access-2',
            expires_in: '259200',
            refresh_token: 'oauth-refresh-2',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ id: 'owner-1' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const oauth = new ShopierOAuthClient({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetch: fetcher,
    });

    const refreshed = await oauth.refreshToken('oauth-refresh-1');
    expect(refreshed.accessToken).toBe('oauth-access-2');
    expect(refreshed.refreshToken).toBe('oauth-refresh-2');
    expect(refreshed.expiresIn).toBe(259200);

    const apiClient = oauth.createApiClient(refreshed.accessToken);
    const owner = await apiClient.shop.getOwner();
    expect(owner.id).toBe('owner-1');
    expect((fetcher as unknown as jest.Mock).mock.calls[1][1].headers).toMatchObject({
      Authorization: 'Bearer oauth-access-2',
    });
  });

  it('should revoke tokens at port 8443 revoke endpoint', async () => {
    const fetcher = jest.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const oauth = new ShopierOAuthClient({
      clientId: 'client-1',
      clientSecret: 'secret-1',
      fetch: fetcher,
    });

    await oauth.revokeToken('oauth-refresh-2', { tokenTypeHint: 'refresh_token' });

    const [calledUrl, init] = (fetcher as unknown as jest.Mock).mock.calls[0];
    expect(calledUrl).toBe(DEFAULT_OAUTH_REVOKE_URL);
    const sentParams = new URLSearchParams(init.body as string);
    expect(sentParams.get('token')).toBe('oauth-refresh-2');
    expect(sentParams.get('token_type_hint')).toBe('refresh_token');
  });

  it('should surface OAuth HTTP, validation, network, abort, and missing-fetch errors', async () => {
    const unauthorizedFetch = jest.fn(async () =>
      new Response(JSON.stringify({ error_description: 'Invalid client credentials' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      })
    ) as unknown as typeof fetch;

    const oauth401 = new ShopierOAuthClient({
      clientId: 'c',
      clientSecret: 's',
      redirectUri: 'https://app.example.com/cb',
      fetch: unauthorizedFetch,
    });
    await expect(oauth401.exchangeCode('bad-code')).rejects.toThrow(ShopierUnauthorizedPatError);

    const badBodyFetch = jest.fn(async () =>
      new Response(JSON.stringify({ token_type: 'Bearer' }), { status: 200 })
    ) as unknown as typeof fetch;
    const oauthBad = new ShopierOAuthClient({
      clientId: 'c',
      clientSecret: 's',
      redirectUri: 'https://app.example.com/cb',
      fetch: badBodyFetch,
    });
    await expect(oauthBad.exchangeCode('code')).rejects.toThrow(ValidationError);

    const networkFetch = jest.fn(async () => {
      throw new TypeError('socket hang up');
    }) as unknown as typeof fetch;
    const oauthNet = new ShopierOAuthClient({
      clientId: 'c',
      clientSecret: 's',
      fetch: networkFetch,
    });
    await expect(oauthNet.revokeToken('tok')).rejects.toThrow(ShopierApiRequestError);

    const controller = new AbortController();
    controller.abort();
    const abortFetch = jest.fn(async (_url: string, init?: RequestInit) => {
      if (init?.signal?.aborted) {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;
    const oauthAbort = new ShopierOAuthClient({
      clientId: 'c',
      clientSecret: 's',
      fetch: abortFetch,
    });
    await expect(oauthAbort.revokeToken('tok', { signal: controller.signal })).rejects.toThrow(
      ShopierApiRequestError
    );

    const originalFetch = globalThis.fetch;
    try {
      (globalThis as unknown as { fetch?: typeof fetch }).fetch = undefined;
      const oauthNoFetch = new ShopierOAuthClient({ clientId: 'c', clientSecret: 's' });
      await expect(oauthNoFetch.revokeToken('tok')).rejects.toThrow(ShopierFetchUnavailableError);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
