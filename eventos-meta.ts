// Monta o evento de qualificação/fechamento enviado ao dataset da Meta
// (POST /{dataset_id}/events). São duas integrações diferentes da Meta, com
// regras diferentes — misturar as duas faz o evento ser aceito pela API
// (responde 200) mas não servir pra nada:
//
// 1) Lead Ads / formulário instantâneo — "Conversion Leads" (CRM):
//    event_name é livre (o nome da etapa do funil no CRM), o lead é
//    identificado por user_data.lead_id e custom_data.event_source = "crm" +
//    custom_data.lead_event_source (nome do CRM) são obrigatórios.
//    Doc: developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/payload-specification
//
// 2) Click-to-WhatsApp — "Conversions API for Business Messaging":
//    action_source "business_messaging", messaging_channel "whatsapp",
//    user_data com ctwa_clid + whatsapp_business_account_id, e event_name
//    SÓ da lista padrão (Purchase, LeadSubmitted, QualifiedLead, ...). É o
//    Purchase que a Meta usa pra otimizar anúncio de WhatsApp por venda — por
//    isso o fechamento vai como Purchase, com o valor do negócio.
//    Doc: developers.facebook.com/documentation/ads-commerce/conversions-api/business-messaging

import { createHash } from "node:crypto";

export type EtapaConversao = "Qualified Lead" | "Closed Won";

// Lead de site (canal plataforma = 'site', ver site-captura.ts): além das
// etapas de sempre, manda o "Lead" padrão da Meta na chegada do lead.
export type EtapaSite = "Lead";

// Demais etapas do funil, só para lead de formulário: no Conversion Leads o
// nome da etapa é livre e a Meta recomenda mandar todas as etapas (ela usa o
// funil inteiro pra aprender quem avança). No WhatsApp não há equivalente —
// lá só valem os nomes da lista padrão (ver EVENTO_WHATSAPP_META).
export type EtapaFunilFormulario = "Contacted" | "In Conversation" | "Lost";

export const ETAPA_FUNIL_POR_STATUS: Record<string, EtapaFunilFormulario> = {
  primeiro_contato: "Contacted",
  em_conversa: "In Conversation",
  perdido: "Lost"
};

// Etapa do funil que o status atual do lead representa, se for lead de
// formulário da Meta (lead_id nativo, sem ctwa_clid).
export function etapaFunilFormularioMeta(lead: any): EtapaFunilFormulario | null {
  if (!lead?.lead_id || lead?.ctwa_clid) return null;
  return ETAPA_FUNIL_POR_STATUS[String(lead?.status || "")] ?? null;
}

// Nome do "CRM" que aparece no Gerenciador de Eventos da Meta (mesmo nome do
// dataset criado em obterOuCriarDatasetMetaUsuario).
export const NOME_CRM_META = "Plataforma de Leads";

// O corretor informa o valor em reais na tela ao marcar o lead como fechado.
export const MOEDA_VALOR_NEGOCIO = "BRL";

export const EVENTO_WHATSAPP_META: Record<EtapaConversao, string> = {
  "Qualified Lead": "QualifiedLead",
  "Closed Won": "Purchase"
};

// valor_negocio vem do banco como NUMERIC (string no driver pg). Inválido,
// negativo ou vazio vira null.
export function valorNegocioLead(lead: any): number | null {
  const bruto = lead?.valor_negocio;
  if (bruto === null || bruto === undefined || String(bruto).trim() === "") return null;
  const valor = Number(bruto);
  return Number.isFinite(valor) && valor >= 0 ? Math.round(valor * 100) / 100 : null;
}

// Valor da venda a mandar pras outras plataformas (Google, TikTok, LinkedIn):
// só no fechamento e só quando o corretor informou um valor positivo — sem
// valor, o evento vai exatamente como antes (sem campo de valor, ou 0 onde o
// campo já existia).
export function valorVendaInformado(lead: any, etapa: EtapaConversao): number | null {
  if (etapa !== "Closed Won") return null;
  const valor = valorNegocioLead(lead);
  return valor !== null && valor > 0 ? valor : null;
}

function sha256(valor: string): string {
  return createHash("sha256").update(valor).digest("hex");
}

// Mesmo id no evento do servidor e no fbq("track","Lead") do navegador (o
// script do site recebe esse id na resposta) — a Meta descarta a duplicata.
export function idEventoSiteMeta(leadId: number | string, etapa: string): string {
  return `lead-${leadId}-${String(etapa).toLowerCase().replace(/\s+/g, "-")}`;
}

function lerAtribuicao(valor: unknown): any {
  if (valor && typeof valor === "object") return valor;
  try { return JSON.parse(String(valor || "{}")); } catch { return {}; }
}

// Parte do nome no formato de fn/ln da Conversions API: minúsculo, sem
// pontuação nem espaço; acento fica (UTF-8, forma composta) — a doc dá
// "valéry" como exemplo de nome normalizado.
// Doc: developers.facebook.com/docs/marketing-api/conversions-api/parameters/customer-information-parameters
function normalizarParteNomeMeta(parte: string): string {
  return parte.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}]/gu, "");
}

// fn = primeira palavra do nome digitado no formulário, ln = última. Inicial
// solta ("Ana C.") não vira sobrenome, e nome de uma palavra só manda fn.
export function nomeSobrenomeMeta(nome: unknown): { fn?: string; ln?: string } {
  const partes = String(nome ?? "")
    .split(/\s+/)
    .map(normalizarParteNomeMeta)
    .filter(parte => parte.length >= 2);
  const saida: { fn?: string; ln?: string } = {};
  if (partes.length >= 1) saida.fn = partes[0];
  if (partes.length >= 2) saida.ln = partes[partes.length - 1];
  return saida;
}

// Lead de site: casamento pelo clique (fbc/fbp) + e-mail, telefone, nome e
// país com hash (formato de user_data da Conversions API: em/ph/fn/ln/
// country/external_id hasheados; fbc, fbp, IP e user agent crus). Nome e
// país entram porque a Meta lista nome entre os dados de maior qualidade e
// pede o país sempre, mesmo com todos os clientes no mesmo país. Estado,
// cidade e CEP não vão: o formulário não pergunta e adivinhar (pelo DDD, por
// exemplo) não é dado real. A chegada ("Lead") vai como evento de site;
// qualificação e venda aconteceram depois, no atendimento, e vão como evento
// do sistema.
function montarEventoSiteMeta(lead: any, etapa: string, eventTime: number, valor: number | null) {
  const atr = lerAtribuicao(lead?.atribuicao);
  const user_data: Record<string, any> = {};

  const email = String(lead?.email || "").trim().toLowerCase();
  if (email) user_data.em = [sha256(email)];

  // Formato de ph da Meta: só dígitos, sem zero à esquerda ("011..." vira
  // "11..."), com código do país. DDD + número (10 ou 11 dígitos) ganha o 55
  // sempre — inclusive DDD 55 (RS), que antes ficava sem o código do país por
  // já começar com "55".
  let telefone = String(lead?.telefone || "").replace(/\D/g, "").replace(/^0+/, "");
  if (telefone.length === 10 || telefone.length === 11) telefone = `55${telefone}`;
  if (telefone) user_data.ph = [sha256(telefone)];

  const { fn, ln } = nomeSobrenomeMeta(lead?.nome);
  if (fn) user_data.fn = [sha256(fn)];
  if (ln) user_data.ln = [sha256(ln)];

  // Celular/fixo brasileiro completo (55 + DDD + número). Telefone de fora
  // ou incompleto: sem país, pra não mandar um país errado.
  if (/^55\d{10,11}$/.test(telefone)) user_data.country = [sha256("br")];

  if (lead?.id !== undefined && lead?.id !== null) user_data.external_id = [sha256(`lead-${lead.id}`)];
  if (atr.fbc) user_data.fbc = String(atr.fbc);
  if (atr.fbp) user_data.fbp = String(atr.fbp);
  if (atr.ip) user_data.client_ip_address = String(atr.ip);
  if (atr.user_agent) user_data.client_user_agent = String(atr.user_agent);

  const naChegada = etapa === "Lead";
  const evento: Record<string, any> = {
    event_name: etapa === "Closed Won" ? "Purchase" : etapa,
    event_time: eventTime,
    event_id: idEventoSiteMeta(lead?.id, etapa),
    action_source: naChegada ? "website" : "system_generated",
    user_data
  };
  if (naChegada && atr.pagina) evento.event_source_url = String(atr.pagina);
  if (etapa === "Closed Won") evento.custom_data = { currency: MOEDA_VALOR_NEGOCIO, value: valor ?? 0 };
  return evento;
}

export function montarEventoMeta(params: {
  lead: any;
  etapa: EtapaConversao | EtapaFunilFormulario | EtapaSite;
  wabaId?: string | null;
  agoraSegundos?: number;
}): Record<string, any> {
  const { lead, etapa } = params;
  const eventTime = params.agoraSegundos ?? Math.floor(Date.now() / 1000);
  const valor = valorNegocioLead(lead);

  if (lead?.plataforma === "site") {
    return montarEventoSiteMeta(lead, etapa, eventTime, valor);
  }

  if (etapa === "Lead") {
    throw new Error(`Etapa "Lead" só existe pra lead de site`);
  }

  if (lead?.ctwa_clid) {
    const nomeWhatsapp = EVENTO_WHATSAPP_META[etapa as EtapaConversao];
    if (!nomeWhatsapp) {
      throw new Error(`Etapa "${etapa}" não tem evento equivalente no WhatsApp`);
    }
    const evento: Record<string, any> = {
      event_name: nomeWhatsapp,
      event_time: eventTime,
      action_source: "business_messaging",
      messaging_channel: "whatsapp",
      user_data: {
        // ctwa_clid vai cru (não hasheado), diferente dos campos de PII.
        ctwa_clid: lead.ctwa_clid,
        whatsapp_business_account_id: params.wabaId
      }
    };

    // Purchase sempre leva moeda e valor; sem valor informado vai 0 (decisão
    // do produto: não segurar o sinal de venda por falta do valor).
    if (etapa === "Closed Won") {
      evento.custom_data = { currency: MOEDA_VALOR_NEGOCIO, value: valor ?? 0 };
    }

    return evento;
  }

  const customData: Record<string, any> = {
    event_source: "crm",
    lead_event_source: NOME_CRM_META
  };

  if (etapa === "Closed Won" && valor !== null && valor > 0) {
    customData.currency = MOEDA_VALOR_NEGOCIO;
    customData.value = valor;
  }

  return {
    event_name: etapa,
    event_time: eventTime,
    action_source: "system_generated",
    user_data: { lead_id: String(lead.lead_id) },
    custom_data: customData
  };
}

// Evento de "lead" do WhatsApp, mandado junto do QualifiedLead.
// A meta de desempenho "Maximizar o número de leads através de mensagens"
// (anúncio de clique para o WhatsApp otimizando por lead em vez de conversa)
// só libera depois que a Meta recebe evento de lead ou compra pela API de
// Conversões de Mensagens de Negócios, com a conversa marcada como lead em
// até 7 dias do clique. A Meta não diz se o QualifiedLead conta como lead; o
// evento de lead da lista padrão é o LeadSubmitted. Ele sai no mesmo momento
// e com os mesmos dados do QualifiedLead (ctwa_clid + WABA), só para lead
// qualificado: o "lead" que a Meta aprende a buscar é o qualificado, não
// qualquer conversa. Nada muda no QualifiedLead em si.
// Doc: facebook.com/business/help/575610661605746 e
//      developers.facebook.com/documentation/ads-commerce/conversions-api/business-messaging
export const EVENTO_LEAD_WHATSAPP_META = "LeadSubmitted";

export function montarEventoLeadWhatsappMeta(params: {
  lead: any;
  etapa: EtapaConversao | EtapaFunilFormulario | EtapaSite;
  wabaId?: string | null;
  agoraSegundos?: number;
}): Record<string, any> | null {
  const { lead, etapa } = params;
  if (etapa !== "Qualified Lead" || !lead?.ctwa_clid || lead?.plataforma === "site") return null;
  const qualificado = montarEventoMeta(params);
  return { ...qualificado, event_name: EVENTO_LEAD_WHATSAPP_META, user_data: { ...qualificado.user_data } };
}

// Dataset ligado à conta do WhatsApp (WABA). A doc de Mensagens de Negócios
// manda os eventos do WhatsApp para o dataset obtido pela própria WABA
// (POST /{waba_id}/dataset devolve o existente ou cria um) — não para um
// dataset da conta de anúncios, que é onde a plataforma mandava antes e que
// nenhuma WABA tinha ligado (visto em produção em 2026-11-27).
// Doc: developers.facebook.com/documentation/ads-commerce/conversions-api/business-messaging
// A resposta vem como { id } (POST) ou { data: [{ id }] } (GET).
export function extrairIdDatasetMeta(resposta: any): string | null {
  const id = resposta?.id ?? (Array.isArray(resposta?.data) ? resposta.data[0]?.id : null);
  const texto = id === null || id === undefined ? "" : String(id).trim();
  return /^\d+$/.test(texto) ? texto : null;
}
