import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { clearCredentials, loadCredentials, saveCredentials } from "./secure-store.mjs";

export function defaultSite(env = process.env) {
  return String(env.MODEL_ANALYSIS_SITE || env.ANALYSIS_SITE || "https://analysis.botz.ai").replace(/\/$/, "");
}

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

function openBrowser(url) {
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(command, args, { detached: true, stdio: "ignore" }).unref();
}

async function readJson(res) {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(text || `HTTP ${res.status}`);
  }
}

export async function discover(site = defaultSite()) {
  const origin = site.replace(/\/$/, "");
  const res = await fetch(`${origin}/.well-known/oauth-authorization-server`);
  if (!res.ok) throw new Error(`OAuth discovery failed for ${origin}`);
  return readJson(res);
}

async function register(meta, redirectUri) {
  const res = await fetch(meta.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "model-analysis-cli",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    }),
  });
  const body = await readJson(res);
  if (!res.ok) throw new Error(body.error || "client registration failed");
  return body;
}

function waitForCallback(server, expectedState) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("SSO login timed out")), 180000);
    server.on("request", (req, res) => {
      const url = new URL(req.url || "/", "http://127.0.0.1");
      if (url.pathname !== "/callback") {
        res.writeHead(404);
        res.end();
        return;
      }
      const error = url.searchParams.get("error");
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end("<p>Signed in. You can close this tab and return to the CLI.</p>");
      clearTimeout(timer);
      if (error) reject(new Error(error));
      else if (!code || state !== expectedState) reject(new Error("invalid SSO callback"));
      else resolve(code);
    });
  });
}

export async function login({
  site = defaultSite(),
  open = true,
  authorizeUrlHandler = null,
} = {}) {
  const origin = site.replace(/\/$/, "");
  const meta = await discover(origin);
  const { verifier, challenge } = pkce();
  const state = randomBytes(16).toString("hex");
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const redirectUri = `http://127.0.0.1:${port}/callback`;
  try {
    const client = await register(meta, redirectUri);
    const authorize = new URL(meta.authorization_endpoint);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("client_id", client.client_id);
    authorize.searchParams.set("redirect_uri", redirectUri);
    authorize.searchParams.set("code_challenge", challenge);
    authorize.searchParams.set("code_challenge_method", "S256");
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("scope", "analysis");
    const pending = waitForCallback(server, state);
    if (authorizeUrlHandler) await authorizeUrlHandler(authorize.toString());
    else if (open) openBrowser(authorize.toString());
    else process.stderr.write(`Open this URL to sign in:\n${authorize}\n`);
    const code = await pending;
    const tokenRes = await fetch(meta.token_endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        grant_type: "authorization_code",
        client_id: client.client_id,
        code,
        redirect_uri: redirectUri,
        code_verifier: verifier,
      }),
    });
    const tokens = await readJson(tokenRes);
    if (!tokenRes.ok) throw new Error(tokens.error || "token exchange failed");
    const record = {
      site: origin,
      client_id: client.client_id,
      token_endpoint: meta.token_endpoint,
      access_token: tokens.access_token,
      refresh_token: tokens.refresh_token,
      expires_at: Date.now() + Number(tokens.expires_in || 3600) * 1000,
    };
    const stored = saveCredentials(origin, record);
    const session = await whoami({ site: origin });
    return { site: origin, login: session.login, org: session.org, storage: stored.backend };
  } finally {
    server.close();
  }
}

async function refresh(record) {
  const res = await fetch(record.token_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      grant_type: "refresh_token",
      client_id: record.client_id,
      refresh_token: record.refresh_token,
    }),
  });
  const tokens = await readJson(res);
  if (!res.ok) throw new Error(tokens.error || "refresh failed");
  const next = {
    ...record,
    access_token: tokens.access_token,
    refresh_token: tokens.refresh_token || record.refresh_token,
    expires_at: Date.now() + Number(tokens.expires_in || 3600) * 1000,
  };
  saveCredentials(record.site, next);
  return next;
}

export async function currentAccessToken(site = defaultSite()) {
  const origin = site.replace(/\/$/, "");
  let record = loadCredentials(origin);
  if (!record?.access_token) return null;
  if (record.expires_at && record.expires_at < Date.now() + 30000 && record.refresh_token) {
    record = await refresh(record);
  }
  return record.access_token;
}

export async function whoami({ site = defaultSite() } = {}) {
  const origin = site.replace(/\/$/, "");
  const token = await currentAccessToken(origin);
  if (!token) throw new Error(`Not signed in to ${origin}. Run model-analysis login.`);
  const res = await fetch(`${origin}/api/session`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const body = await readJson(res);
  if (!res.ok || !body.authenticated) throw new Error(`Session rejected by ${origin}`);
  return { site: origin, login: body.login, name: body.name, org: body.org };
}

export async function logout({ site = defaultSite() } = {}) {
  const origin = site.replace(/\/$/, "");
  const record = loadCredentials(origin);
  if (record?.access_token) {
    try {
      const meta = await discover(origin);
      await fetch(meta.revocation_endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token: record.access_token }),
      });
    } catch {
      // Local logout still clears stored tokens.
    }
  }
  clearCredentials(origin);
  return { site: origin, logged_out: true };
}

export async function siteFetch(path, { site = defaultSite(), method = "GET", body = null } = {}) {
  const origin = site.replace(/\/$/, "");
  const token = await currentAccessToken(origin);
  if (!token) throw new Error(`Not signed in to ${origin}. Run model-analysis login.`);
  const res = await fetch(`${origin}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await readJson(res);
  if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);
  return payload;
}
