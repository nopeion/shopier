import {
  formatShopierDiagnostics,
  runLiveShopierDiagnostics,
  runShopierDiagnostics,
} from '../../src/diagnostics';

describe('diagnostics helpers', () => {
  it('should pass when required credentials are present', () => {
    const result = runShopierDiagnostics({
      env: {
        SHOPIER_PAT: 'pat',
        SHOPIER_WEBHOOK_TOKEN: 'webhook',
        SHOPIER_SHOP_SLUG: 'shop',
      },
      require: ['pat', 'webhook', 'shopSlug'],
    });

    expect(result.ok).toBe(true);
    expect(result.counts.fail).toBe(0);
  });

  it('should flag invalid product image URLs', () => {
    const result = runShopierDiagnostics({
      env: {},
      require: ['imageUrl'],
      imageUrl: 'https://example.com/cover.png',
    });

    expect(result.ok).toBe(false);
    expect(result.checks[0]).toMatchObject({
      id: 'imageUrl',
      status: 'fail',
    });
  });

  it('should format a readable doctor report', () => {
    const result = runShopierDiagnostics({
      env: {},
      require: ['pat'],
    });

    expect(formatShopierDiagnostics(result)).toContain('[fail] PAT credentials');
  });

  it('should fail liveAuth cleanly when PAT is missing', async () => {
    const result = await runLiveShopierDiagnostics({ env: {}, require: ['pat'] });

    expect(result.ok).toBe(false);
    expect(result.checks.find((check) => check.id === 'liveAuth')).toMatchObject({
      status: 'fail',
    });
  });

  it('should probe GET /shop/owner and GET /balance during live diagnostics', async () => {
    const fetcher = jest.fn(async (url: string) => {
      if (url.endsWith('/shop/owner')) {
        return new Response(JSON.stringify({ id: '1', firstName: 'Ada', lastName: 'Lovelace' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ currency: 'TRY', available: '120.50' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const result = await runLiveShopierDiagnostics({
      env: { SHOPIER_PAT: 'pat-live', SHOPIER_WEBHOOK_TOKEN: 'wh', SHOPIER_SHOP_SLUG: 'shop' },
      fetch: fetcher,
    });

    expect(result.ok).toBe(true);
    expect(result.checks.find((check) => check.id === 'liveAuth')).toMatchObject({
      status: 'pass',
      message: expect.stringContaining('Ada Lovelace'),
    });
    expect(result.checks.find((check) => check.id === 'liveBalance')).toMatchObject({
      status: 'pass',
      message: expect.stringContaining('120.50 TRY'),
    });
  });

  it('should report liveAuth fail on 401 and liveBalance warn on 403', async () => {
    const fetcher = jest.fn(async (url: string) => {
      if (url.endsWith('/shop/owner')) {
        return new Response(JSON.stringify({ message: 'Invalid PAT' }), { status: 401 });
      }
      return new Response(JSON.stringify({ message: 'Forbidden' }), { status: 403 });
    }) as unknown as typeof fetch;

    const result = await runLiveShopierDiagnostics({
      env: { SHOPIER_PAT: 'bad-pat' },
      require: ['pat'],
      fetch: fetcher,
    });

    expect(result.ok).toBe(false);
    expect(result.checks.find((check) => check.id === 'liveAuth')).toMatchObject({ status: 'fail' });
    expect(result.checks.find((check) => check.id === 'liveBalance')).toMatchObject({ status: 'warn' });
  });
});
