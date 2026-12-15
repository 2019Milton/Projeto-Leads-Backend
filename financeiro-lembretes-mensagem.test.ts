import { expect, test } from "bun:test";
import {
  formatarValorBRL,
  montarDetalheItens,
  montarMensagemLembrete,
} from "./financeiro-lembretes-mensagem";

const brl = (valor: number) => formatarValorBRL(valor);

const linhaBase = {
  nome: "Peterson Costa",
  valor: "500.00",
  vencimento_formatado: "15/12/2026",
  pix_chave: "11933842509",
  pix_tipo: "cpf",
  observacao: null,
};

const porCliente = [
  {
    tipo: "clientes",
    descricao: "Cliente gerenciado — Neuvitta Suplementos",
    cliente_id: 30,
    quantidade: "1.00",
    valor_unitario: "250.00",
    valor_total: "250.00",
    detalhes: { clientes: [{ cliente_id: 30, nome: "Neuvitta Suplementos", email: null }] },
  },
  {
    tipo: "clientes",
    descricao: "Cliente gerenciado — Yahava Medicina Estética",
    cliente_id: 33,
    quantidade: "1.00",
    valor_unitario: "250.00",
    valor_total: "250.00",
    detalhes: { clientes: [{ cliente_id: 33, nome: "Yahava Medicina Estética", email: null }] },
  },
];

test("lançamento por cliente lista cada cliente com seu valor entre o valor e o PIX", () => {
  const msg = montarMensagemLembrete({ ...linhaBase, dias_atraso: 0 }, porCliente);
  expect(msg).toBe(
    "⚠️ *Vencimento hoje*\n\n" +
      "Olá, Peterson! Sua cobrança da Plataforma de Leads vence *hoje, 15/12/2026*.\n\n" +
      "💰 *Valor:* " + brl(500) + "\n\n" +
      "🧾 *Valor por cliente (2 clientes):*\n" +
      "• Neuvitta Suplementos: " + brl(250) + "\n" +
      "• Yahava Medicina Estética: " + brl(250) + "\n\n" +
      "🔑 *PIX (CPF):* 11933842509\n\n" +
      "Após o pagamento, envie o comprovante no menu *Financeiro* da plataforma. " +
      "Assim que o comprovante for enviado, estes lembretes param automaticamente."
  );
});

test("sem itens a mensagem continua igual à de antes", () => {
  const msg = montarMensagemLembrete({ ...linhaBase, dias_atraso: -1 }, []);
  expect(msg).toBe(
    "🔔 *Lembrete de vencimento*\n\n" +
      "Olá, Peterson! Sua cobrança da Plataforma de Leads vence *amanhã, 15/12/2026*.\n\n" +
      "💰 *Valor:* " + brl(500) + "\n" +
      "🔑 *PIX (CPF):* 11933842509\n\n" +
      "Após o pagamento, envie o comprovante no menu *Financeiro* da plataforma. " +
      "Assim que o comprovante for enviado, estes lembretes param automaticamente."
  );
  expect(montarMensagemLembrete({ ...linhaBase, dias_atraso: -1 })).toBe(msg);
});

test("um cliente só usa o singular; sem PIX nem observação não sobra linha em branco", () => {
  const msg = montarMensagemLembrete(
    { ...linhaBase, dias_atraso: 3, pix_chave: null },
    [porCliente[0]]
  );
  expect(msg).toContain("🚨 *Pagamento pendente*");
  expect(msg).toContain("está pendente há *3 dias*");
  expect(msg).toContain(
    "🧾 *Valor por cliente (1 cliente):*\n• Neuvitta Suplementos: " + brl(250) + "\n\nApós o pagamento"
  );
});

test("sem nome no detalhe usa a descrição sem o prefixo", () => {
  const detalhe = montarDetalheItens([{ ...porCliente[0], detalhes: null }]);
  expect(detalhe).toBe("🧾 *Valor por cliente (1 cliente):*\n• Neuvitta Suplementos: " + brl(250));
});

test("fatura automática mostra cada item e os clientes do item de clientes", () => {
  const detalhe = montarDetalheItens([
    {
      tipo: "mensalidade",
      descricao: "Mensalidade da plataforma — novembro de 2026",
      cliente_id: null,
      quantidade: 1,
      valor_unitario: 100,
      valor_total: 100,
    },
    {
      tipo: "clientes",
      descricao: "Clientes gerenciados (2)",
      cliente_id: null,
      quantidade: 2,
      valor_unitario: 50,
      valor_total: 100,
      detalhes: { clientes: [{ cliente_id: 1, nome: "Ana" }, { cliente_id: 2, nome: null, email: "b@x.com" }] },
    },
    {
      tipo: "desconto",
      descricao: "Desconto inicial (mês 1 de 3)",
      cliente_id: null,
      quantidade: 1,
      valor_unitario: -20,
      valor_total: -20,
    },
  ]);
  expect(detalhe).toBe(
    "🧾 *Detalhamento:*\n" +
      "• Mensalidade da plataforma — novembro de 2026: " + brl(100) + "\n" +
      "• Clientes gerenciados (2): " + brl(100) + "\n" +
      "   ◦ Ana: " + brl(50) + "\n" +
      "   ◦ b@x.com: " + brl(50) + "\n" +
      "• Desconto inicial (mês 1 de 3): " + brl(-20)
  );
});

test("lista muito longa é cortada com aviso do restante", () => {
  const muitos = Array.from({ length: 45 }, (_, i) => ({
    ...porCliente[0],
    cliente_id: i + 1,
    detalhes: { clientes: [{ cliente_id: i + 1, nome: "Cliente " + (i + 1) }] },
  }));
  const linhas = montarDetalheItens(muitos).split("\n");
  expect(linhas[0]).toBe("🧾 *Valor por cliente (45 clientes):*");
  expect(linhas.length).toBe(31);
  expect(linhas[29]).toBe("• Cliente 29: " + brl(250));
  expect(linhas[30]).toBe("• … e mais 16 no menu *Financeiro*");
});
