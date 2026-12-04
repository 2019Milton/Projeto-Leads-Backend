import { expect, test } from "bun:test";
import sharp from "sharp";
import {
  FORMATOS_MODELO,
  LIMITES_MODELO,
  normalizarEntradaModelo,
  renderizarCriativoModelo,
  sugerirTextoAnuncio,
  type EntradaModelo,
} from "./criativo-modelo";

function entradaValida(corpo: any): EntradaModelo {
  const r = normalizarEntradaModelo(corpo);
  if ("erro" in r) throw new Error(r.erro);
  return r.entrada;
}

// Conta pixels próximos de uma cor (para saber se a faixa de destaque foi desenhada).
async function contarPixels(png: Buffer, hex: string, tolerancia = 6) {
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const n = parseInt(hex.slice(1), 16);
  const alvo = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  let total = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    if (
      Math.abs(data[i] - alvo[0]) <= tolerancia &&
      Math.abs(data[i + 1] - alvo[1]) <= tolerancia &&
      Math.abs(data[i + 2] - alvo[2]) <= tolerancia
    ) total++;
  }
  return total;
}

test("exige título e, por modelo, os campos que o desenho precisa", () => {
  expect(normalizarEntradaModelo({ titulo: "  " })).toEqual({ erro: "Escreva o título do criativo." });
  expect("erro" in normalizarEntradaModelo({ modelo: "checklist", titulo: "Oi", itens: [] })).toBe(true);
  expect("erro" in normalizarEntradaModelo({ modelo: "checklist", titulo: "Oi", itens: ["", "  "] })).toBe(true);
  expect("erro" in normalizarEntradaModelo({ modelo: "preco", titulo: "Oi" })).toBe(true);
  expect("erro" in normalizarEntradaModelo({ modelo: "gancho", titulo: "Oi" })).toBe(false);
  expect("erro" in normalizarEntradaModelo(null)).toBe(true);
});

test("limpa e limita os textos, descarta itens vazios e usa padrões para valores inválidos", () => {
  const e = entradaValida({
    modelo: "inexistente",
    formato: "tela-cheia",
    titulo: `  Oi\n\n  mundo\t${"x".repeat(200)} `,
    itens: ["  um ", "", "dois", "3", "4", "5", "6", "7"],
    destaque: "y".repeat(100),
    cor_destaque: "vermelho",
    cor_fundo: "#12345",
    estilo_caixa: "neon",
  });
  expect(e.modelo).toBe("checklist");
  expect(e.formato).toBe("stories");
  expect(e.titulo.startsWith("Oi mundo x")).toBe(true);
  expect(e.titulo.length).toBeLessThanOrEqual(LIMITES_MODELO.titulo);
  expect(e.itens).toEqual(["um", "dois", "3", "4", "5"]);
  expect(e.destaque.length).toBe(LIMITES_MODELO.destaque);
  expect(e.corDestaque).toBe("#4ADE80");
  expect(e.corFundo).toBe("#0F172A");
  expect(e.estiloCaixa).toBe("escuro");
});

test("aceita cores hex válidas (qualquer caixa) e o estilo claro; preço nasce com caixa clara", () => {
  const e = entradaValida({ modelo: "gancho", titulo: "Oi", cor_destaque: "#ff8800", cor_fundo: "#0a1b2c", estilo_caixa: "claro" });
  expect(e.corDestaque).toBe("#FF8800");
  expect(e.corFundo).toBe("#0A1B2C");
  expect(e.estiloCaixa).toBe("claro");
  expect(entradaValida({ modelo: "preco", titulo: "Oi", destaque: "R$ 97" }).estiloCaixa).toBe("claro");
});

test("itens só existem no modelo checklist", () => {
  expect(entradaValida({ modelo: "gancho", titulo: "Oi", itens: ["a", "b"] }).itens).toEqual([]);
  expect(entradaValida({ modelo: "preco", titulo: "Oi", destaque: "R$ 97", itens: ["a"] }).itens).toEqual([]);
});

test("o texto do anúncio sugerido guarda a grafia original do usuário (não vai em caixa alta)", () => {
  const e = entradaValida({
    titulo: "Ferramenta de CRM para corretores",
    subtitulo: "Veja quem é lead qualificado",
    itens: ["Funil de vendas", "IA no WhatsApp"],
    destaque: "Faça um teste grátis",
  });
  const s = sugerirTextoAnuncio(e);
  expect(s.texto_principal).toBe(
    "Ferramenta de CRM para corretores\n\nVeja quem é lead qualificado\n\n✅ Funil de vendas\n✅ IA no WhatsApp\n\n👉 Faça um teste grátis"
  );
  expect(s.titulo).toBe("Veja quem é lead qualificado");
});

test("gera PNG com o tamanho exato de cada formato, com e sem imagem de fundo", async () => {
  const fundo = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#1e3a8a" } }).jpeg().toBuffer();
  for (const formato of Object.keys(FORMATOS_MODELO) as Array<keyof typeof FORMATOS_MODELO>) {
    for (const imagem of [null, fundo]) {
      const png = await renderizarCriativoModelo(
        entradaValida({ modelo: "checklist", formato, titulo: "Teste de formato", itens: ["Um", "Dois"], destaque: "Teste grátis" }),
        imagem
      );
      const meta = await sharp(png).metadata();
      expect(meta.format).toBe("png");
      expect(meta.width).toBe(FORMATOS_MODELO[formato].largura);
      expect(meta.height).toBe(FORMATOS_MODELO[formato].altura);
    }
  }
});

test("a faixa de destaque é desenhada na cor escolhida, e o texto fica na cor de destaque", async () => {
  const entrada = entradaValida({
    modelo: "gancho",
    formato: "quadrado",
    titulo: "Pare de pagar por curiosos",
    destaque: "Teste 7 dias grátis",
    cor_destaque: "#FF8800",
  });
  const png = await renderizarCriativoModelo(entrada, null);
  // Fundo da faixa = a cor de destaque escurecida (22% da cor original): rgb(56,30,0).
  expect(await contarPixels(png, "#381E00", 3)).toBeGreaterThan(20000);
  // Texto da faixa na cor de destaque.
  expect(await contarPixels(png, "#FF8800", 20)).toBeGreaterThan(1500);
});

test("sem destaque, nenhuma faixa é desenhada; com destaque no modelo preço ela vem logo abaixo do título", async () => {
  const sem = await renderizarCriativoModelo(
    entradaValida({ modelo: "gancho", formato: "quadrado", titulo: "Só o título", cor_destaque: "#FF8800" }),
    null
  );
  expect(await contarPixels(sem, "#381E00", 3)).toBe(0);

  const preco = await renderizarCriativoModelo(
    entradaValida({ modelo: "preco", formato: "feed", titulo: "Oferta", destaque: "R$ 97", cor_destaque: "#FF8800" }),
    null
  );
  const { data, info } = await sharp(preco).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let yPrimeiro = -1;
  for (let y = 0; y < info.height && yPrimeiro < 0; y++) {
    const i = (y * info.width + Math.floor(info.width / 2)) * info.channels;
    if (Math.abs(data[i] - 56) <= 3 && Math.abs(data[i + 1] - 30) <= 3 && data[i + 2] <= 3) yPrimeiro = y;
  }
  // Perto do topo (título curto), não ancorada no rodapé do feed (altura 1350).
  expect(yPrimeiro).toBeGreaterThan(0);
  expect(yPrimeiro).toBeLessThan(500);
});

test("texto longo é reduzido para caber: nada passa da área segura do stories", async () => {
  const entrada = entradaValida({
    modelo: "checklist",
    formato: "stories",
    titulo: "Um título extremamente comprido para forçar várias quebras de linha no criativo inteiro",
    subtitulo: "Um subtítulo também bem comprido para ocupar mais espaço vertical ainda",
    itens: ["Primeiro item comprido aqui", "Segundo item comprido aqui", "Terceiro item comprido", "Quarto item comprido aqui", "Quinto item comprido aqui"],
    destaque: "Faça um teste grátis hoje",
    cor_destaque: "#FF8800",
  });
  const png = await renderizarCriativoModelo(entrada, null);
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  // Caixas pretas (#0A0A0A) não podem aparecer na zona de interface do rodapé (últimos 330 px).
  let invadiu = false;
  for (let y = info.height - 330; y < info.height && !invadiu; y += 3) {
    for (let x = 0; x < info.width; x += 3) {
      const i = (y * info.width + x) * info.channels;
      if (data[i] === 10 && data[i + 1] === 10 && data[i + 2] === 10) { invadiu = true; break; }
    }
  }
  expect(invadiu).toBe(false);
});

test("imagem inválida faz o desenho falhar (a rota devolve 400)", async () => {
  await expect(
    renderizarCriativoModelo(entradaValida({ titulo: "Oi", itens: ["a"] }), Buffer.from("isto não é uma imagem"))
  ).rejects.toThrow();
});

test("acentos e símbolos do markup não quebram o desenho nem viram marcação", async () => {
  const png = await renderizarCriativoModelo(
    entradaValida({ modelo: "checklist", titulo: "Tom & Jerry <b>negrito</b> \"aspas\" ação", itens: ["R$ 97 & mais", "a < b > c"], destaque: "50% OFF!" }),
    null
  );
  expect((await sharp(png).metadata()).width).toBe(1080);
});
