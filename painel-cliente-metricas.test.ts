import { describe, expect, test } from "bun:test";
import {
  atalhosPeriodoPainel,
  criarCacheTemporario,
  indicadoresAnunciosPainel,
  montarLinhasCampanhasPainel,
  normalizarPlataformaPainel,
  resolverPeriodoPainel,
  totalizarGastosPainel,
} from "./painel-cliente-metricas";

const HOJE = "2026-12-01";

describe("período do painel do cliente", () => {
  test("atalhos contam o dia de hoje no fuso do Brasil", () => {
    expect(atalhosPeriodoPainel(HOJE)).toEqual({
      hoje: { inicio: "2026-12-01", fim: "2026-12-01" },
      ontem: { inicio: "2026-11-30", fim: "2026-11-30" },
      dias_7: { inicio: "2026-11-25", fim: "2026-12-01" },
      dias_30: { inicio: "2026-11-02", fim: "2026-12-01" },
    });
  });

  test("sem nada informado usa 30 dias", () => {
    expect(resolverPeriodoPainel(undefined, undefined, undefined, HOJE).periodo).toEqual({
      inicio: "2026-11-02",
      fim: "2026-12-01",
      dias: 30,
      atalho: "dias_30",
    });
  });

  test("atalho vale mais que datas soltas e atalho desconhecido é recusado", () => {
    expect(resolverPeriodoPainel("ontem", "2026-01-01", "2026-01-05", HOJE).periodo?.inicio).toBe("2026-11-30");
    expect(resolverPeriodoPainel("semana", undefined, undefined, HOJE).erro).toBe("Período inválido.");
  });

  test("datas livres: valida formato, ordem, futuro e tamanho", () => {
    expect(resolverPeriodoPainel("", "2026-11-10", "2026-11-20", HOJE).periodo).toEqual({
      inicio: "2026-11-10",
      fim: "2026-11-20",
      dias: 11,
      atalho: null,
    });
    expect(resolverPeriodoPainel("", "2026-11-10", "", HOJE).erro).toBeTruthy();
    expect(resolverPeriodoPainel("", "2026-02-30", "2026-03-01", HOJE).erro).toBeTruthy();
    expect(resolverPeriodoPainel("", "2026-11-20", "2026-11-10", HOJE).erro).toContain("depois");
    expect(resolverPeriodoPainel("", "2026-12-05", "2026-12-09", HOJE).erro).toContain("depois de hoje");
    expect(resolverPeriodoPainel("", "2025-01-01", "2026-06-01", HOJE).erro).toContain("366");
    expect(resolverPeriodoPainel("", "2022-01-01", "2022-02-01", HOJE).erro).toContain("3 anos");
  });

  test("fim depois de hoje é cortado em hoje", () => {
    expect(resolverPeriodoPainel("", "2026-11-28", "2026-12-31", HOJE).periodo).toEqual({
      inicio: "2026-11-28",
      fim: "2026-12-01",
      dias: 4,
      atalho: null,
    });
  });

  test("virada de ano", () => {
    expect(atalhosPeriodoPainel("2027-01-01").ontem).toEqual({ inicio: "2026-12-31", fim: "2026-12-31" });
  });
});

describe("indicadores de anúncio", () => {
  test("CPL, CPC e CTR", () => {
    const totais = totalizarGastosPainel([
      { plataforma: "meta", campaign_id: "1", nome: "A", investimento: 300, cliques: 150, impressoes: 10000 },
      { plataforma: "google", campaign_id: "2", nome: "B", investimento: 100, cliques: 50, impressoes: 0 },
    ]);
    expect(totais).toEqual({ investimento: 400, cliques: 200, impressoes: 10000 });
    expect(indicadoresAnunciosPainel({ ...totais, leadsAnuncios: 8 })).toEqual({ cpl: 50, cpc: 2, ctr: 2 });
  });

  test("sem divisor devolve null, nunca Infinity", () => {
    expect(indicadoresAnunciosPainel({ investimento: 50, cliques: 0, impressoes: 0, leadsAnuncios: 0 })).toEqual({
      cpl: null,
      cpc: null,
      ctr: null,
    });
  });

  test("facebook e instagram contam como Meta", () => {
    expect(normalizarPlataformaPainel("Instagram")).toBe("meta");
    expect(normalizarPlataformaPainel(null)).toBe("meta");
    expect(normalizarPlataformaPainel("google")).toBe("google");
  });
});

describe("linhas por campanha", () => {
  const leads = [
    { campanha_ref: 10, campanha_nome: "CP 01", campanha_plataforma: "meta", campaign_id: "111", rotulo: null, leads: 4, leads_anuncios: 4, fechados: 1, valor_fechado: 1700 },
    // registro local duplicado da mesma campanha da Meta
    { campanha_ref: 11, campanha_nome: "CP 01", campanha_plataforma: "facebook", campaign_id: "111", rotulo: null, leads: 2, leads_anuncios: 2, fechados: 0, valor_fechado: 0 },
    { campanha_ref: null, campanha_nome: null, campanha_plataforma: null, campaign_id: null, rotulo: "WhatsApp — origem não identificada", leads: 5, leads_anuncios: 0, fechados: 3, valor_fechado: 0 },
    { campanha_ref: 12, campanha_nome: "Rascunho local", campanha_plataforma: "meta", campaign_id: null, rotulo: null, leads: 1, leads_anuncios: 1, fechados: 0, valor_fechado: 0 },
  ];
  const gastos = [
    { plataforma: "meta", campaign_id: "111", nome: "CP 01", investimento: 120, cliques: 60, impressoes: 3000 },
    { plataforma: "meta", campaign_id: "222", nome: "CP 02 sem lead", investimento: 80, cliques: 10, impressoes: 900 },
    { plataforma: "meta", campaign_id: "333", nome: "Parada", investimento: 0, cliques: 0, impressoes: 0 },
  ];

  test("junta registros da mesma campanha, ordena por fechados e calcula CPL", () => {
    const { linhas, ocultas } = montarLinhasCampanhasPainel(leads, gastos, true);
    expect(ocultas).toBe(0);
    expect(linhas.map((l) => l.nome)).toEqual([
      "WhatsApp — origem não identificada",
      "CP 01",
      "Rascunho local",
      "CP 02 sem lead",
    ]);
    const cp01 = linhas.find((l) => l.chave === "meta:111")!;
    expect(cp01).toMatchObject({ leads: 6, fechados: 1, valor_fechado: 1700, investimento: 120, cpl: 20 });
    const sem = linhas[0];
    expect(sem).toMatchObject({ sem_campanha: true, plataforma: null, investimento: null, cpl: null, fechados: 3 });
    expect(linhas.find((l) => l.nome === "CP 02 sem lead")).toMatchObject({ leads: 0, investimento: 80, cpl: null });
    expect(linhas.find((l) => l.nome === "Rascunho local")).toMatchObject({ investimento: null, cpl: null });
    expect(linhas.some((l) => l.nome === "Parada")).toBe(false);
  });

  test("sem plataforma de anúncio disponível o investimento fica vazio, não zero", () => {
    const { linhas } = montarLinhasCampanhasPainel(leads, [], false);
    expect(linhas.find((l) => l.chave === "meta:111")).toMatchObject({ investimento: null, cpl: null });
  });

  test("limite corta e informa quantas ficaram de fora", () => {
    const muitas = Array.from({ length: 5 }, (_, i) => ({
      campanha_ref: i + 1, campanha_nome: `C${i}`, campanha_plataforma: "google", campaign_id: String(i + 1),
      rotulo: null, leads: i, leads_anuncios: i, fechados: 0, valor_fechado: 0,
    }));
    const { linhas, ocultas } = montarLinhasCampanhasPainel(muitas, [], true, 3);
    expect(linhas.map((l) => l.nome)).toEqual(["C4", "C3", "C2"]);
    expect(ocultas).toBe(2);
  });
});

describe("cache temporário", () => {
  test("expira e respeita o tamanho máximo", () => {
    const cache = criarCacheTemporario<number>(1000, 2);
    cache.guardar("a", 1, 0);
    expect(cache.obter("a", 500)).toBe(1);
    expect(cache.obter("a", 1000)).toBeNull();
    cache.guardar("a", 1, 0);
    cache.guardar("b", 2, 0);
    cache.guardar("c", 3, 0);
    expect(cache.tamanho).toBe(2);
    expect(cache.obter("a", 10)).toBeNull();
    expect(cache.obter("c", 10)).toBe(3);
  });
});
