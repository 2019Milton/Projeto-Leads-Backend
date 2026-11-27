// Score automático do lead (frio/morno/quente). É ele que decide quando o
// evento "Qualified Lead" vai pra Meta/Google/TikTok/LinkedIn (ver
// avaliarEEnviarQualificacao* no index.ts) — ou seja, é o que ensina o
// algoritmo das plataformas a buscar mais gente parecida. Um "quente" falso
// não é só um número errado na tela: vira anúncio entregue pro público errado.
//
// Por isso o texto pontuado é só o que diz respeito ao LEAD:
// - fala do cliente no WhatsApp (whatsapp_transcricao_cliente, direcao
//   'entrada') — nunca a do corretor ('echo'): "vamos agendar uma visita?"
//   dito pelo corretor não é intenção do cliente;
// - respostas do formulário, interpretando sim/não contra a pergunta (a
//   pergunta sozinha é igual pra todo lead da campanha — "Precisa de
//   atendimento imediato?" não pode pontuar quem respondeu "não");
// - observação do corretor (é a avaliação dele sobre o cliente). Ela é lida
//   também com um vocabulário próprio, em terceira pessoa ("não tem
//   interesse", "quer fechar", "comprou" — ver OBS_TERMOS_*), que não vale
//   para a fala do cliente.
// O nome da campanha fica de fora: é o mesmo pra todos os leads dela
// ("Financiamento Casa Verde" daria intenção forte a todo mundo).
//
// A comparação é feita sem acento e por palavra inteira (com plural simples),
// respeitando negação ("não quero agendar", "sem entrada" não contam).

import { lerQualificacaoIA } from "./classificacao-conversa";

export type ChaveNicho =
  | "imoveis" | "saude" | "suplementos" | "saas" | "higienizacao" | "telecom"
  | "cursos_online" | "faculdade_universidade" | "dentista"
  | "educacao" | "auto" | "consorcio";

// Chave curta de nicho usada tanto pelo contexto da IA (contextoNicho) quanto
// pela pontuação por regras e pelas features do ML (calcularScoreLead,
// extrairFeaturesMLLead) — único lugar que decide "qual nicho é esse lead".
export function detectarChaveNicho(lead: any): ChaveNicho | null {
  const slug = String(lead?.nicho_slug || "").toLowerCase();
  const nome = String(lead?.nicho_nome || "").toLowerCase();

  if (slug.includes("imovel") || slug.includes("imóvel") || nome.includes("imóv") || nome.includes("imovel")) return "imoveis";
  if (slug.includes("saude")  || slug.includes("saúde")  || nome.includes("saúde") || nome.includes("saude")) return "saude";
  if (slug.includes("suplement") || nome.includes("suplement")) return "suplementos";
  if (slug.includes("saas") || slug.includes("plataforma") || nome.includes("saas") || nome.includes("plataforma")) return "saas";
  if (slug.includes("higien") || nome.includes("higien")) return "higienizacao";
  if (slug.includes("telecom") || nome.includes("telecom")) return "telecom";
  if (slug.includes("curso_online") || slug.includes("cursos_online") || nome.includes("curso online") || nome.includes("cursos online")) return "cursos_online";
  if (
    slug.includes("faculdade") || slug.includes("universidade") ||
    nome.includes("faculdade") || nome.includes("universidade") ||
    nome.includes("graduação") || nome.includes("graduacao")
  ) return "faculdade_universidade";
  if (
    slug.includes("dentista") || slug.includes("odonto") ||
    nome.includes("dentista") || nome.includes("odontolog")
  ) return "dentista";
  if (slug.includes("educa") || nome.includes("educa") || nome.includes("curso") || nome.includes("ensino")) return "educacao";
  if (slug.includes("auto") || nome.includes("auto") || nome.includes("veículo") || nome.includes("veiculo") || nome.includes("carro")) return "auto";
  if (slug.includes("consorcio") || slug.includes("consórcio") || nome.includes("consórcio") || nome.includes("consorcio")) return "consorcio";

  return null;
}

// Termos sem acento: a comparação normaliza os dois lados.

// Próximo passo concreto de compra/contratação.
export const TERMOS_INTENCAO_FORTE = [
  "visita", "visitar", "agendar", "agendamento", "agendado", "agendada",
  "marcar horario", "marcar um horario",
  "simulacao", "simular", "financiamento", "financiar", "proposta",
  "contratar", "contratacao", "fechar negocio", "fechar o negocio", "fechar o plano",
  "fechar contrato", "quero fechar", "comprar", "compra", "adquirir", "assinar",
  "forma de pagamento", "link de pagamento", "pix", "boleto", "fazer o pedido", "fazer pedido"
];

// Perguntar preço é interesse, não decisão — pesa bem menos que intenção.
export const TERMOS_INTERESSE_PRECO = [
  "valor", "preco", "parcela", "orcamento", "mensalidade", "cotacao",
  "quanto custa", "quanto fica", "quanto sai"
];

// "hoje"/"rápido" soltos ficaram de fora: "hoje não posso", "uma pergunta
// rápida" não são urgência.
export const TERMOS_URGENCIA = [
  "urgente", "urgencia", "o quanto antes", "quanto antes", "mais rapido possivel",
  "mais breve possivel", "imediato", "imediata", "imediatamente", "hoje mesmo",
  "ainda hoje", "agora mesmo", "essa semana", "esta semana", "nessa semana",
  "nesta semana", "pra ja", "para ja", "preciso logo"
];

export const TERMOS_PREPARO_FINANCEIRO = [
  "renda", "credito", "fgts", "pre aprovado", "pre aprovada", "pre aprovacao",
  "a vista", "entrada", "dinheiro guardado", "tenho o valor"
];

export const TERMOS_BAIXO_INTERESSE = [
  "nao responde", "nao respondeu", "nao atende", "sem interesse", "nao tenho interesse",
  "perdi o interesse", "nao me interessa", "nao quero mais", "nao quero receber",
  "desistiu", "desisti", "so pesquisando", "apenas pesquisando", "so pesquisa",
  "so curiosidade", "por curiosidade", "so olhando", "numero errado", "foi engano",
  "nao solicitei", "nao pedi", "nao preenchi", "nao me cadastrei", "nao fiz cadastro",
  "pare de mandar", "parar de mandar", "nao mande mais", "nao me mande"
];

// Frases que só são desinteresse quando são a resposta inteira — "não quero"
// dentro de "não quero plano caro" é preferência, não recusa.
export const FRASES_RECUSA_INTEIRA = [
  "nao quero", "nao quero obrigado", "nao quero obrigada", "nao obrigado", "nao obrigada"
];

// ── Observação do corretor ──────────────────────────────────────────────
// As listas acima são a fala do cliente, em primeira pessoa ("não tenho
// interesse", "quero fechar"). O corretor escreve em terceira ("não tem
// interesse", "quer fechar", "comprou no cartão"). Estas listas valem SÓ
// para leads.observacao: na fala do cliente, "comprou" é "minha irmã comprou
// com vocês", não intenção dele. Um "quente" falso vira QualifiedLead na
// Meta e ensina o algoritmo a buscar o público errado — termo ambíguo ficou
// de fora, e a observação ainda passa por guardas próprias (ver
// opcoesObservacao e perdeuParaConcorrencia).

export const OBS_TERMOS_INTENCAO_FORTE = [
  "quer fechar", "vai fechar", "quer comprar", "vai comprar", "quer contratar", "vai contratar",
  "quer assinar", "vai assinar", "quer adquirir", "quer marcar", "vai marcar",
  "decidiu comprar", "decidiu fechar", "decidiu contratar",
  "pronto para fechar", "pronta para fechar", "pronto pra fechar", "pronta pra fechar",
  "pediu o link", "pediu link", "pediu o contrato", "pediu contrato",
  "aceitou a proposta", "aceitou proposta", "aprovou a proposta", "aceitou o orcamento", "aprovou o orcamento",
  "enviou os documentos", "mandou os documentos", "enviou documentos", "mandou documentos",
  "enviou a documentacao", "mandou a documentacao",
  // Negócio feito. "fechou" sozinho fica de fora ("fechou a empresa", "fechou
  // o CNPJ" num plano PME); só com o objeto da venda.
  "comprou", "contratou", "assinou", "adquiriu", "pagou", "agendou",
  "fechou negocio", "fechou o negocio", "fechou o plano", "fechou o contrato", "fechou contrato",
  "fechou a compra", "fechou o pedido", "fechou a venda", "fechou o pacote", "fechou o curso",
  "fechou a matricula", "fechou a cota", "fechou comigo", "fechou conosco", "fechou com a gente",
  "fez o pagamento", "efetuou o pagamento", "realizou o pagamento", "fez a compra", "realizou a compra",
  "marcou visita", "marcou a visita", "marcou consulta", "marcou a consulta",
  "marcou avaliacao", "marcou a avaliacao"
];

// "pressa" solto ficou de fora: "nenhuma pressa" não tem negador conhecido.
export const OBS_TERMOS_URGENCIA = [
  "tem pressa", "com pressa", "muita pressa", "precisa logo", "quer logo",
  "quer resolver logo", "precisa resolver logo", "precisa rapido",
  "precisa pra hoje", "precisa para hoje", "quer pra hoje", "quer para hoje"
];

export const OBS_TERMOS_PREPARO_FINANCEIRO = [
  "tem o valor", "tem o dinheiro", "tem dinheiro", "dinheiro em maos", "dinheiro na mao",
  "no cartao", "tem como pagar", "consegue pagar", "boa condicao financeira",
  "aprovado no banco", "aprovada no banco"
];

export const OBS_TERMOS_BAIXO_INTERESSE = [
  // desinteresse
  "nao tem interesse", "nao tem mais interesse", "nao possui interesse", "perdeu o interesse",
  "perdeu interesse", "nao se interessou", "nao demonstrou interesse", "desinteressado",
  "desinteressada", "desistencia", "nao precisa mais",
  "nao quer mais", "nao quer saber", "nao quer comprar", "nao quer fechar", "nao quer contratar",
  "nao quer seguir", "nao quer continuar", "nao quer receber", "nao quer ser contatado",
  "nao quer ser contatada", "nao quis seguir", "nao quis continuar", "nao quis fechar",
  "nao quis comprar", "nao quis contratar", "nao vai comprar", "nao vai fechar",
  "nao vai contratar", "nao vai seguir",
  "recusou a proposta", "recusou proposta", "rejeitou a proposta",
  "cancelou a compra", "cancelou o pedido", "pediu cancelamento", "pediu para cancelar", "pediu pra cancelar",
  // preço / dinheiro
  "achou caro", "achou muito caro", "achou alto", "achou o valor alto", "achou o preco alto",
  "achou o valor caro", "achou o preco caro", "achou salgado", "muito caro", "caro demais",
  "sem condicoes", "sem condicao", "nao tem condicoes", "nao tem condicao", "sem dinheiro",
  "nao tem dinheiro", "nao tem como pagar", "nao consegue pagar", "nao pode pagar",
  "fora do orcamento", "acima do orcamento", "nao cabe no bolso", "nao cabe no orcamento",
  "nome sujo", "negativado", "negativada", "restricao no nome",
  "credito negado", "credito reprovado", "financiamento negado", "financiamento reprovado",
  "reprovado no banco", "reprovada no banco",
  // sem resposta
  "parou de responder", "deixou de responder", "nao retorna", "nao retornou", "nao deu retorno",
  "sem retorno", "sem resposta", "nao atendeu", "caixa postal", "sumiu", "ignorou", "ignorando",
  "bloqueou", "vacuo", "nao compareceu", "nao apareceu",
  "faltou na visita", "faltou a visita", "faltou na consulta", "faltou a consulta",
  // contato errado / não pediu
  "numero nao existe", "numero inexistente", "numero invalido", "telefone errado",
  "telefone invalido", "pessoa errada", "nao preencheu", "nao se cadastrou", "nao fez cadastro",
  "nao fez o cadastro", "nao solicitou", "nao pediu contato", "nao pediu nada", "que nao pediu",
  // pediu pra sair
  "nao ligar mais", "nao mandar mais", "nao entrar mais em contato", "nao entrar em contato",
  "pediu para parar", "pediu pra parar", "remover o numero", "remover o contato", "remover da lista",
  "tirar da lista", "tirar o numero", "excluir o numero", "excluir o contato", "excluir os dados",
  "apagar os dados", "ser removido", "ser removida", "descadastrar", "descadastro",
  // só olhando
  "so estava pesquisando", "so queria saber", "so queria informacao", "so queria informacoes",
  // concorrência dita sem verbo de compra (o resto: perdeuParaConcorrencia)
  "foi para a concorrencia", "foi pra concorrencia", "foi para concorrencia", "optou pela concorrencia"
];

// Recusa que só vale como oração inteira, depois de tirar o sujeito
// ("Cliente disse que não quer." conta; "não quer plano caro" é preferência).
export const OBS_FRASES_RECUSA_INTEIRA = [
  "nao quer", "nao quis", "nao quer nao", "recusou", "nao gostou", "nao curtiu"
];

// Palavras-chave reais por nicho, usadas pela pontuação por regras
// (calcularScoreLead) — derivadas dos "qualificadores" que contextoNicho já
// usa nos prompts de IA. Só somam quando o termo não é um dos genéricos acima
// (senão "financiamento" contaria duas vezes em imóveis).
export const VOCABULARIO_NICHO: Record<ChaveNicho, string[]> = {
  imoveis: ["financiamento", "entrada", "visita", "aluguel", "condominio", "escritura", "metragem", "iptu", "chaves"],
  // cnpj/mei: plano empresarial (PME) é o que os formulários reais de saúde
  // qualificam ("Você possui CNPJ?").
  saude: ["cobertura", "sinistro", "carencia", "reembolso", "internacao", "operadora", "mensalidade", "dependente", "cnpj", "mei"],
  suplementos: ["assinatura", "recorrencia", "whey", "creatina", "treino", "academia", "hipertrofia", "emagrecimento", "dose"],
  saas: ["implantacao", "licenca", "usuarios", "integracao", "trial", "onboarding"],
  higienizacao: ["estofado", "colchao", "carpete", "tapete", "sofa", "acaro", "mofo", "pos obra", "agendamento", "orcamento"],
  telecom: ["internet dedicada", "link dedicado", "firewall", "pabx", "ramal", "hotspot", "wifi corporativo", "uptime", "sla", "provedor", "fornecedor"],
  cursos_online: ["curso online", "aula gravada", "aula ao vivo", "certificado", "acesso vitalicio", "plataforma de ensino", "parcelamento", "nova profissao", "renda extra", "inscricao", "modulo"],
  faculdade_universidade: ["matricula", "vestibular", "enem", "bolsa", "mensalidade", "graduacao", "bacharelado", "tecnologo", "ead", "campus", "transferencia", "segunda graduacao"],
  dentista: ["consulta", "avaliacao", "implante", "aparelho", "ortodontia", "clareamento", "faceta", "lente de contato dental", "canal", "protese", "extracao", "dor de dente"],
  educacao: ["matricula", "turma", "bolsa", "certificado", "presencial", "carga horaria", "professor", "aula"],
  auto: ["seminovo", "revisao", "test drive", "quilometragem", "troca", "financiamento", "entrada", "placa", "laudo"],
  consorcio: ["carta de credito", "contemplacao", "lance", "grupo", "cota", "assembleia"]
};

const NEGADORES = new Set(["nao", "sem", "nunca", "nem", "jamais"]);

// A negação não atravessa conjunção: "não sei, mas quero visitar" conta.
const QUEBRAS_NEGACAO = new Set(["mas", "porem", "contudo", "entao", "e", "pois", "porque"]);

// "não" alcança o verbo mais adiante ("não sei se vou comprar"); "sem" só o
// que vem logo depois ("sem entrada" nega, "sem compromisso quero agendar" não).
const JANELA_NEGACAO = 5;
const JANELA_SEM = 2;

// Grafias de "não" comuns no WhatsApp.
const SINONIMOS_NAO = new Set(["n", "nn", "naum", "nao"]);

export function normalizarTextoScore(valor: unknown): string {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function tokenizar(trecho: string): string[] {
  const tokens = trecho.split(/[^a-z0-9]+/).filter(Boolean);
  // "n" seguido de número é "nº" de endereço, não "não".
  return tokens.map((token, i) =>
    SINONIMOS_NAO.has(token) && !(token === "n" && /^\d/.test(tokens[i + 1] || ""))
      ? "nao"
      : token
  );
}

// Pontuação separa orações: "Não. Quero visitar" não é "não quero visitar".
function clausulas(texto: string): string[][] {
  return normalizarTextoScore(texto)
    .split(/[.,;:!?\n\r()\[\]"]+/)
    .map(tokenizar)
    .filter(tokens => tokens.length > 0);
}

function tokenCasa(tokenTexto: string, tokenTermo: string, ultimo: boolean) {
  if (tokenTexto === tokenTermo) return true;
  // Plural simples só na última palavra do termo ("visitas", "parcelas").
  return ultimo && (tokenTexto === `${tokenTermo}s` || tokenTexto === `${tokenTermo}es`);
}

function negadoAntes(tokens: string[], inicio: number) {
  for (let i = inicio - 1; i >= 0 && i >= inicio - JANELA_NEGACAO; i--) {
    if (QUEBRAS_NEGACAO.has(tokens[i])) return false;
    if (tokens[i] === "sem") {
      if (inicio - i <= JANELA_SEM) return true;
      continue;
    }
    if (NEGADORES.has(tokens[i])) return true;
  }
  return false;
}

// Guardas extras só para sinal positivo lido na observação (opcoesObservacao):
// - "já contratou plano" é quem já tem plano (talvez com outro) e "quase
//   fechou" é quem não fechou — o verbo de negócio feito não conta depois de
//   "já"/"quase";
// - "financiamento negado", "visita cancelada", "proposta recusada": o termo
//   seguido do resultado negativo não conta;
// - "desistiu da compra", "cancelou a visita": verbo de desistência antes do
//   termo nega como o "não" (mesma janela, mesma quebra por conjunção).
type OpcoesBusca = { observacao?: boolean };

const VERBOS_NEGOCIO_FEITO = new Set(["comprou", "fechou", "contratou", "assinou", "adquiriu"]);
const MODIFICADORES_NAO_FEITO = new Set(["ja", "quase"]);
const RESULTADO_NEGATIVO = new Set([
  "negado", "negada", "negados", "negadas", "reprovado", "reprovada", "recusado", "recusada",
  "cancelado", "cancelada", "cancelados", "canceladas", "desmarcado", "desmarcada"
]);
const VERBOS_DESISTENCIA = new Set([
  "desistiu", "desistindo", "cancelou", "cancelando", "recusou", "rejeitou", "desmarcou"
]);

function desistenciaAntes(tokens: string[], inicio: number) {
  for (let i = inicio - 1; i >= 0 && i >= inicio - JANELA_NEGACAO; i--) {
    if (QUEBRAS_NEGACAO.has(tokens[i])) return false;
    if (VERBOS_DESISTENCIA.has(tokens[i])) return true;
  }
  return false;
}

function termoNaClausula(tokens: string[], termo: string[], opcoes: OpcoesBusca = {}) {
  // Termo que já começa negando ("sem interesse", "não responde") não passa
  // pela checagem de negação — senão "não, não tenho interesse" se anularia.
  const checaNegacao = !NEGADORES.has(termo[0]);
  const checaFeito = opcoes.observacao && VERBOS_NEGOCIO_FEITO.has(termo[0]);

  for (let i = 0; i + termo.length <= tokens.length; i++) {
    const casou = termo.every((t, j) => tokenCasa(tokens[i + j], t, j === termo.length - 1));
    if (!casou) continue;
    if (checaNegacao && negadoAntes(tokens, i)) continue;
    if (checaFeito && MODIFICADORES_NAO_FEITO.has(tokens[i - 1])) continue;
    if (opcoes.observacao && RESULTADO_NEGATIVO.has(tokens[i + termo.length])) continue;
    if (opcoes.observacao && desistenciaAntes(tokens, i)) continue;
    return true;
  }
  return false;
}

function termoEmClausulas(partes: string[][], termo: string, opcoes: OpcoesBusca = {}) {
  const tokensTermo = tokenizar(normalizarTextoScore(termo));
  return tokensTermo.length > 0 && partes.some(tokens => termoNaClausula(tokens, tokensTermo, opcoes));
}

// Termos da lista presentes no texto (na ordem da lista, sem repetir).
export function encontrarTermos(texto: string, termos: string[]): string[] {
  const partes = clausulas(texto);
  if (!partes.length) return [];

  return termos.filter(termo => termoEmClausulas(partes, termo));
}

function recusaInteira(partes: string[][]): string[] {
  const frases = new Set(FRASES_RECUSA_INTEIRA.map(f => tokenizar(f).join(" ")));
  return partes
    .map(tokens => tokens.join(" "))
    .filter(clausula => frases.has(clausula))
    .slice(0, 1);
}

// Sujeito e verbo de relato que o corretor põe antes da recusa: "Cliente
// disse que não quer" → "não quer".
const PREFIXOS_RELATO_OBS = new Set([
  "o", "a", "cliente", "lead", "ele", "ela", "disse", "falou", "diz", "informou", "respondeu", "que"
]);

function recusaInteiraObservacao(partes: string[][]): string[] {
  const frases = new Set(OBS_FRASES_RECUSA_INTEIRA.map(f => tokenizar(f).join(" ")));
  return partes
    .map(tokens => {
      let i = 0;
      while (i < tokens.length - 1 && PREFIXOS_RELATO_OBS.has(tokens[i])) i++;
      return tokens.slice(i).join(" ");
    })
    .filter(clausula => frases.has(clausula))
    .slice(0, 1);
}

// "Comprou com outra corretora", "fechou com o concorrente", "optou por
// outra empresa": verbo de negócio seguido (até JANELA_CONCORRENCIA palavras)
// de concorrência — ou de "outro/outra" + quem vende ("outra operadora",
// "outro lugar"), ou de "com/em/por outro" no fim da oração ("fechou com
// outro."). "Comprou outro pote" (de novo, com a gente) não é concorrência.
// A oração inteira deixa de dar sinal positivo e conta como desinteresse.
const VERBOS_NEGOCIO = new Set([
  "comprou", "fechou", "contratou", "assinou", "adquiriu", "optou", "escolheu", "preferiu",
  "comprar", "fechar", "contratar", "assinar", "comprando", "fechando", "contratando",
  "comprado", "fechado", "contratado"
]);
const PALAVRAS_CONCORRENCIA = new Set(["concorrencia", "concorrente", "concorrentes"]);
const OUTRO = new Set(["outro", "outra", "outros", "outras"]);
const QUEM_VENDE = new Set([
  "corretor", "corretora", "corretores", "imobiliaria", "empresa", "loja", "operadora",
  "concessionaria", "clinica", "consultorio", "consultor", "consultora", "vendedor", "vendedora",
  "lugar", "site", "fornecedor", "escola", "faculdade", "administradora", "marca", "dentista",
  "profissional", "provedor", "plataforma"
]);
const PREPOSICOES_OUTRO_FINAL = new Set(["com", "em", "por", "no", "na", "pelo", "pela"]);
const JANELA_CONCORRENCIA = 6;

function perdeuParaConcorrencia(tokens: string[]): boolean {
  for (let i = 0; i < tokens.length; i++) {
    if (!VERBOS_NEGOCIO.has(tokens[i]) || negadoAntes(tokens, i)) continue;

    for (let j = i + 1; j < tokens.length && j <= i + JANELA_CONCORRENCIA; j++) {
      if (PALAVRAS_CONCORRENCIA.has(tokens[j])) return true;
      if (!OUTRO.has(tokens[j])) continue;
      const depois = tokens[j + 1];
      if (depois === undefined ? PREPOSICOES_OUTRO_FINAL.has(tokens[j - 1]) : QUEM_VENDE.has(depois)) {
        return true;
      }
    }
  }
  return false;
}

export const TERMO_PERDA_CONCORRENCIA = "fechou com a concorrencia";

const OPCOES_OBSERVACAO: OpcoesBusca = { observacao: true };

type PartesTextoLead = {
  fala: string[][];          // respostas do formulário + fala do cliente
  observacao: string[][];    // todas as orações da observação
  observacaoPositiva: string[][]; // sem as orações de perda para a concorrência
  perdeuParaConcorrencia: boolean;
};

function partesTextoDoLead(lead: any): PartesTextoLead {
  const observacao = clausulas(lead?.observacao);
  const observacaoPositiva = observacao.filter(tokens => !perdeuParaConcorrencia(tokens));
  return {
    fala: [
      ...clausulas(textoRespostasPontuaveis(lead?.respostas_qualificacao)),
      ...clausulas(lead?.whatsapp_transcricao_cliente)
    ],
    observacao,
    observacaoPositiva,
    perdeuParaConcorrencia: observacaoPositiva.length < observacao.length
  };
}

// Sinal positivo: as listas de sempre valem para a fala e para a observação
// (com as guardas dela); as OBS_* só para a observação.
function sinalPositivo(partes: PartesTextoLead, termos: string[], termosObs: string[] = []): string[] {
  const achados = termos.filter(termo =>
    termoEmClausulas(partes.fala, termo) ||
    termoEmClausulas(partes.observacaoPositiva, termo, OPCOES_OBSERVACAO)
  );
  const daObservacao = termosObs.filter(termo =>
    !achados.includes(termo) && termoEmClausulas(partes.observacaoPositiva, termo, OPCOES_OBSERVACAO)
  );
  return [...achados, ...daObservacao];
}

function sinalDesinteresse(partes: PartesTextoLead): string[] {
  const todas = [...partes.observacao, ...partes.fala];
  const achados = [
    ...TERMOS_BAIXO_INTERESSE.filter(termo => termoEmClausulas(todas, termo)),
    ...recusaInteira(todas),
    ...OBS_TERMOS_BAIXO_INTERESSE.filter(termo => termoEmClausulas(partes.observacao, termo)),
    ...recusaInteiraObservacao(partes.observacao),
    ...(partes.perdeuParaConcorrencia ? [TERMO_PERDA_CONCORRENCIA] : [])
  ];
  return [...new Set(achados)];
}

export type SinaisTextoLead = {
  intencao: string[];
  preco: string[];
  urgencia: string[];
  preparo: string[];
  desinteresse: string[];
  nicho: string[];
  chaveNicho: ChaveNicho | null;
};

// Termos que pontuam o lead, por grupo. É a mesma leitura usada pelo score
// (calcularScoreLead) e pelos sinais da análise da IA (detectarSinaisIA).
export function sinaisTextoDoLead(lead: any): SinaisTextoLead {
  const partes = partesTextoDoLead(lead);
  const chaveNicho = detectarChaveNicho(lead);

  let nicho: string[] = [];
  if (chaveNicho) {
    // Termo do nicho só soma quando não é um dos genéricos (senão
    // "financiamento" contaria duas vezes em imóveis).
    const genericos = new Set([
      ...TERMOS_INTENCAO_FORTE, ...TERMOS_INTERESSE_PRECO, ...TERMOS_URGENCIA, ...TERMOS_PREPARO_FINANCEIRO
    ]);
    nicho = sinalPositivo(partes, VOCABULARIO_NICHO[chaveNicho].filter(termo => !genericos.has(termo)));
  }

  return {
    intencao: sinalPositivo(partes, TERMOS_INTENCAO_FORTE, OBS_TERMOS_INTENCAO_FORTE),
    preco: sinalPositivo(partes, TERMOS_INTERESSE_PRECO),
    urgencia: sinalPositivo(partes, TERMOS_URGENCIA, OBS_TERMOS_URGENCIA),
    preparo: sinalPositivo(partes, TERMOS_PREPARO_FINANCEIRO, OBS_TERMOS_PREPARO_FINANCEIRO),
    desinteresse: sinalDesinteresse(partes),
    nicho,
    chaveNicho
  };
}

const AFIRMATIVAS = new Set([
  "sim", "s", "ss", "yes", "claro", "quero", "tenho", "pretendo", "preciso",
  "positivo", "isso", "exato", "ok", "ja", "certeza", "com"
]);

// "sim" só tem sentido junto da pergunta; "não" anula a pergunta; resposta
// aberta vale pelo que o lead escreveu.
function respostaAfirmativa(resposta: string) {
  const tokens = clausulas(resposta).flat();
  if (!tokens.length || tokens.some(t => NEGADORES.has(t))) return false;
  if (tokens[0] === "com") return tokens[1] === "certeza";
  return AFIRMATIVAS.has(tokens[0]);
}

export function textoRespostasPontuaveis(respostas: unknown): string {
  if (!Array.isArray(respostas)) return "";

  return respostas
    .map((item: any) => {
      const pergunta = String(item?.pergunta ?? "");
      const resposta = String(item?.resposta ?? "");
      if (!resposta.trim()) return "";
      return respostaAfirmativa(resposta) ? `${pergunta}. ${resposta}` : resposta;
    })
    .filter(Boolean)
    .join(". ");
}

// Tudo que é sinal do lead (e só do lead). Usado pelo score e pelos sinais
// exibidos na análise da IA.
export function textoSinaisDoLead(lead: any): string {
  return [
    lead?.observacao,
    textoRespostasPontuaveis(lead?.respostas_qualificacao),
    lead?.whatsapp_transcricao_cliente
  ]
    .filter(Boolean)
    .join(". ");
}

function listarTermos(termos: string[]) {
  return termos.slice(0, 3).map(t => `"${t}"`).join(", ");
}

export const PONTOS_SCORE_QUENTE = 70;
export const PONTOS_SCORE_MORNO = 35;

// 🔥 SCORE AUTOMÁTICO
export function calcularScoreLead(lead: any) {

  // 🔥 SCORE MANUAL
  if (lead?.score_manual) {
    return {
      score: lead.score_manual,
      pontos: null,
      base: ["Score definido manualmente"]
    };
  }

  let pontos = 0;
  const base: string[] = [];
  const sinais = sinaisTextoDoLead(lead);

  // 🆕 Lead novo
  pontos += 10;
  base.push("+10 Lead recém capturado");

  if (lead?.telefone) {
    pontos += 10;
    base.push("+10 Telefone informado");
  }

  if (lead?.email) {
    pontos += 5;
    base.push("+5 Email informado");
  }

  if (lead?.status === "primeiro_contato") {
    pontos += 15;
    base.push("+15 Atendimento iniciado");
  }

  if (lead?.status === "em_conversa") {
    pontos += 30;
    base.push("+30 Lead em conversa");
  }

  if (lead?.status === "fechado") {
    pontos += 60;
    base.push("+60 Lead fechado");
  }

  if (lead?.status === "perdido") {
    pontos -= 40;
    base.push("-40 Lead marcado como perdido");
  }

  const { intencao, preco, urgencia, preparo, desinteresse, nicho: doNicho, chaveNicho } = sinais;

  if (intencao.length) {
    pontos += 30;
    base.push(`+30 Intenção forte do lead: ${listarTermos(intencao)}`);
  }

  if (preco.length) {
    pontos += 10;
    base.push(`+10 Lead perguntou sobre preço/condições: ${listarTermos(preco)}`);
  }

  if (urgencia.length) {
    pontos += 20;
    base.push(`+20 Lead demonstra urgência: ${listarTermos(urgencia)}`);
  }

  if (preparo.length) {
    pontos += 15;
    base.push(`+15 Lead indica preparo financeiro: ${listarTermos(preparo)}`);
  }

  if (desinteresse.length) {
    pontos -= 30;
    base.push(`-30 Lead indica baixo interesse: ${listarTermos(desinteresse)}`);
  }

  // 🤖 Julgamento da IA sobre a conversa do WhatsApp (critérios do nicho —
  // ver classificacao-conversa.ts). Pesa como intenção forte: qualifica quem
  // se expressou sem as palavras-chave e derruba falso positivo de quem usou
  // a palavra mas mostrou que não tem intenção. Só é salvo quando a IA tem
  // confiança alta.
  const avaliacaoIA = lerQualificacaoIA(lead?.ia_qualificacao);
  if (avaliacaoIA) {
    const detalhe = avaliacaoIA.motivo ? `: ${avaliacaoIA.motivo}` : "";
    if (avaliacaoIA.resultado === "qualificado") {
      pontos += 30;
      base.push(`+30 IA avaliou a conversa: lead qualificado${detalhe}`);
    } else {
      pontos -= 30;
      base.push(`-30 IA avaliou a conversa: lead não qualificado${detalhe}`);
    }
  }

  // 🔄 Lead repetido
  if (lead?.repetido) {
    pontos += 20;
    base.push("+20 Lead retornou novamente");
  }

  // 🎯 Sinal específico do nicho do lead (imóveis, saúde, suplementos...) —
  // além das regras genéricas acima, cada nicho tem seu próprio vocabulário
  // de intenção forte (ver VOCABULARIO_NICHO).
  if (chaveNicho && doNicho.length) {
    pontos += 20;
    base.push(`+20 Sinal específico do nicho (${lead?.nicho_nome || chaveNicho}): ${listarTermos(doNicho)}`);
  }

  // 🔥 Classificação final
  let score = "frio";

  if (pontos >= PONTOS_SCORE_QUENTE) {
    score = "quente";
  } else if (pontos >= PONTOS_SCORE_MORNO) {
    score = "morno";
  }

  return { score, pontos, base };
}
