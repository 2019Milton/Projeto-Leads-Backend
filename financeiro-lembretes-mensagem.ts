// Texto dos lembretes de cobrança por WhatsApp (D-1, D0 e atraso). Fica separado do
// agendador (financeiro-lembretes.ts, que inicia sozinho ao ser importado) para poder
// ser testado.

export type ItemLembrete = {
  tipo: string;
  descricao: string;
  cliente_id: number | string | null;
  quantidade: number | string;
  valor_unitario: number | string;
  valor_total: number | string;
  detalhes?: any;
};

const PIX_TIPO_LABEL: Record<string, string> = {
  cpf: "CPF",
  cnpj: "CNPJ",
  email: "E-mail",
  telefone: "Telefone",
  aleatoria: "Chave aleatória",
};

// Acima disso a mensagem fica comprida demais para o WhatsApp; o resto está no Financeiro.
const MAX_LINHAS_DETALHE = 30;

export function formatarValorBRL(valor: unknown): string {
  return Number(valor || 0).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

function textoLimpo(valor: unknown): string {
  return String(valor ?? "").replace(/\s+/g, " ").trim();
}

function ehLinhaDeCliente(item: ItemLembrete): boolean {
  return item.tipo === "clientes" && item.cliente_id !== null && item.cliente_id !== undefined;
}

function nomeDoCliente(item: ItemLembrete): string {
  const doDetalhe = textoLimpo(item.detalhes?.clientes?.[0]?.nome);
  if (doDetalhe) return doDetalhe;
  return textoLimpo(item.descricao).replace(/^Cliente gerenciado\s*[—-]\s*/, "") || "Cliente";
}

// Mesmo detalhe que o gestor vê no Financeiro: uma linha por cliente no lançamento
// "valor por cliente"; na fatura automática, cada item e, nos clientes, os nomes.
export function montarDetalheItens(itens: ItemLembrete[] | null | undefined): string {
  const lista = Array.isArray(itens) ? itens : [];
  if (!lista.length) return "";

  const linhas: string[] = [];
  const porCliente = lista.filter(ehLinhaDeCliente).length;
  const titulo =
    porCliente === lista.length
      ? "🧾 *Valor por cliente (" + porCliente + " " + (porCliente === 1 ? "cliente" : "clientes") + "):*"
      : "🧾 *Detalhamento:*";

  for (const item of lista) {
    if (ehLinhaDeCliente(item)) {
      linhas.push("• " + nomeDoCliente(item) + ": " + formatarValorBRL(item.valor_total));
      continue;
    }

    linhas.push("• " + (textoLimpo(item.descricao) || "Item") + ": " + formatarValorBRL(item.valor_total));

    const clientes = item.tipo === "clientes" && Array.isArray(item.detalhes?.clientes) ? item.detalhes.clientes : [];
    for (const cliente of clientes) {
      const nome = textoLimpo(cliente?.nome || cliente?.email) || "Cliente " + textoLimpo(cliente?.cliente_id);
      linhas.push("   ◦ " + nome + ": " + formatarValorBRL(item.valor_unitario));
    }
  }

  if (linhas.length > MAX_LINHAS_DETALHE) {
    const resto = linhas.length - (MAX_LINHAS_DETALHE - 1);
    linhas.splice(MAX_LINHAS_DETALHE - 1);
    linhas.push("• … e mais " + resto + " no menu *Financeiro*");
  }

  return titulo + "\n" + linhas.join("\n");
}

export function montarMensagemLembrete(linha: any, itens?: ItemLembrete[] | null): string {
  const diasAtraso = Number(linha.dias_atraso);
  const nomeCompleto = String(linha.nome || "").trim();
  const primeiroNome = nomeCompleto ? nomeCompleto.split(/\s+/)[0] : "";
  const saudacao = primeiroNome ? "Olá, " + primeiroNome + "!" : "Olá!";

  let titulo = "";
  let situacao = "";

  if (diasAtraso === -1) {
    titulo = "🔔 *Lembrete de vencimento*";
    situacao =
      "Sua cobrança da Plataforma de Leads vence *amanhã, " +
      linha.vencimento_formatado +
      "*.";
  } else if (diasAtraso === 0) {
    titulo = "⚠️ *Vencimento hoje*";
    situacao =
      "Sua cobrança da Plataforma de Leads vence *hoje, " +
      linha.vencimento_formatado +
      "*.";
  } else {
    titulo = "🚨 *Pagamento pendente*";
    situacao =
      "Sua cobrança da Plataforma de Leads venceu em *" +
      linha.vencimento_formatado +
      "* e está pendente há *" +
      diasAtraso +
      " " +
      (diasAtraso === 1 ? "dia" : "dias") +
      "*.";
  }

  const pixTipo = linha.pix_tipo
    ? PIX_TIPO_LABEL[String(linha.pix_tipo)] || String(linha.pix_tipo)
    : "";
  const pix = linha.pix_chave
    ? "\n🔑 *PIX" +
      (pixTipo ? " (" + pixTipo + ")" : "") +
      ":* " +
      String(linha.pix_chave)
    : "";

  const observacao = String(linha.observacao || "").trim();
  const obs = observacao ? "\n📝 " + observacao : "";

  // Com detalhe, ele fica entre o valor e o PIX, separado por linhas em branco.
  const detalhe = montarDetalheItens(itens);
  const blocoDetalhe = detalhe ? "\n\n" + detalhe + (pix || obs ? "\n" : "") : "";

  return (
    titulo +
    "\n\n" +
    saudacao +
    " " +
    situacao +
    "\n\n💰 *Valor:* " +
    formatarValorBRL(linha.valor) +
    blocoDetalhe +
    pix +
    obs +
    "\n\nApós o pagamento, envie o comprovante no menu *Financeiro* da plataforma. " +
    "Assim que o comprovante for enviado, estes lembretes param automaticamente."
  );
}
