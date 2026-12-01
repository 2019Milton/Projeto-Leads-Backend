const ESCOPO_PERFIL = "https://www.googleapis.com/auth/business.manage";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export type GooglePerfilConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

type MotivoErro =
  | "invalid_grant" | "unauthenticated" | "scope" | "api_desabilitada"
  | "sem_quota" | "limite" | "sem_permissao" | "nao_encontrado"
  | "entrada_invalida" | "indisponivel" | "avaliacoes_indisponiveis";

const mensagens: Record<MotivoErro, string> = {
  invalid_grant: "A autorização do Google expirou ou foi revogada. Conecte a conta novamente.",
  unauthenticated: "A conexão com o Google expirou. Conecte a conta novamente.",
  scope: "A conta Google precisa autorizar o acesso ao Perfil da Empresa.",
  api_desabilitada: "Uma API do Perfil da Empresa ainda não está habilitada no projeto Google Cloud.",
  sem_quota: "A cota do Perfil da Empresa está zerada. Verifique a liberação no Google Cloud.",
  limite: "O Google limitou as consultas temporariamente. Tente novamente daqui a pouco.",
  sem_permissao: "O Google negou acesso. Confira a permissão para este perfil e a liberação da API.",
  nao_encontrado: "O Google não encontrou este perfil. Atualize a lista e tente novamente.",
  entrada_invalida: "A consulta ao Perfil da Empresa contém dados inválidos.",
  indisponivel: "Não foi possível consultar o Perfil da Empresa no Google. Tente novamente mais tarde.",
  avaliacoes_indisponiveis: "O Google só disponibiliza avaliações de perfis verificados que sua conta tem permissão para gerenciar.",
};

export class GooglePerfilErro extends Error {
  constructor(public status: number, public reason: MotivoErro) {
    super(mensagens[reason]);
    this.name = "GooglePerfilErro";
  }
}

type GoogleErroResposta = {
  error?: string | {
    status?: string;
    details?: { reason?: string; metadata?: Record<string, unknown> }[];
  };
};

function erroPerfil(status: number, body: GoogleErroResposta | null, avaliacao = false): GooglePerfilErro {
  const erro = body?.error;
  const detalhes = typeof erro === "object" && Array.isArray(erro?.details) ? erro.details : [];
  const temMotivo = (motivo: string) => detalhes.some(item => item?.reason === motivo);

  if (erro === "invalid_grant") return new GooglePerfilErro(401, "invalid_grant");
  if (erro === "invalid_scope" || temMotivo("ACCESS_TOKEN_SCOPE_INSUFFICIENT")) {
    return new GooglePerfilErro(403, "scope");
  }
  if (temMotivo("SERVICE_DISABLED")) return new GooglePerfilErro(503, "api_desabilitada");
  if (status === 429) {
    const cotaZerada = detalhes.some(item => {
      const valor = item?.metadata?.quota_limit_value;
      return valor === "0" || valor === 0;
    });
    return cotaZerada ? new GooglePerfilErro(503, "sem_quota") : new GooglePerfilErro(429, "limite");
  }
  if (status === 401) return new GooglePerfilErro(401, "unauthenticated");
  if (avaliacao && (status === 403 || temMotivo("LOCATION_VERIFICATION_REQUIRED") ||
      (typeof erro === "object" && erro?.status === "FAILED_PRECONDITION"))) {
    return new GooglePerfilErro(403, "avaliacoes_indisponiveis");
  }
  if (status === 403) return new GooglePerfilErro(403, "sem_permissao");
  if (status === 404) return new GooglePerfilErro(404, "nao_encontrado");
  if (status === 400) return new GooglePerfilErro(400, "entrada_invalida");
  return new GooglePerfilErro(503, "indisponivel");
}

async function requisitarGoogle(url: URL | string, opcoes: RequestInit): Promise<Response> {
  try {
    return await fetch(url, {
      ...opcoes,
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new GooglePerfilErro(503, "indisponivel");
  }
}

async function consultarGoogle<T>(url: URL | string, opcoes: RequestInit, avaliacao = false): Promise<T> {
  const res = await requisitarGoogle(url, opcoes);
  const body = await res.json().catch(() => null);
  if (!res.ok) throw erroPerfil(res.status, body as GoogleErroResposta | null, avaliacao);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new GooglePerfilErro(503, "indisponivel");
  }
  return body as T;
}

function consultaPerfil<T>(url: URL, token: string, avaliacao = false): Promise<T> {
  return consultarGoogle<T>(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  }, avaliacao);
}

export function googlePerfilAutorizacao(config: GooglePerfilConfig, state: string, challenge: string): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    response_type: "code",
    scope: ESCOPO_PERFIL,
    access_type: "offline",
    include_granted_scopes: "false",
    prompt: "consent select_account",
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
  }).toString();
  return url.toString();
}

type GoogleTokenResposta = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
};

async function tokenGoogle(config: GooglePerfilConfig, dados: Record<string, string>) {
  const resposta = await consultarGoogle<GoogleTokenResposta>(GOOGLE_TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...dados }),
  });
  if (typeof resposta.scope === "string" && !resposta.scope.split(/\s+/).includes(ESCOPO_PERFIL)) {
    throw new GooglePerfilErro(403, "scope");
  }
  if (typeof resposta.access_token !== "string" || !resposta.access_token ||
      typeof resposta.expires_in !== "number" || !Number.isFinite(resposta.expires_in) || resposta.expires_in <= 0) {
    throw new GooglePerfilErro(503, "indisponivel");
  }
  return {
    accessToken: resposta.access_token,
    expiresIn: resposta.expires_in,
    refreshToken: typeof resposta.refresh_token === "string" && resposta.refresh_token ? resposta.refresh_token : undefined,
  };
}

export function googlePerfilTrocarCodigo(config: GooglePerfilConfig, code: string, verifier: string) {
  return tokenGoogle(config, {
    grant_type: "authorization_code", code, redirect_uri: config.redirectUri, code_verifier: verifier,
  });
}

export function googlePerfilRenovar(config: GooglePerfilConfig, refreshToken: string) {
  return tokenGoogle(config, { grant_type: "refresh_token", refresh_token: refreshToken });
}

function idGoogleValido(id: string): boolean {
  return /^\d{1,32}$/.test(id);
}

function lerIdGoogle(nome: string | undefined, tipo: "locations" | "accounts"): string | null {
  if (typeof nome !== "string" || !nome.startsWith(`${tipo}/`)) return null;
  const id = nome.slice(tipo.length + 1);
  return idGoogleValido(id) ? id : null;
}

export async function googlePerfilContas(accessToken: string, pageToken?: string) {
  const url = new URL("https://mybusinessaccountmanagement.googleapis.com/v1/accounts");
  url.searchParams.set("pageSize", "20");
  if (pageToken) url.searchParams.set("pageToken", pageToken);
  const body = await consultaPerfil<{
    accounts?: { name?: string; accountName?: string }[];
    nextPageToken?: string;
  }>(url, accessToken);
  return {
    contas: (body.accounts || []).flatMap(conta => {
      const id = lerIdGoogle(conta?.name, "accounts");
      return id ? [{ id, nome: conta.accountName || `Conta ${id}` }] : [];
    }),
    proxima_pagina: body.nextPageToken || null,
  };
}

export async function googlePerfilLocais(accessToken: string, accountId: string, pageToken?: string) {
  if (!idGoogleValido(accountId)) throw new GooglePerfilErro(400, "entrada_invalida");
  const url = new URL(`https://mybusinessbusinessinformation.googleapis.com/v1/accounts/${accountId}/locations`);
  url.searchParams.set("readMask", "name,title,websiteUri,phoneNumbers");
  url.searchParams.set("pageSize", "100");
  if (pageToken) url.searchParams.set("pageToken", pageToken);
  const body = await consultaPerfil<{
    locations?: { name?: string; title?: string; websiteUri?: string; phoneNumbers?: { primaryPhone?: string } }[];
    nextPageToken?: string;
  }>(url, accessToken);
  return {
    perfis: (body.locations || []).flatMap(perfil => {
      const id = lerIdGoogle(perfil?.name, "locations");
      return id ? [{
        id,
        nome: perfil.title || `Perfil ${id}`,
        site: perfil.websiteUri || null,
        telefone: perfil.phoneNumbers?.primaryPhone || null,
      }] : [];
    }),
    proxima_pagina: body.nextPageToken || null,
  };
}

const notasGoogle = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 } as const;

type AvaliacaoGoogle = {
  reviewId?: string;
  reviewer?: { displayName?: string; isAnonymous?: boolean };
  starRating?: keyof typeof notasGoogle;
  comment?: string;
  createTime?: string;
  reviewReply?: { comment?: string };
};

export async function googlePerfilAvaliacoes(
  accessToken: string, accountId: string, locationId: string, pageToken?: string,
) {
  if (!idGoogleValido(accountId) || !idGoogleValido(locationId)) {
    throw new GooglePerfilErro(400, "entrada_invalida");
  }
  const url = new URL(`https://mybusiness.googleapis.com/v4/accounts/${accountId}/locations/${locationId}/reviews`);
  url.searchParams.set("pageSize", "20");
  if (pageToken) url.searchParams.set("pageToken", pageToken);
  const body = await consultaPerfil<{
    reviews?: AvaliacaoGoogle[];
    averageRating?: number;
    totalReviewCount?: number;
    nextPageToken?: string;
  }>(url, accessToken, true);
  return {
    avaliacoes: (body.reviews || []).flatMap(avaliacao => {
      if (!avaliacao?.reviewId) return [];
      const nota = avaliacao.starRating && Object.hasOwn(notasGoogle, avaliacao.starRating)
        ? notasGoogle[avaliacao.starRating]
        : null;
      return [{
        id: avaliacao.reviewId,
        autor: avaliacao.reviewer?.isAnonymous ? null : (avaliacao.reviewer?.displayName || null),
        nota,
        texto: avaliacao.comment || null,
        publicada_em: avaliacao.createTime || null,
        resposta: avaliacao.reviewReply?.comment || null,
      }];
    }),
    media: typeof body.averageRating === "number" && body.averageRating >= 1 && body.averageRating <= 5
      ? body.averageRating : null,
    total: typeof body.totalReviewCount === "number" && Number.isSafeInteger(body.totalReviewCount) && body.totalReviewCount >= 0
      ? body.totalReviewCount : null,
    proxima_pagina: body.nextPageToken || null,
  };
}

const metricasGoogle = {
  BUSINESS_IMPRESSIONS_DESKTOP_SEARCH: "pesquisa",
  BUSINESS_IMPRESSIONS_MOBILE_SEARCH: "pesquisa",
  BUSINESS_IMPRESSIONS_DESKTOP_MAPS: "mapas",
  BUSINESS_IMPRESSIONS_MOBILE_MAPS: "mapas",
  WEBSITE_CLICKS: "site",
  CALL_CLICKS: "ligacoes",
  BUSINESS_DIRECTION_REQUESTS: "rotas",
} as const;

type MetricaGoogle = keyof typeof metricasGoogle;
type MetricaPerfil = typeof metricasGoogle[MetricaGoogle];

type DesempenhoGoogle = {
  multiDailyMetricTimeSeries?: {
    dailyMetricTimeSeries?: {
      dailyMetric?: MetricaGoogle;
      timeSeries?: { datedValues?: { value?: string }[] };
    }[];
  }[];
};

function definirDia(url: URL, campo: "start_date" | "end_date", dia: Date) {
  url.searchParams.set(`dailyRange.${campo}.year`, String(dia.getUTCFullYear()));
  url.searchParams.set(`dailyRange.${campo}.month`, String(dia.getUTCMonth() + 1));
  url.searchParams.set(`dailyRange.${campo}.day`, String(dia.getUTCDate()));
}

export async function googlePerfilDesempenho(accessToken: string, locationId: string) {
  if (!idGoogleValido(locationId)) throw new GooglePerfilErro(400, "entrada_invalida");
  const fim = new Date();
  fim.setUTCDate(fim.getUTCDate() - 1);
  const inicio = new Date(fim);
  inicio.setUTCDate(inicio.getUTCDate() - 29);
  const url = new URL(`https://businessprofileperformance.googleapis.com/v1/locations/${locationId}:fetchMultiDailyMetricsTimeSeries`);
  for (const metrica of Object.keys(metricasGoogle)) url.searchParams.append("dailyMetrics", metrica);
  definirDia(url, "start_date", inicio);
  definirDia(url, "end_date", fim);

  const body = await consultaPerfil<DesempenhoGoogle>(url, accessToken);
  const metricas: Record<MetricaPerfil, number | null> = {
    pesquisa: null, mapas: null, site: null, ligacoes: null, rotas: null,
  };
  for (const grupo of body.multiDailyMetricTimeSeries || []) {
    for (const serie of grupo.dailyMetricTimeSeries || []) {
      if (!serie.dailyMetric || !Object.hasOwn(metricasGoogle, serie.dailyMetric)) continue;
      const campo = metricasGoogle[serie.dailyMetric];
      const valores = serie.timeSeries?.datedValues;
      if (!valores?.length) continue;
      // O Google omite o campo value nos dias com zero.
      const total = valores.reduce((soma, item) => {
        const valor = Number(item.value || 0);
        return Number.isSafeInteger(valor) && valor >= 0 ? soma + valor : soma;
      }, 0);
      metricas[campo] = (metricas[campo] ?? 0) + total;
    }
  }
  return {
    inicio: inicio.toISOString().slice(0, 10),
    fim: fim.toISOString().slice(0, 10),
    metricas,
  };
}
