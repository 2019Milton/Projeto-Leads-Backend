// Painel do cliente (conta gerenciada pelo gestor de tráfego): período escolhido,
// totais de anúncio (investimento, CPL, CPC, CTR) e leads/fechados por campanha.
// Funções puras, testadas sem banco e sem APIs das plataformas.

export const DIAS_MAXIMOS_PERIODO_PAINEL = 366;
// A Meta só devolve Insights de até 37 meses atrás; 3 anos fica dentro do limite.
export const DIAS_HISTORICO_PAINEL = 1095;

export const ATALHOS_PERIODO_PAINEL = ["hoje", "ontem", "dias_7", "dias_30"] as const;
export type AtalhoPeriodoPainel = typeof ATALHOS_PERIODO_PAINEL[number];

export type PeriodoPainel = {
  inicio: string;
  fim: string;
  dias: number;
  atalho: AtalhoPeriodoPainel | null;
};

const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function dataValida(texto: unknown): string | null {
  const valor = String(texto ?? "").trim();
  if (!DATA_ISO.test(valor)) return null;
  const data = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(data.getTime()) || data.toISOString().slice(0, 10) !== valor) return null;
  return valor;
}

export function somarDiasData(data: string, dias: number): string {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

function diasNoIntervalo(inicio: string, fim: string): number {
  return Math.round((Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / 86_400_000) + 1;
}

// "hoje" é a data do calendário no Brasil (America/Sao_Paulo), calculada por quem chama.
export function atalhosPeriodoPainel(hoje: string): Record<AtalhoPeriodoPainel, { inicio: string; fim: string }> {
  const ontem = somarDiasData(hoje, -1);
  return {
    hoje: { inicio: hoje, fim: hoje },
    ontem: { inicio: ontem, fim: ontem },
    dias_7: { inicio: somarDiasData(hoje, -6), fim: hoje },
    dias_30: { inicio: somarDiasData(hoje, -29), fim: hoje },
  };
}

// Atalho (hoje, ontem, 7 ou 30 dias) ou datas livres. Sem nada, 30 dias.
// O atalho é resolvido aqui, no fuso do Brasil, e não no navegador.
export function resolverPeriodoPainel(
  atalhoBruto: unknown,
  inicioBruto: unknown,
  fimBruto: unknown,
  hoje: string
): { periodo: PeriodoPainel; erro?: undefined } | { periodo?: undefined; erro: string } {
  const atalhos = atalhosPeriodoPainel(hoje);
  const atalho = String(atalhoBruto ?? "").trim();
  const temDatas = String(inicioBruto ?? "").trim() !== "" || String(fimBruto ?? "").trim() !== "";

  if (atalho || !temDatas) {
    const chave = (atalho || "dias_30") as AtalhoPeriodoPainel;
    if (!ATALHOS_PERIODO_PAINEL.includes(chave)) {
      return { erro: "Período inválido." };
    }
    const { inicio, fim } = atalhos[chave];
    return { periodo: { inicio, fim, dias: diasNoIntervalo(inicio, fim), atalho: chave } };
  }

  const inicio = dataValida(inicioBruto);
  const fim = dataValida(fimBruto);
  if (!inicio || !fim) return { erro: "Escolha a data inicial e a final." };
  if (inicio > fim) return { erro: "A data inicial é depois da data final." };
  if (inicio > hoje) return { erro: "O período começa depois de hoje." };
  if (inicio < somarDiasData(hoje, -DIAS_HISTORICO_PAINEL)) {
    return { erro: "Escolha datas dos últimos 3 anos." };
  }

  const fimAjustado = fim > hoje ? hoje : fim;
  const dias = diasNoIntervalo(inicio, fimAjustado);
  if (dias > DIAS_MAXIMOS_PERIODO_PAINEL) {
    return { erro: `Escolha um período de até ${DIAS_MAXIMOS_PERIODO_PAINEL} dias.` };
  }

  return { periodo: { inicio, fim: fimAjustado, dias, atalho: null } };
}

export function normalizarPlataformaPainel(valor: unknown): string {
  const plataforma = String(valor ?? "").trim().toLowerCase();
  if (!plataforma || plataforma === "facebook" || plataforma === "instagram") return "meta";
  return plataforma;
}

export type GastoCampanhaPainel = {
  plataforma: string;
  campaign_id: string;
  nome: string | null;
  investimento: number;
  cliques: number;
  impressoes: number;
};

export function totalizarGastosPainel(gastos: GastoCampanhaPainel[]) {
  return gastos.reduce(
    (total, gasto) => ({
      investimento: total.investimento + (Number(gasto.investimento) || 0),
      cliques: total.cliques + (Number(gasto.cliques) || 0),
      impressoes: total.impressoes + (Number(gasto.impressoes) || 0),
    }),
    { investimento: 0, cliques: 0, impressoes: 0 }
  );
}

// CPL usa só os leads que vieram de anúncio: o lead que chegou sem anúncio rastreado
// (contato direto no WhatsApp, cadastro manual) não foi comprado com esse investimento.
export function indicadoresAnunciosPainel(totais: {
  investimento: number;
  cliques: number;
  impressoes: number;
  leadsAnuncios: number;
}) {
  const investimento = Number(totais.investimento) || 0;
  const cliques = Number(totais.cliques) || 0;
  const impressoes = Number(totais.impressoes) || 0;
  const leads = Number(totais.leadsAnuncios) || 0;
  return {
    cpl: leads > 0 ? investimento / leads : null,
    cpc: cliques > 0 ? investimento / cliques : null,
    ctr: impressoes > 0 ? (cliques / impressoes) * 100 : null,
  };
}

export type LinhaLeadsCampanhaPainel = {
  campanha_ref: number | string | null;
  campanha_nome: string | null;
  campanha_plataforma: string | null;
  campaign_id: string | number | null;
  rotulo: string | null;
  leads: number;
  leads_anuncios: number;
  fechados: number;
  valor_fechado: number;
};

export type LinhaCampanhaPainel = {
  chave: string;
  nome: string;
  plataforma: string | null;
  sem_campanha: boolean;
  leads: number;
  fechados: number;
  valor_fechado: number;
  investimento: number | null;
  cliques: number;
  impressoes: number;
  cpl: number | null;
};

const SEM_CAMPANHA = "Sem campanha identificada";

// Junta as linhas de leads/fechados (do banco) com o investimento por campanha (das
// plataformas). A mesma campanha da plataforma pode ter mais de um registro local:
// a chave é plataforma + id da campanha na plataforma.
export function montarLinhasCampanhasPainel(
  linhasLeads: LinhaLeadsCampanhaPainel[],
  gastos: GastoCampanhaPainel[],
  anunciosDisponiveis: boolean,
  limite = 30
): { linhas: LinhaCampanhaPainel[]; ocultas: number } {
  const mapa = new Map<string, LinhaCampanhaPainel>();

  const obter = (chave: string, base: Omit<LinhaCampanhaPainel, "leads" | "fechados" | "valor_fechado" | "investimento" | "cliques" | "impressoes" | "cpl">) => {
    let linha = mapa.get(chave);
    if (!linha) {
      linha = { ...base, leads: 0, fechados: 0, valor_fechado: 0, investimento: null, cliques: 0, impressoes: 0, cpl: null };
      mapa.set(chave, linha);
    }
    return linha;
  };

  for (const item of linhasLeads) {
    const temCampanha = item.campanha_ref !== null && item.campanha_ref !== undefined;
    const plataforma = temCampanha ? normalizarPlataformaPainel(item.campanha_plataforma) : null;
    const campaignId = temCampanha && item.campaign_id ? String(item.campaign_id) : "";
    const rotulo = String(item.rotulo || "").trim() || SEM_CAMPANHA;
    const chave = !temCampanha
      ? `sem:${rotulo}`
      : campaignId
        ? `${plataforma}:${campaignId}`
        : `local:${item.campanha_ref}`;

    const linha = obter(chave, {
      chave,
      nome: temCampanha ? String(item.campanha_nome || "").trim() || "Campanha" : rotulo,
      plataforma,
      sem_campanha: !temCampanha,
    });
    linha.leads += Number(item.leads) || 0;
    linha.fechados += Number(item.fechados) || 0;
    linha.valor_fechado += Number(item.valor_fechado) || 0;
  }

  for (const gasto of gastos) {
    const plataforma = normalizarPlataformaPainel(gasto.plataforma);
    const chave = `${plataforma}:${String(gasto.campaign_id)}`;
    const investimento = Number(gasto.investimento) || 0;
    // Campanha sem gasto e sem lead no período não acrescenta nada à tabela.
    if (!mapa.has(chave) && investimento <= 0) continue;

    const linha = obter(chave, {
      chave,
      nome: String(gasto.nome || "").trim() || "Campanha",
      plataforma,
      sem_campanha: false,
    });
    linha.investimento = (linha.investimento || 0) + investimento;
    linha.cliques += Number(gasto.cliques) || 0;
    linha.impressoes += Number(gasto.impressoes) || 0;
  }

  const linhas = Array.from(mapa.values());
  for (const linha of linhas) {
    // Sem campanha, ou campanha só local (sem id na plataforma): não há gasto para ler.
    if (linha.sem_campanha || linha.chave.startsWith("local:")) {
      linha.investimento = null;
      continue;
    }
    if (linha.investimento === null && anunciosDisponiveis) linha.investimento = 0;
    linha.cpl = linha.investimento !== null && linha.leads > 0 ? linha.investimento / linha.leads : null;
  }

  linhas.sort((a, b) =>
    b.fechados - a.fechados ||
    b.leads - a.leads ||
    (b.investimento || 0) - (a.investimento || 0) ||
    a.nome.localeCompare(b.nome, "pt-BR")
  );

  const limiteSeguro = Math.max(1, Math.floor(limite));
  return { linhas: linhas.slice(0, limiteSeguro), ocultas: Math.max(0, linhas.length - limiteSeguro) };
}

// Guarda por alguns minutos os números das plataformas de anúncio: o painel se atualiza
// sozinho a cada minuto e não precisa consultar Meta/Google a cada vez.
export function criarCacheTemporario<T>(ttlMs: number, maximoItens = 500) {
  const itens = new Map<string, { expira: number; valor: T }>();
  return {
    obter(chave: string, agora = Date.now()): T | null {
      const item = itens.get(chave);
      if (!item) return null;
      if (item.expira <= agora) {
        itens.delete(chave);
        return null;
      }
      return item.valor;
    },
    guardar(chave: string, valor: T, agora = Date.now()) {
      if (itens.size >= maximoItens) {
        for (const [k, item] of itens) {
          if (item.expira <= agora) itens.delete(k);
        }
        while (itens.size >= maximoItens) {
          const maisAntiga = itens.keys().next().value;
          if (maisAntiga === undefined) break;
          itens.delete(maisAntiga);
        }
      }
      itens.set(chave, { expira: agora + ttlMs, valor });
    },
    get tamanho() {
      return itens.size;
    },
  };
}
