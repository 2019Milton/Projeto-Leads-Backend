import type { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import {
  GooglePerfilErro,
  googlePerfilAvaliacoes,
  googlePerfilAutorizacao,
  googlePerfilContas,
  googlePerfilDesempenho,
  googlePerfilLocais,
  googlePerfilRenovar,
  googlePerfilTrocarCodigo,
} from "./google-perfil-api";

const CALLBACK = "/google-perfil/oauth/callback";
const INICIAR = "/google-perfil/oauth/iniciar";
const COOKIE = "google_perfil_oauth";
const TTL_SEGUNDOS = 600;
const ORIGENS_PRODUCAO = new Set([
  "https://plataformadeleads.com.br",
  "https://www.plataformadeleads.com.br",
]);

export const migracaoGooglePerfil = `
  ALTER TABLE usuarios
    ADD COLUMN IF NOT EXISTS google_perfil_habilitado BOOLEAN NOT NULL DEFAULT FALSE;
  CREATE TABLE IF NOT EXISTS google_perfil_conexoes (
    usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    refresh_token_cifrado TEXT NOT NULL,
    atualizado_em TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );
  CREATE TABLE IF NOT EXISTS google_perfil_oauth (
    usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
    state_hash TEXT UNIQUE NOT NULL,
    navegador_hash TEXT NOT NULL,
    verificador TEXT NOT NULL,
    sessao JSONB NOT NULL,
    expira_em TIMESTAMPTZ NOT NULL,
    usado_em TIMESTAMPTZ
  );
`;

function configuracao() {
  const clientId = Bun.env.GOOGLE_PERFIL_CLIENT_ID?.trim();
  const clientSecret = Bun.env.GOOGLE_PERFIL_CLIENT_SECRET?.trim();
  const redirectUri = Bun.env.GOOGLE_PERFIL_REDIRECT_URI?.trim();
  const chave = Buffer.from(Bun.env.GOOGLE_PERFIL_TOKEN_KEY || "", "base64");
  if (!clientId || !clientSecret || !redirectUri || chave.length !== 32) return null;
  try {
    const url = new URL(redirectUri);
    const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
    if (url.protocol !== "https:" && !local) return null;
    if (url.pathname !== CALLBACK || url.search || url.hash || url.username || url.password) return null;
    return { clientId, clientSecret, redirectUri, chave };
  } catch {
    return null;
  }
}

const hash = (valor: string) => createHash("sha256").update(valor).digest("base64url");
const aleatorio = () => randomBytes(32).toString("base64url");

function cifrar(token: string, chave: Buffer, usuarioId: number) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", chave, iv);
  cipher.setAAD(Buffer.from(String(usuarioId)));
  const texto = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), texto]).toString("base64url");
}

function decifrar(valor: string, chave: Buffer, usuarioId: number) {
  const bytes = Buffer.from(valor, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", chave, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(String(usuarioId)));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

function destinoFrontend(urlPadrao: string, origem: unknown) {
  const url = new URL(urlPadrao);
  if (typeof origem === "string" && ORIGENS_PRODUCAO.has(url.origin) && ORIGENS_PRODUCAO.has(origem)) {
    url.hostname = new URL(origem).hostname;
  }
  return url;
}

async function transacaoUsuario<T>(
  db: Pool, usuarioId: number, executar: (tx: PoolClient, habilitado: boolean) => Promise<T>
) {
  const tx = await db.connect();
  try {
    await tx.query("BEGIN");
    const resultado = await tx.query(`
      SELECT google_perfil_habilitado AND COALESCE(ativo, true) AS habilitado
      FROM usuarios WHERE id = $1 FOR UPDATE
    `, [usuarioId]);
    const retorno = await executar(tx, resultado.rows[0]?.habilitado === true);
    await tx.query("COMMIT");
    return retorno;
  } catch (erro) {
    await tx.query("ROLLBACK").catch(() => {});
    throw erro;
  } finally {
    tx.release();
  }
}

type Dependencias = {
  db: Pool;
  autenticar: (c: any, next: any) => Promise<any>;
  limitar: (c: any, chave: string, maximo: number, janela: number) => any;
  frontendUrl: () => string;
  sessaoValida: (sessao: unknown) => Promise<boolean>;
};

export function registrarGooglePerfil(app: Hono, deps: Dependencias) {
  const { db, autenticar } = deps;

  app.put("/admin/usuarios/:id/google-perfil", autenticar, async (c) => {
    const admin = c.get("user" as never) as any;
    if (admin.tipo !== "super_admin" || admin.modo_acesso !== "conta") {
      return c.json({ error: "Acesso negado" }, 403);
    }
    const usuarioId = Number(c.req.param("id"));
    const body = await c.req.json().catch(() => null);
    if (!Number.isSafeInteger(usuarioId) || usuarioId <= 0 || typeof body?.habilitado !== "boolean") {
      return c.json({ error: "Informe um usuário e um estado de liberação válidos." }, 400);
    }
    try {
      const resultado = await db.query(`
        WITH alterado AS (
          UPDATE usuarios SET google_perfil_habilitado = $2 WHERE id = $1
          RETURNING id, google_perfil_habilitado
        ), cancelado AS (
          DELETE FROM google_perfil_oauth
          WHERE usuario_id IN (SELECT id FROM alterado WHERE NOT google_perfil_habilitado)
        )
        SELECT id, google_perfil_habilitado FROM alterado
      `, [usuarioId, body.habilitado]);
      if (!resultado.rowCount) return c.json({ error: "Usuário não encontrado." }, 404);
      return c.json({ ok: true, usuario_id: usuarioId, google_perfil_habilitado: body.habilitado });
    } catch {
      return c.json({ error: "Não foi possível atualizar a liberação do módulo." }, 500);
    }
  });

  app.get("/google-perfil/status", autenticar, async (c) => {
    c.header("Cache-Control", "no-store");
    const usuario = c.get("user" as never) as any;
    const habilitado = usuario.google_perfil_habilitado === true && usuario.modo_acesso === "conta";
    if (!habilitado) return c.json({ habilitado: false, configurado: false, conectado: false });
    try {
      const conexao = await db.query("SELECT 1 FROM google_perfil_conexoes WHERE usuario_id = $1", [usuario.id]);
      return c.json({ habilitado, configurado: configuracao() !== null, conectado: Boolean(conexao.rowCount) });
    } catch {
      return c.json({ error: "Não foi possível consultar a conexão." }, 500);
    }
  });

  const acesso = async (c: any, next: any) => {
    c.header("Cache-Control", "no-store");
    const usuario = c.get("user");
    if (usuario.modo_acesso !== "conta" || usuario.google_perfil_habilitado !== true) {
      return c.json({ error: "O módulo Perfil da Empresa no Google não está habilitado." }, 403);
    }
    const limite = deps.limitar(c, `google-perfil:${usuario.id}`, 30, 60_000);
    if (limite) return limite;
    return next();
  };

  app.get("/google-perfil/conectar", autenticar, acesso, async (c) => {
    const cfg = configuracao();
    if (!cfg) return c.json({ error: "A conexão com o Google ainda precisa ser configurada pela plataforma." }, 503);
    const usuario = c.get("user" as never) as any;
    const sessao = {
      id: usuario.id,
      contexto_acesso: usuario.contexto_acesso,
      expira_em: usuario.expira_em,
      origem: destinoFrontend(deps.frontendUrl(), c.req.header("Origin")).origin,
    };
    const ticket = aleatorio();
    const verificador = aleatorio();
    try {
      const autorizada = await transacaoUsuario(db, usuario.id, async (tx, habilitado) => {
        if (!habilitado) return false;
        await tx.query(`
          INSERT INTO google_perfil_oauth (usuario_id, state_hash, navegador_hash, verificador, sessao, expira_em)
          VALUES ($1, $2, '', $3, $4, NOW() + ($5::int * INTERVAL '1 second'))
          ON CONFLICT (usuario_id) DO UPDATE
          SET state_hash = EXCLUDED.state_hash, navegador_hash = EXCLUDED.navegador_hash,
              verificador = EXCLUDED.verificador, sessao = EXCLUDED.sessao, expira_em = EXCLUDED.expira_em, usado_em = NULL
        `, [usuario.id, hash(ticket), verificador, JSON.stringify(sessao), TTL_SEGUNDOS]);
        return true;
      });
      if (!autorizada) return c.json({ error: "O módulo Perfil da Empresa no Google não está habilitado." }, 403);
      const url = new URL(INICIAR, cfg.redirectUri);
      url.searchParams.set("ticket", ticket);
      return c.json({ url: url.toString() });
    } catch {
      return c.json({ error: "Não foi possível iniciar a conexão com o Google." }, 500);
    }
  });

  // A navegação ao backend estabelece o cookie no próprio domínio do callback,
  // inclusive quando o frontend e a API estão em sites diferentes.
  app.get(INICIAR, async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    const cfg = configuracao();
    const ticket = c.req.query("ticket");
    if (!cfg || !ticket || !/^[\w-]{43}$/.test(ticket)) {
      return c.text("Conexão inválida. Volte à Plataforma de Leads e inicie novamente.", 400);
    }
    const state = aleatorio();
    const navegador = aleatorio();
    try {
      const resultado = await db.query(`
        UPDATE google_perfil_oauth SET state_hash = $2, navegador_hash = $3
        WHERE state_hash = $1 AND navegador_hash = '' AND expira_em > NOW() AND usado_em IS NULL
        RETURNING verificador
      `, [hash(ticket), hash(state), hash(navegador)]);
      const verificador = resultado.rows[0]?.verificador;
      if (!verificador) {
        return c.text("Conexão expirada. Volte à Plataforma de Leads e inicie novamente.", 400);
      }
      setCookie(c, COOKIE, navegador, {
        path: CALLBACK,
        httpOnly: true,
        sameSite: "Lax",
        secure: cfg.redirectUri.startsWith("https:"),
        maxAge: TTL_SEGUNDOS,
      });
      return c.redirect(googlePerfilAutorizacao(cfg, state, hash(verificador)), 303);
    } catch {
      return c.text("Não foi possível iniciar a conexão. Volte à Plataforma de Leads e tente novamente.", 500);
    }
  });

  app.get(CALLBACK, async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    let origem: unknown;
    const voltar = (resultado: string) => {
      const url = destinoFrontend(deps.frontendUrl(), origem);
      url.searchParams.set("google_perfil", resultado);
      return c.redirect(url.toString(), 303);
    };
    const cfg = configuracao();
    const state = c.req.query("state");
    const navegador = getCookie(c, COOKIE);
    if (!cfg || !state || !navegador || !/^[\w-]{43}$/.test(state) || !/^[\w-]{43}$/.test(navegador)) {
      return voltar("erro");
    }
    const stateHash = hash(state);
    let tentativaConsumida = false;
    try {
      const resultado = await db.query(`
        UPDATE google_perfil_oauth SET usado_em = NOW()
        WHERE state_hash = $1 AND navegador_hash = $2 AND expira_em > NOW() AND usado_em IS NULL
        RETURNING usuario_id, verificador, sessao
      `, [stateHash, hash(navegador)]);
      const tentativa = resultado.rows[0];
      if (!tentativa) return voltar("erro");
      tentativaConsumida = true;
      origem = tentativa.sessao?.origem;
      setCookie(c, COOKIE, "", { path: CALLBACK, httpOnly: true, sameSite: "Lax", secure: cfg.redirectUri.startsWith("https:"), maxAge: 0 });
      if (c.req.query("error") === "access_denied") return voltar("cancelado");
      const code = c.req.query("code");
      const sessaoAtualValida = () =>
        Number(tentativa.sessao?.expira_em) > Date.now() / 1000 && deps.sessaoValida(tentativa.sessao);
      if (!code || !await sessaoAtualValida()) return voltar("erro");
      const credencial = await googlePerfilTrocarCodigo(cfg, code, tentativa.verificador);
      if (!credencial.refreshToken || !await sessaoAtualValida()) return voltar("erro");
      const cifrado = cifrar(credencial.refreshToken, cfg.chave, tentativa.usuario_id);
      // Confere a liberação e a tentativa novamente, caso alguém tenha
      // desligado o módulo ou iniciado outra conexão durante a autorização.
      const salva = await transacaoUsuario(db, tentativa.usuario_id, async (tx, habilitado) => {
        if (!habilitado) return false;
        const consumido = await tx.query(`
          DELETE FROM google_perfil_oauth
          WHERE state_hash = $1 AND usuario_id = $2 AND expira_em > NOW() AND usado_em IS NOT NULL
        `, [stateHash, tentativa.usuario_id]);
        if (!consumido.rowCount) return false;
        await tx.query(`
          INSERT INTO google_perfil_conexoes (usuario_id, refresh_token_cifrado) VALUES ($1, $2)
          ON CONFLICT (usuario_id) DO UPDATE
          SET refresh_token_cifrado = EXCLUDED.refresh_token_cifrado, atualizado_em = NOW()
        `, [tentativa.usuario_id, cifrado]);
        return true;
      });
      return voltar(salva ? "conectado" : "erro");
    } catch {
      return voltar("erro");
    } finally {
      if (tentativaConsumida) {
        await db.query("DELETE FROM google_perfil_oauth WHERE state_hash = $1", [stateHash]).catch(() => {});
      }
    }
  });

  app.delete("/google-perfil/conexao", autenticar, acesso, async (c) => {
    const usuario = c.get("user" as never) as any;
    try {
      await transacaoUsuario(db, usuario.id, async (tx) => {
        await tx.query("DELETE FROM google_perfil_oauth WHERE usuario_id = $1", [usuario.id]);
        await tx.query("DELETE FROM google_perfil_conexoes WHERE usuario_id = $1", [usuario.id]);
      });
      // Remover a autorização no Google também afetaria outras conexões que
      // usam a mesma conta no projeto. O usuário pode escolher isso no Google.
      return c.json({ ok: true, revogado: false });
    } catch {
      return c.json({ error: "Não foi possível desconectar a conta." }, 500);
    }
  });

  function consultar(operacao: (token: string, c: any) => Promise<unknown>) {
    return async (c: any) => {
      const usuario = c.get("user");
      const cfg = configuracao();
      if (!cfg) return c.json({ error: "A conexão com o Google ainda precisa ser configurada pela plataforma." }, 503);
      let cifrado: string | null = null;
      try {
        const conexao = await db.query(
          "SELECT refresh_token_cifrado FROM google_perfil_conexoes WHERE usuario_id = $1",
          [usuario.id]
        );
        cifrado = conexao.rows[0]?.refresh_token_cifrado;
        if (!cifrado) return c.json({ error: "Conecte uma conta Google para consultar os perfis." }, 409);
        const token = await googlePerfilRenovar(cfg, decifrar(cifrado, cfg.chave, usuario.id));
        return c.json(await operacao(token.accessToken, c));
      } catch (erro) {
        if (erro instanceof GooglePerfilErro) {
          if (cifrado && erro.reason === "invalid_grant") {
            await db.query("DELETE FROM google_perfil_conexoes WHERE usuario_id = $1 AND refresh_token_cifrado = $2", [usuario.id, cifrado]).catch(() => {});
          }
          return c.json({ error: erro.message, codigo: erro.reason }, erro.status);
        }
        return c.json({ error: "Não foi possível consultar o Google. Tente novamente ou reconecte a conta." }, 500);
      }
    };
  }

  app.get("/google-perfil/contas", autenticar, acesso, consultar((token, c) => googlePerfilContas(token, c.req.query("pagina"))));
  app.get("/google-perfil/contas/:id/perfis", autenticar, acesso, consultar((token, c) => googlePerfilLocais(token, c.req.param("id"), c.req.query("pagina"))));
  app.get("/google-perfil/contas/:id/perfis/:perfilId/avaliacoes", autenticar, acesso, consultar(
    (token, c) => googlePerfilAvaliacoes(token, c.req.param("id"), c.req.param("perfilId"), c.req.query("pagina"))
  ));
  app.get("/google-perfil/perfis/:id/desempenho", autenticar, acesso, consultar((token, c) => googlePerfilDesempenho(token, c.req.param("id"))));
}
