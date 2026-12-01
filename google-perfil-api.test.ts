import { expect, test } from 'bun:test';
import { googlePerfilAutorizacao, googlePerfilAvaliacoes, googlePerfilContas, googlePerfilDesempenho, googlePerfilRenovar, googlePerfilLocais, googlePerfilTrocarCodigo } from './google-perfil-api';
const config = { clientId: 'cliente', clientSecret: 'nunca-na-url', redirectUri: 'https://api.example.test/callback' };
const original = globalThis.fetch;
async function comGoogle(f: (url: URL, opcoes: RequestInit) => Response, run: () => Promise<unknown>) {
  globalThis.fetch = ((url: URL|string, opts: RequestInit) => Promise.resolve(f(new URL(url), opts))) as typeof fetch;
  try { await run(); } finally { globalThis.fetch = original; }
}
test('solicita apenas escopo do perfil com PKCE, state e redirecionamento definido', () => {
  const url = new URL(googlePerfilAutorizacao(config, 'state-ok', 'challenge-ok'));
  expect(url.host).toBe('accounts.google.com');
  expect(url.searchParams.get('scope')).toBe('https://www.googleapis.com/auth/business.manage');
  expect(url.searchParams.get('state')).toBe('state-ok');
  expect(url.searchParams.get('code_challenge')).toBe('challenge-ok');
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(url.href).not.toContain(config.clientSecret);
});
test('faz troca e renovação sem enviar o token pela URL', async () => {
  await comGoogle((url, opts) => {
    expect(url.host).toBe('oauth2.googleapis.com');
    expect(url.search).toBe('');
    expect(opts.method).toBe('POST');
    const params = opts.body as URLSearchParams;
    expect(params.get('client_secret')).toBe(config.clientSecret);
    if (params.get('grant_type') === 'authorization_code') {
      expect(params.get('code_verifier')).toBe('verifier');
      return Response.json({ access_token: 'token', refresh_token: 'token-renovacao', expires_in: 3599 });
    }
    expect(params.get('refresh_token')).toBe('token-renovacao');
    return Response.json({ access_token: 'novo-token', expires_in: 3600 });
  }, async () => {
    expect((await googlePerfilTrocarCodigo(config, 'codigo', 'verifier')).refreshToken).toBe('token-renovacao');
    expect((await googlePerfilRenovar(config, 'token-renovacao')).accessToken).toBe('novo-token');
  });
});
test('preserva identificadores grandes e paginação, sem vazar respostas completas', async () => {
  await comGoogle((url, opts) => {
    expect((opts.headers as Record<string, string>).Authorization).toBe('Bearer token');
    expect(url.searchParams.get('pageToken')).toBe('cursor+=');
    if (url.pathname === '/v1/accounts') {
      return Response.json({ accounts: [{ name: 'accounts/1200000000000000000', accountName: 'Conta', role: 'OWNER' }], nextPageToken: 'cursor2' });
    }
    expect(url.pathname).toBe('/v1/accounts/1200000000000000000/locations');
    expect(url.searchParams.get('readMask')).toContain('phoneNumbers');
    return Response.json({ locations: [{ name: 'locations/2200000000000000000', title: 'Empresa', phoneNumbers: { primaryPhone: '5555' } }] });
  }, async () => {
    expect(await googlePerfilContas('token', 'cursor+=')).toEqual({ contas: [{ id: '1200000000000000000', nome: 'Conta' }], proxima_pagina: 'cursor2' });
    expect(await googlePerfilLocais('token', '1200000000000000000', 'cursor+=')).toEqual({ perfis: [{ id: '2200000000000000000', nome: 'Empresa', telefone: '5555', site: null }], proxima_pagina: null });
    await expect(googlePerfilLocais('token', '../outro')).rejects.toMatchObject({ status: 400, reason: 'entrada_invalida' });
  });
});
test('agrega séries por dispositivo sem tratar uma série indisponível como zero', async () => {
  await comGoogle((url) => {
    expect(url.searchParams.getAll('dailyMetrics')).toHaveLength(7);
    expect(url.searchParams.get('dailyRange.start_date.year')).not.toBeNull();
    return Response.json({ multiDailyMetricTimeSeries: [{ dailyMetricTimeSeries: [
      { dailyMetric: 'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH', timeSeries: { datedValues: [{ value: '3' }] } },
      { dailyMetric: 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH', timeSeries: { datedValues: [{ value: '8' }, { value: '2' }] } },
      { dailyMetric: 'CALL_CLICKS', timeSeries: { datedValues: [{ date: { year: 2026, month: 12, day: 1 } }] } },
      { dailyMetric: 'BUSINESS_DIRECTION_REQUESTS', timeSeries: { datedValues: [] } },
    ] }] });
  }, async () => {
    const d = await googlePerfilDesempenho('token', '1');
    expect(d.metricas).toEqual({ pesquisa: 13, mapas: null, site: null, ligacoes: 0, rotas: null });
    expect((Date.parse(d.fim) - Date.parse(d.inicio)) / 86400000).toBe(29);
  });
});
test('identifica cota zero, API desabilitada e revogação sem repassar dados brutos do Google', async () => {
  let status = 429;
  let error: unknown = { message: 'conteudo-privado', details: [{ reason: 'RATE_LIMIT_EXCEEDED', metadata: { quota_limit_value: '0' } }] };
  await comGoogle(() => Response.json({ error }, { status }), async () => {
    await expect(googlePerfilContas('token')).rejects.toMatchObject({ status: 503, reason: 'sem_quota' });
    status = 403;
    error = { details: [{ reason: 'SERVICE_DISABLED' }] };
    await expect(googlePerfilContas('token')).rejects.toMatchObject({ status: 503, reason: 'api_desabilitada' });
    status = 400;
    error = 'invalid_grant';
    await expect(googlePerfilRenovar(config, 'token')).rejects.toMatchObject({ status: 401, reason: 'invalid_grant' });
  });
});


test('consulta avaliações do perfil verificado e respeita anonimato', async () => {
  await comGoogle(url => {
    expect(url.host).toBe('mybusiness.googleapis.com');
    expect(url.pathname).toBe('/v4/accounts/12/locations/34/reviews');
    expect(url.searchParams.get('pageToken')).toBe('cursor');
    return Response.json({
      reviews: [{
        reviewId: 'review-id',
        reviewer: { isAnonymous: true, displayName: 'omitido', profilePhotoUrl: 'omitida' },
        starRating: 'FOUR',
        createTime: '2026-12-01T10:00:00Z',
        comment: 'Boa experiência',
        reviewReply: { comment: 'Obrigado', updateTime: '2026-12-02T10:00:00Z' },
      }],
      averageRating: 4.2,
      totalReviewCount: 22,
      nextPageToken: 'outra-pagina',
    });
  }, async () => {
    expect(await googlePerfilAvaliacoes('token', '12', '34', 'cursor')).toEqual({
      avaliacoes: [{
        id: 'review-id', autor: null, nota: 4, texto: 'Boa experiência',
        publicada_em: '2026-12-01T10:00:00Z', resposta: 'Obrigado',
      }],
      media: 4.2, total: 22, proxima_pagina: 'outra-pagina',
    });
  });
  await comGoogle(() => Response.json({ error: { status: 'FAILED_PRECONDITION' } }, { status: 400 }), async () => {
    await expect(googlePerfilAvaliacoes('token', '12', '34')).rejects.toMatchObject({
      status: 403, reason: 'avaliacoes_indisponiveis',
    });
  });
});
