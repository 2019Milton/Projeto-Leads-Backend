import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  etapaFunilFormularioMeta,
  extrairIdDatasetMeta,
  montarEventoLeadWhatsappMeta,
  montarEventoMeta,
  nomeSobrenomeMeta,
  valorNegocioLead,
  valorVendaInformado
} from "./eventos-meta";

test("id do dataset da conta do WhatsApp: aceita { id } e { data: [{ id }] }, recusa o resto", () => {
  expect(extrairIdDatasetMeta({ id: "1234567890" })).toBe("1234567890");
  expect(extrairIdDatasetMeta({ id: 1234567890 })).toBe("1234567890");
  expect(extrairIdDatasetMeta({ data: [{ id: "987" }] })).toBe("987");
  expect(extrairIdDatasetMeta({ data: [] })).toBeNull();
  expect(extrairIdDatasetMeta({ error: { message: "sem permissão" } })).toBeNull();
  expect(extrairIdDatasetMeta({ id: "abc" })).toBeNull();
  expect(extrairIdDatasetMeta(null)).toBeNull();
  expect(extrairIdDatasetMeta(undefined)).toBeNull();
});

test("WhatsApp qualificado: LeadSubmitted com os mesmos dados do QualifiedLead", () => {
  const lead = { ctwa_clid: "ARAkLkA8", plataforma: "whatsapp", telefone: "5511987654321", nome: "Ana Souza" };
  const params = { lead, etapa: "Qualified Lead" as const, wabaId: "123", agoraSegundos: 1_790_000_000 };
  const qualificado = montarEventoMeta(params);
  const lead_ = montarEventoLeadWhatsappMeta(params);

  expect(lead_).toEqual({ ...qualificado, event_name: "LeadSubmitted" });
  expect(lead_).toEqual({
    event_name: "LeadSubmitted",
    event_time: 1_790_000_000,
    action_source: "business_messaging",
    messaging_channel: "whatsapp",
    user_data: { ctwa_clid: "ARAkLkA8", whatsapp_business_account_id: "123" }
  });
  // O QualifiedLead em si não muda (nem é alterado pelo LeadSubmitted).
  expect(qualificado.event_name).toBe("QualifiedLead");
  lead_!.user_data.extra = "x";
  expect(qualificado.user_data.extra).toBeUndefined();
});

test("LeadSubmitted só para WhatsApp qualificado: venda, funil, formulário e site ficam como estão", () => {
  const whatsapp = { ctwa_clid: "x", plataforma: "whatsapp" };
  expect(montarEventoLeadWhatsappMeta({ lead: whatsapp, etapa: "Closed Won", wabaId: "1" })).toBeNull();
  expect(montarEventoLeadWhatsappMeta({ lead: whatsapp, etapa: "Contacted", wabaId: "1" })).toBeNull();
  expect(montarEventoLeadWhatsappMeta({ lead: { lead_id: "1234567890123456" }, etapa: "Qualified Lead" })).toBeNull();
  expect(montarEventoLeadWhatsappMeta({ lead: { id: 1, plataforma: "site", origem: "meta" }, etapa: "Qualified Lead" })).toBeNull();
  expect(montarEventoLeadWhatsappMeta({ lead: { id: 1, plataforma: "site", origem: "meta", ctwa_clid: "x" }, etapa: "Qualified Lead" })).toBeNull();
  expect(montarEventoLeadWhatsappMeta({ lead: { plataforma: "whatsapp" }, etapa: "Qualified Lead", wabaId: "1" })).toBeNull();
});

const sha = (valor: string) => createHash("sha256").update(valor).digest("hex");
const ACENTO_AGUDO = String.fromCharCode(0x301);
const E_AGUDO = String.fromCharCode(0xe9);
const A_AGUDO = String.fromCharCode(0xe1);

test("nome do lead de site no formato fn/ln da Meta", () => {
  expect(nomeSobrenomeMeta("  Ana   Paula da Silva-Souza ")).toEqual({ fn: "ana", ln: "silvasouza" });
  expect(nomeSobrenomeMeta("D'" + "Avila Ramos")).toEqual({ fn: "davila", ln: "ramos" });
  // Acento fica e sai na forma composta, venha como vier do navegador.
  expect(nomeSobrenomeMeta("Jose" + ACENTO_AGUDO + " L" + A_AGUDO + "zaro")).toEqual({ fn: "jos" + E_AGUDO, ln: "l" + A_AGUDO + "zaro" });
  expect(nomeSobrenomeMeta("Ana C.")).toEqual({ fn: "ana" });
  expect(nomeSobrenomeMeta("Maria")).toEqual({ fn: "maria" });
  expect(nomeSobrenomeMeta("  ")).toEqual({});
  expect(nomeSobrenomeMeta(null)).toEqual({});
});

const leadSite = {
  id: 7, plataforma: "site", origem: "meta", nome: "Ana Paula Souza", telefone: "(11) 98765-4321",
  atribuicao: { fbc: "fb.1.1.abc" }
};

test("site: nome, sobrenome e país vão com hash em todas as etapas", () => {
  for (const etapa of ["Lead", "Qualified Lead", "Closed Won"] as const) {
    const { user_data } = montarEventoMeta({ lead: leadSite, etapa, agoraSegundos: 1 });
    expect(user_data.fn).toEqual([sha("ana")]);
    expect(user_data.ln).toEqual([sha("souza")]);
    expect(user_data.country).toEqual([sha("br")]);
    expect(user_data.ph).toEqual([sha("5511987654321")]);
  }
});

test("site: sem nome não manda fn/ln; telefone de fora ou incompleto não manda país", () => {
  const semNome = montarEventoMeta({ lead: { ...leadSite, nome: "" }, etapa: "Lead", agoraSegundos: 1 }).user_data;
  expect(semNome.fn).toBeUndefined();
  expect(semNome.ln).toBeUndefined();

  const portugal = montarEventoMeta({ lead: { ...leadSite, telefone: "+351 912 345 678" }, etapa: "Lead", agoraSegundos: 1 }).user_data;
  expect(portugal.ph).toEqual([sha("351912345678")]);
  expect(portugal.country).toBeUndefined();

  const incompleto = montarEventoMeta({ lead: { ...leadSite, telefone: "98765" }, etapa: "Lead", agoraSegundos: 1 }).user_data;
  expect(incompleto.country).toBeUndefined();
});

test("site: telefone com zero à esquerda ou DDD 55 ganha o código do país", () => {
  const comZero = montarEventoMeta({ lead: { ...leadSite, telefone: "011 98765-4321" }, etapa: "Lead", agoraSegundos: 1 }).user_data;
  expect(comZero.ph).toEqual([sha("5511987654321")]);

  const ddd55 = montarEventoMeta({ lead: { ...leadSite, telefone: "(55) 99999-8888" }, etapa: "Lead", agoraSegundos: 1 }).user_data;
  expect(ddd55.ph).toEqual([sha("5555999998888")]);
  expect(ddd55.country).toEqual([sha("br")]);

  const completo = montarEventoMeta({ lead: { ...leadSite, telefone: "+55 55 99999-8888" }, etapa: "Lead", agoraSegundos: 1 }).user_data;
  expect(completo.ph).toEqual([sha("5555999998888")]);
});

test("formulário e WhatsApp continuam sem nome/país (identificador exato basta)", () => {
  const formulario = montarEventoMeta({ lead: { lead_id: "1", nome: "Ana Souza", telefone: "11987654321" }, etapa: "Qualified Lead", agoraSegundos: 1 });
  expect(formulario.user_data).toEqual({ lead_id: "1" });
  const whatsapp = montarEventoMeta({ lead: { ctwa_clid: "x", nome: "Ana Souza", telefone: "5511987654321" }, etapa: "Qualified Lead", wabaId: "1", agoraSegundos: 1 });
  expect(whatsapp.user_data).toEqual({ ctwa_clid: "x", whatsapp_business_account_id: "1" });
});

test("etapas do funil só para lead de formulário, conforme o status", () => {
  expect(etapaFunilFormularioMeta({ lead_id: "1", status: "primeiro_contato" })).toBe("Contacted");
  expect(etapaFunilFormularioMeta({ lead_id: "1", status: "em_conversa" })).toBe("In Conversation");
  expect(etapaFunilFormularioMeta({ lead_id: "1", status: "perdido" })).toBe("Lost");
  expect(etapaFunilFormularioMeta({ lead_id: "1", status: "novo" })).toBeNull();
  expect(etapaFunilFormularioMeta({ lead_id: "1", status: "fechado" })).toBeNull(); // já vai como Closed Won
  expect(etapaFunilFormularioMeta({ ctwa_clid: "x", status: "em_conversa" })).toBeNull();
  expect(etapaFunilFormularioMeta({ status: "em_conversa" })).toBeNull();
});

test("etapa do funil vai no formato CRM; no WhatsApp é recusada", () => {
  expect(montarEventoMeta({ lead: { lead_id: "9", valor_negocio: 100 }, etapa: "Lost", agoraSegundos: 1 })).toEqual({
    event_name: "Lost",
    event_time: 1,
    action_source: "system_generated",
    user_data: { lead_id: "9" },
    custom_data: { event_source: "crm", lead_event_source: "Plataforma de Leads" }
  });
  expect(() => montarEventoMeta({ lead: { ctwa_clid: "x" }, etapa: "Contacted", wabaId: "1" })).toThrow();
});

test("valor da venda pras outras plataformas: só no fechamento e só se positivo", () => {
  expect(valorVendaInformado({ valor_negocio: "2500.50" }, "Closed Won")).toBe(2500.5);
  expect(valorVendaInformado({ valor_negocio: "2500.50" }, "Qualified Lead")).toBeNull();
  expect(valorVendaInformado({ valor_negocio: 0 }, "Closed Won")).toBeNull();
  expect(valorVendaInformado({}, "Closed Won")).toBeNull();
});

const agoraSegundos = 1_790_000_000;

test("formulário: lead_id em user_data e custom_data de CRM obrigatório", () => {
  expect(montarEventoMeta({ lead: { lead_id: "1234567890123456" }, etapa: "Qualified Lead", agoraSegundos })).toEqual({
    event_name: "Qualified Lead",
    event_time: agoraSegundos,
    action_source: "system_generated",
    user_data: { lead_id: "1234567890123456" },
    custom_data: { event_source: "crm", lead_event_source: "Plataforma de Leads" }
  });
});

test("formulário: fechamento leva valor só quando informado", () => {
  const comValor = montarEventoMeta({ lead: { lead_id: "9", valor_negocio: "2500.50" }, etapa: "Closed Won", agoraSegundos });
  expect(comValor.event_name).toBe("Closed Won");
  expect(comValor.custom_data).toEqual({ event_source: "crm", lead_event_source: "Plataforma de Leads", currency: "BRL", value: 2500.5 });

  const semValor = montarEventoMeta({ lead: { lead_id: "9" }, etapa: "Closed Won", agoraSegundos });
  expect(semValor.custom_data).toEqual({ event_source: "crm", lead_event_source: "Plataforma de Leads" });
});

test("WhatsApp: só nomes da lista padrão da Meta", () => {
  const lead = { ctwa_clid: "ARAkLkA8", lead_id: null };
  const qualificado = montarEventoMeta({ lead, etapa: "Qualified Lead", wabaId: "123", agoraSegundos });
  expect(qualificado).toEqual({
    event_name: "QualifiedLead",
    event_time: agoraSegundos,
    action_source: "business_messaging",
    messaging_channel: "whatsapp",
    user_data: { ctwa_clid: "ARAkLkA8", whatsapp_business_account_id: "123" }
  });
});

test("WhatsApp: fechamento vira Purchase com moeda e valor (0 quando não informado)", () => {
  const comValor = montarEventoMeta({ lead: { ctwa_clid: "x", valor_negocio: 1890 }, etapa: "Closed Won", wabaId: "1", agoraSegundos });
  expect(comValor.event_name).toBe("Purchase");
  expect(comValor.custom_data).toEqual({ currency: "BRL", value: 1890 });

  const semValor = montarEventoMeta({ lead: { ctwa_clid: "x" }, etapa: "Closed Won", wabaId: "1", agoraSegundos });
  expect(semValor.custom_data).toEqual({ currency: "BRL", value: 0 });
});

test("valor do negócio: aceita número/numeric do banco, rejeita lixo e negativo", () => {
  expect(valorNegocioLead({ valor_negocio: "1500.00" })).toBe(1500);
  expect(valorNegocioLead({ valor_negocio: 99.999 })).toBe(100);
  expect(valorNegocioLead({ valor_negocio: 0 })).toBe(0);
  expect(valorNegocioLead({ valor_negocio: null })).toBeNull();
  expect(valorNegocioLead({ valor_negocio: "" })).toBeNull();
  expect(valorNegocioLead({ valor_negocio: "abc" })).toBeNull();
  expect(valorNegocioLead({ valor_negocio: -5 })).toBeNull();
  expect(valorNegocioLead({})).toBeNull();
});
