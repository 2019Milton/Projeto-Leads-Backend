# Kwai Ads: checklist para pedir aprovação de API

Objetivo: obter as credenciais (Client ID e Secret) e o acesso à Marketing API do Kwai, para a integração deixar de ser esqueleto.

Status atual: integração em esqueleto. Rotas, banco e validações existem, mas as chamadas reais à Kuaishou estão em stub (ver `index.ts`, seção KWAI ADS). Nada chama a API de verdade ainda.

## Antes de começar

Pesquisa feita em dez/2026 (fontes de terceiros, não documentação oficial). Confirme cada passo no portal antes de enviar.

- [ ] Confirmar se o acesso é via **Kwai for Business** (internacional, developers.kwai.com) ou via **Magnetic Engine** (China, ad.e.kuaishou.com). O código usa `https://ad.e.kuaishou.com/rest/openapi`, então pode ser o caminho chinês. Essa escolha muda o portal e o contato.
- [ ] Definir o papel: **anunciante direto** ou **agência**. Você (gestor de tráfego) provavelmente se encaixa como agência.

## 1. Dados que você precisa ter em mãos

- [ ] Razão social e CNPJ da empresa
- [ ] Endereço e site oficial
- [ ] Nome e e-mail corporativo do responsável técnico
- [ ] Nome do aplicativo (ex.: nome comercial da plataforma)
- [ ] Descrição do uso (ver seção 3)
- [ ] Setor e público atendido
- [ ] Orçamento estimado de mídia (o formulário costuma pedir)

## 2. Caminho de solicitação

Opção A (portal, se houver):
- [ ] Entrar no Kwai Business Center e criar a conta de desenvolvedor
- [ ] Escolher o papel (anunciante ou agência) e o nível de acesso
- [ ] Criar o app: nome e **callback URL**
- [ ] Anotar o Client ID e o Secret que aparecem na página do app

Opção B (e-mail ou comercial):
- [ ] Enviar pedido de permissão da Marketing API para o contato da Kwai (e-mail público de API ou o comercial do Kwai for Business)
- [ ] No pedido, informar: empresa, site, setor, público, orçamento e ID da conta de anúncio
- [ ] Aguardar o Corp ID e as credenciais

Opção C (parceiro autorizado):
- [ ] Pedir acesso por meio de um parceiro autorizado pela Kwai, se o direto não andar

## 3. Texto de descrição do uso (rascunho)

Use com cuidado: descreva só o que o sistema faz de fato hoje. Como a integração ainda é esqueleto, diga que o acesso é solicitado para a integração planejada.

> Plataforma de gestão de campanhas de mídia paga para clientes (gestores de tráfego e seus anunciantes). Pretendemos ler contas de anunciante, campanhas, grupos, anúncios, métricas e identidades, criar e alterar campanhas e anúncios com os criativos aprovados pelo cliente, e receber leads gerados pelos anúncios por webhook para o CRM da própria plataforma. Dados pessoais de leads são tratados conforme a LGPD, com política de privacidade publicada em https://plataformadeleads.com.br/?legal=privacidade (também há Termos de Serviço e Exclusão de Dados na mesma página).

## 4. Dados técnicos para informar

- [ ] URL de callback OAuth: `https://<seu-dominio>/auth/kwai/callback`
- [ ] URL do webhook de leads: `https://<seu-dominio>/webhook/kwai`
- [x] Site: https://plataformadeleads.com.br (no ar)
- [x] Política de privacidade: https://plataformadeleads.com.br/?legal=privacidade (no ar; texto ainda não revisado por advogado)
- [x] Termos de Serviço e Exclusão de Dados: mesma página (confirmar o link direto de Exclusão de Dados antes de enviar)
- [ ] Conta de anúncio de teste (se a Kwai exigir)

Observação: `<seu-dominio>` acima é o domínio do backend (Railway), que ainda não confirmei. Confirme antes de cadastrar as URLs de callback e webhook.

## 5. Depois de receber as credenciais

Variáveis de ambiente a configurar (no Railway, não no código):
- [ ] `KWAI_ADS_CLIENT_ID`
- [ ] `KWAI_ADS_CLIENT_SECRET`
- [ ] `KWAI_ADS_REDIRECT_URI` (deve ser igual à callback cadastrada)
- [ ] `KWAI_WEBHOOK_SECRET` (uma senha que você cria, para validar o webhook)

Documentação que destrava o código:
- [ ] Endpoints de OAuth (URL de autorização e de token) para preencher `OAUTH_PROVEDORES.kwai` em `index.ts`
- [ ] Formato de requisição e resposta de campanhas, métricas e leads
- [ ] Mecanismo de verificação do webhook (desafio inicial, se houver)

## 6. Controle do pedido

- [ ] Data do envio: ____
- [ ] Canal usado (portal, e-mail, parceiro): ____
- [ ] Número de protocolo ou ticket: ____
- [ ] Prazo informado: ____
- [ ] Contato da Kwai: ____ (não colar dados pessoais de terceiros aqui)

## Fontes consultadas

- [Nekt: Kwai for Business como fonte de dados](https://docs.nekt.com/sources/kwai) (descreve o app no Kwai Business Center, papéis e Client ID/Secret)
- [Mobvista: conexão de conta Kwai](https://help-xmp.mobvista.com/en/docs/account_manage_kwai) (fluxo de solicitação via intermediário)
- [Singular: integração Kwai](https://support.singular.net/hc/en-us/articles/26009506314267-Kwai-Attribution-Integration) (menciona pedido por e-mail e Corp ID)
- [Adjust: configuração Kwai for Business](https://help.adjust.com/en/partner-setup/kwai-for-business)
