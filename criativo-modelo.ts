// Criativos "por modelo": monta, sem IA, a peça de anúncio no formato que mais converteu em
// campanhas reais de venda de software por assinatura — foto/print do produto ao fundo,
// frases em caixas de texto de alto contraste (estilo "fonte dos stories"), lista de benefícios
// em checklist e uma faixa de destaque com a oferta ("TESTE GRÁTIS", preço...).
//
// Por que sem IA: o modelo de imagem erra ortografia e quebra de linha em português; aqui o
// texto sai exato, o custo é zero e não consome o limite de IA do usuário. Só o desenho é
// automático; o conteúdo (frases, itens, oferta) é do anunciante.
//
// Texto: usa o Pango do sharp com a fonte Montserrat guardada em ./fonts (licença OFL, ver
// fonts/OFL-Montserrat.txt). A fonte vai junto do código porque o servidor de produção não
// garante ter fontes instaladas.
import sharp from "sharp";
import path from "node:path";
import { existsSync } from "node:fs";

export type ModeloCriativo = "checklist" | "preco" | "gancho";
export type FormatoModelo = "stories" | "feed" | "quadrado";
export type EstiloCaixa = "escuro" | "claro";

export const MODELOS_CRIATIVO: Record<ModeloCriativo, { rotulo: string; descricao: string }> = {
  checklist: {
    rotulo: "Checklist",
    descricao: "Título, lista do que a pessoa recebe e faixa de destaque (ex.: TESTE GRÁTIS).",
  },
  preco: {
    rotulo: "Preço em destaque",
    descricao: "Título e a oferta com o valor logo abaixo, deixando a imagem aparecer.",
  },
  gancho: {
    rotulo: "Gancho",
    descricao: "Só a promessa em destaque sobre a foto, com faixa de chamada opcional.",
  },
};

export const FORMATOS_MODELO: Record<
  FormatoModelo,
  { largura: number; altura: number; rotulo: string; margemTopo: number; margemBase: number }
> = {
  // Stories/Reels/TikTok: a interface do app cobre o topo e o rodapé, então o texto fica fora deles.
  stories: { largura: 1080, altura: 1920, rotulo: "Stories, Reels e TikTok (9:16)", margemTopo: 250, margemBase: 380 },
  feed: { largura: 1080, altura: 1350, rotulo: "Feed vertical (4:5)", margemTopo: 100, margemBase: 120 },
  quadrado: { largura: 1080, altura: 1080, rotulo: "Quadrado (1:1)", margemTopo: 80, margemBase: 90 },
};

export type EntradaModelo = {
  modelo: ModeloCriativo;
  formato: FormatoModelo;
  titulo: string;
  subtitulo: string;
  itens: string[];
  destaque: string;
  estiloCaixa: EstiloCaixa;
  corDestaque: string;
  corFundo: string;
};

export const LIMITES_MODELO = {
  titulo: 90,
  subtitulo: 90,
  itens: 5,
  item: 36,
  destaque: 32,
};

const COR_DESTAQUE_PADRAO = "#4ADE80";
const COR_FUNDO_PADRAO = "#0F172A";

function limparTexto(valor: unknown, limite: number): string {
  if (typeof valor !== "string") return "";
  return valor
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limite)
    .trim();
}

function corHexValida(valor: unknown, padrao: string): string {
  const texto = typeof valor === "string" ? valor.trim() : "";
  return /^#[0-9a-fA-F]{6}$/.test(texto) ? texto.toUpperCase() : padrao;
}

export function normalizarEntradaModelo(
  corpo: any
): { erro: string } | { entrada: EntradaModelo } {
  const bruto = corpo && typeof corpo === "object" ? corpo : {};

  const modelo: ModeloCriativo = (["checklist", "preco", "gancho"] as const).includes(bruto.modelo)
    ? bruto.modelo
    : "checklist";
  const formato: FormatoModelo = (["stories", "feed", "quadrado"] as const).includes(bruto.formato)
    ? bruto.formato
    : "stories";

  const titulo = limparTexto(bruto.titulo, LIMITES_MODELO.titulo);
  const subtitulo = limparTexto(bruto.subtitulo, LIMITES_MODELO.subtitulo);
  const destaque = limparTexto(bruto.destaque, LIMITES_MODELO.destaque);
  const itens = (Array.isArray(bruto.itens) ? bruto.itens : [])
    .map((item: unknown) => limparTexto(item, LIMITES_MODELO.item))
    .filter(Boolean)
    .slice(0, LIMITES_MODELO.itens);

  if (!titulo) return { erro: "Escreva o título do criativo." };
  if (modelo === "checklist" && itens.length === 0) {
    return { erro: "No modelo Checklist, escreva ao menos um item da lista." };
  }
  if (modelo === "preco" && !destaque) {
    return { erro: "No modelo Preço em destaque, escreva a oferta com o valor." };
  }

  const estiloCaixa: EstiloCaixa =
    bruto.estilo_caixa === "claro" || bruto.estilo_caixa === "escuro"
      ? bruto.estilo_caixa
      : modelo === "preco"
        ? "claro"
        : "escuro";

  return {
    entrada: {
      modelo,
      formato,
      titulo,
      subtitulo,
      itens: modelo === "checklist" ? itens : [],
      destaque,
      estiloCaixa,
      corDestaque: corHexValida(bruto.cor_destaque, COR_DESTAQUE_PADRAO),
      corFundo: corHexValida(bruto.cor_fundo, COR_FUNDO_PADRAO),
    },
  };
}

// Texto do anúncio sugerido a partir do que o usuário digitou: a imagem chama a atenção, e o
// texto principal repete a promessa e a lista (é o que a pessoa lê antes de clicar).
export function sugerirTextoAnuncio(entrada: EntradaModelo) {
  const partes = [entrada.titulo];
  if (entrada.subtitulo) partes.push(entrada.subtitulo);
  if (entrada.itens.length) partes.push(entrada.itens.map((item) => `✅ ${item}`).join("\n"));
  if (entrada.destaque) partes.push(`👉 ${entrada.destaque}`);
  return {
    texto_principal: partes.join("\n\n"),
    titulo: (entrada.subtitulo || entrada.titulo).slice(0, 40),
  };
}

// ───────────────────────── desenho ─────────────────────────

const CAMINHO_FONTE = path.join(import.meta.dir, "fonts", "Montserrat-Variable.ttf");

function escaparMarkup(texto: string) {
  return texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

type TextoRenderizado = { buf: Buffer; w: number; h: number };

const cacheTexto = new Map<string, TextoRenderizado>();

async function desenharMarkup(markup: string) {
  const buf = await sharp({
    text: { text: markup, font: "Montserrat", fontfile: CAMINHO_FONTE, rgba: true, dpi: 72, wrap: "none" },
  })
    .png()
    .toBuffer();
  const meta = await sharp(buf).metadata();
  return { buf, w: meta.width || 0, h: meta.height || 0 };
}

// O sharp devolve o texto cortado rente à tinta, então uma linha com "Ã" ou "Ç" sairia mais alta
// que outra só com letras comuns e as caixas ficariam desiguais. Para toda linha ter a mesma
// altura, acrescenta-se ao fim um trecho invisível com as letras mais altas e mais baixas
// (ÁÃÕÇ) e depois se corta a largura de volta para a do texto visível.
const ANCORA_ALTURA = "ÁÃÕÇ";

async function renderizarTexto(texto: string, px: number, cor: string): Promise<TextoRenderizado> {
  const chave = `${px}|${cor}|${texto}`;
  const guardado = cacheTexto.get(chave);
  if (guardado) return guardado;

  if (!existsSync(CAMINHO_FONTE)) {
    throw new Error("Fonte do gerador de criativos não encontrada no servidor.");
  }
  // dpi 72 → 1pt = 1px; o tamanho do Pango é dado em 1/1024 de ponto.
  const atributos = `size="${Math.round(px * 1024)}" weight="ultrabold"`;
  const visivel = `<span ${atributos} foreground="${cor}">${escaparMarkup(texto)}</span>`;
  const invisivel = `<span ${atributos} foreground="${cor}" alpha="1">${ANCORA_ALTURA}</span>`;

  const soTexto = await desenharMarkup(visivel);
  const comAncora = await desenharMarkup(visivel + invisivel);
  const largura = Math.min(soTexto.w, comAncora.w);
  const buf = await sharp(comAncora.buf)
    .extract({ left: 0, top: 0, width: largura, height: comAncora.h })
    .png()
    .toBuffer();

  const resultado = { buf, w: largura, h: comAncora.h };
  if (cacheTexto.size > 600) cacheTexto.clear();
  cacheTexto.set(chave, resultado);
  return resultado;
}

const cacheLargura = new Map<string, number>();

// Só a largura visível (uma renderização, sem o trecho invisível de altura).
async function larguraTexto(texto: string, px: number) {
  const chave = `${px}|${texto}`;
  const guardada = cacheLargura.get(chave);
  if (guardada !== undefined) return guardada;
  if (!existsSync(CAMINHO_FONTE)) {
    throw new Error("Fonte do gerador de criativos não encontrada no servidor.");
  }
  const atributos = `size="${Math.round(px * 1024)}" weight="ultrabold"`;
  const { w } = await desenharMarkup(`<span ${atributos}>${escaparMarkup(texto)}</span>`);
  if (cacheLargura.size > 2000) cacheLargura.clear();
  cacheLargura.set(chave, w);
  return w;
}

// Quebra por palavras medindo o texto real (não estimativa), para nenhuma linha passar da largura.
async function quebrarLinhas(texto: string, px: number, larguraMax: number): Promise<string[]> {
  const palavras = texto.split(" ").filter(Boolean);
  const linhas: string[] = [];
  let atual = "";
  for (const palavra of palavras) {
    const candidata = atual ? `${atual} ${palavra}` : palavra;
    if (atual && (await larguraTexto(candidata, px)) > larguraMax) {
      linhas.push(atual);
      atual = palavra;
    } else {
      atual = candidata;
    }
  }
  if (atual) linhas.push(atual);
  return linhas;
}

// Maior tamanho (até `base`) em que o texto cabe numa linha só.
async function ajustarTamanho(texto: string, base: number, larguraMax: number, minimo: number) {
  const largura = await larguraTexto(texto, base);
  if (largura <= larguraMax) return base;
  // A largura cresce quase linearmente com o tamanho: parte de uma estimativa e confere.
  let px = Math.max(minimo, Math.floor((base * larguraMax) / largura));
  while (px > minimo && (await larguraTexto(texto, px)) > larguraMax) px -= 1;
  return px;
}

function misturarComPreto(hex: string, fator: number) {
  const n = parseInt(hex.slice(1), 16);
  const canal = (v: number) => Math.round(v * (1 - fator));
  const r = canal((n >> 16) & 255);
  const g = canal((n >> 8) & 255);
  const b = canal(n & 255);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function clarear(hex: string, fator: number) {
  const n = parseInt(hex.slice(1), 16);
  const canal = (v: number) => Math.round(v + (255 - v) * fator);
  return `#${[(n >> 16) & 255, (n >> 8) & 255, n & 255]
    .map((v) => canal(v).toString(16).padStart(2, "0"))
    .join("")}`;
}

type CaixaDesenho = { x: number; y: number; w: number; h: number; raio: number; fill: string };
type IconeCheck = { cx: number; cy: number; r: number; fill: string; traco: string };
type TextoPosicionado = { x: number; y: number; buf: Buffer };
type Layout = {
  caixas: CaixaDesenho[];
  icones: IconeCheck[];
  textos: TextoPosicionado[];
  cabe: boolean;
};

async function montarLayout(entrada: EntradaModelo, escala: number): Promise<Layout> {
  const fmt = FORMATOS_MODELO[entrada.formato];
  const W = fmt.largura;
  const H = fmt.altura;
  const margemLateral = 90;
  const maxLinha = W - margemLateral * 2;

  const escuro = entrada.estiloCaixa === "escuro";
  const fundoCaixa = escuro ? "#0A0A0A" : "#FFFFFF";
  const corTexto = escuro ? "#FFFFFF" : "#0A0A0A";
  const fundoDestaque = misturarComPreto(entrada.corDestaque, 0.78);

  const caixas: CaixaDesenho[] = [];
  const icones: IconeCheck[] = [];
  const textos: TextoPosicionado[] = [];

  const pxTitulo = Math.round(68 * escala);
  const pxSub = Math.round(44 * escala);
  const pxItem = Math.round(46 * escala);
  const pxDestaque = Math.round(60 * escala);
  const padX = Math.round(26 * escala);
  const padY = Math.round(12 * escala);
  const gapLinha = Math.round(10 * escala);
  const raio = Math.round(16 * escala);

  let y = fmt.margemTopo;

  // Bloco de linhas centralizadas, cada uma na própria caixa (efeito de marca-texto).
  const empilhar = async (texto: string, pxBase: number, maxLinhas: number) => {
    const maiusculo = texto.toLocaleUpperCase("pt-BR");
    // Texto longo: reduz um pouco a fonte (até 70%) antes de aceitar mais linhas.
    let px = pxBase;
    let linhas = await quebrarLinhas(maiusculo, px, maxLinha - padX * 2);
    while (linhas.length > maxLinhas && px > pxBase * 0.7) {
      px = Math.round(px * 0.93);
      linhas = await quebrarLinhas(maiusculo, px, maxLinha - padX * 2);
    }
    for (const linha of linhas) {
      const t = await renderizarTexto(linha, px, corTexto);
      const w = t.w + padX * 2;
      const h = t.h + padY * 2;
      const x = Math.round((W - w) / 2);
      caixas.push({ x, y, w, h, raio, fill: fundoCaixa });
      textos.push({ x: x + padX, y: y + padY, buf: t.buf });
      y += h + gapLinha;
    }
  };

  await empilhar(entrada.titulo, pxTitulo, 3);
  if (entrada.subtitulo) {
    y += Math.round(14 * escala);
    await empilhar(entrada.subtitulo, pxSub, 2);
  }

  // Faixa de destaque (oferta): texto na cor de destaque sobre fundo escuro da mesma cor.
  // `yTopo` nulo ancora a faixa acima da zona de interface do rodapé.
  const desenharDestaque = async (yTopo: number | null) => {
    const texto = entrada.destaque.toLocaleUpperCase("pt-BR");
    const padXD = Math.round(44 * escala);
    const padYD = Math.round(20 * escala);
    const px = await ajustarTamanho(texto, pxDestaque, maxLinha - padXD * 2, 28);
    const t = await renderizarTexto(texto, px, entrada.corDestaque);
    const w = t.w + padXD * 2;
    const h = t.h + padYD * 2;
    const x = Math.round((W - w) / 2);
    const topo = yTopo ?? H - fmt.margemBase - h;
    caixas.push({ x, y: topo, w, h, raio: Math.round(20 * escala), fill: fundoDestaque });
    textos.push({ x: x + padXD, y: topo + padYD, buf: t.buf });
    return { h, topo };
  };

  if (entrada.modelo === "checklist" && entrada.itens.length) {
    y += Math.round(30 * escala);
    const icone = Math.round(pxItem * 0.9);
    const gapIcone = Math.round(16 * escala);
    // Mesmo tamanho para todos os itens (o do maior), para a lista ficar alinhada.
    const folga = maxLinha - padX * 2 - icone - gapIcone;
    let pxLista = pxItem;
    for (const item of entrada.itens) {
      pxLista = Math.min(
        pxLista,
        await ajustarTamanho(item.toLocaleUpperCase("pt-BR"), pxItem, folga, Math.round(30 * escala))
      );
    }
    const renderizados: TextoRenderizado[] = [];
    for (const item of entrada.itens) {
      renderizados.push(await renderizarTexto(item.toLocaleUpperCase("pt-BR"), pxLista, corTexto));
    }
    const larguraBloco =
      Math.max(...renderizados.map((r) => r.w)) + padX * 2 + icone + gapIcone;
    const xLista = Math.round((W - larguraBloco) / 2);
    for (const t of renderizados) {
      const h = Math.max(t.h, icone) + padY * 2;
      caixas.push({ x: xLista, y, w: larguraBloco, h, raio, fill: fundoCaixa });
      icones.push({
        cx: xLista + padX + icone / 2,
        cy: y + h / 2,
        r: icone / 2,
        fill: entrada.corDestaque,
        traco: misturarComPreto(entrada.corDestaque, 0.85),
      });
      textos.push({ x: xLista + padX + icone + gapIcone, y: y + Math.round((h - t.h) / 2), buf: t.buf });
      y += h + gapLinha;
    }
  }

  let fimConteudo = y - gapLinha;

  if (entrada.destaque) {
    if (entrada.modelo === "preco") {
      // A oferta logo abaixo do título, deixando o restante da imagem livre.
      const gap = Math.round(34 * escala);
      const { h } = await desenharDestaque(fimConteudo + gap);
      fimConteudo = fimConteudo + gap + h;
    } else {
      const { topo } = await desenharDestaque(null);
      return { caixas, icones, textos, cabe: fimConteudo + Math.round(30 * escala) <= topo };
    }
  }

  return { caixas, icones, textos, cabe: fimConteudo <= H - fmt.margemBase };
}

function svgFundoSemImagem(W: number, H: number, corFundo: string) {
  const topo = clarear(corFundo, 0.18);
  const base = misturarComPreto(corFundo, 0.35);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${topo}"/>
        <stop offset="1" stop-color="${base}"/>
      </linearGradient>
      <radialGradient id="r" cx="0.8" cy="0.75" r="0.7">
        <stop offset="0" stop-color="#ffffff" stop-opacity="0.10"/>
        <stop offset="1" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <rect width="${W}" height="${H}" fill="url(#r)"/>
  </svg>`;
}

function svgCaixas(W: number, H: number, caixas: CaixaDesenho[], icones: IconeCheck[]) {
  const retangulos = caixas
    .map(
      (c) =>
        `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="${c.raio}" ry="${c.raio}" fill="${c.fill}"/>`
    )
    .join("");
  const checks = icones
    .map((i) => {
      const k = i.r;
      // Marca de verificação desenhada em vetor (a fonte não tem esse símbolo).
      const p = `M ${i.cx - k * 0.45} ${i.cy + k * 0.02} L ${i.cx - k * 0.1} ${i.cy + k * 0.38} L ${i.cx + k * 0.5} ${i.cy - k * 0.34}`;
      return (
        `<circle cx="${i.cx}" cy="${i.cy}" r="${i.r}" fill="${i.fill}"/>` +
        `<path d="${p}" fill="none" stroke="${i.traco}" stroke-width="${Math.max(3, Math.round(k * 0.24))}" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${retangulos}${checks}</svg>`;
}

export async function renderizarCriativoModelo(
  entrada: EntradaModelo,
  imagem?: Buffer | null
): Promise<Buffer> {
  const fmt = FORMATOS_MODELO[entrada.formato];
  const W = fmt.largura;
  const H = fmt.altura;

  let base: sharp.Sharp;
  if (imagem && imagem.length) {
    base = sharp(imagem, { failOn: "error", limitInputPixels: 80_000_000 })
      .rotate()
      .resize(W, H, { fit: "cover", position: sharp.strategy.attention })
      .removeAlpha();
  } else {
    base = sharp(Buffer.from(svgFundoSemImagem(W, H, entrada.corFundo)));
  }
  const fundo = await base.png().toBuffer();

  // Se o conteúdo não cabe, reduz os textos aos poucos em vez de cortar ou sobrepor.
  let layout: Layout | null = null;
  for (const escala of [1, 0.9, 0.8, 0.7, 0.62]) {
    layout = await montarLayout(entrada, escala);
    if (layout.cabe) break;
  }
  if (!layout) throw new Error("Não foi possível montar o criativo.");

  const sobreposicoes: sharp.OverlayOptions[] = [
    { input: Buffer.from(svgCaixas(W, H, layout.caixas, layout.icones)), top: 0, left: 0 },
    ...layout.textos.map((t) => ({ input: t.buf, left: Math.round(t.x), top: Math.round(t.y) })),
  ];

  return sharp(fundo).composite(sobreposicoes).png({ compressionLevel: 8 }).toBuffer();
}
