import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const SERVICE = "model-analysis-oauth";

function configDir() {
  return process.env.MODEL_ANALYSIS_CONFIG_DIR || join(homedir(), ".config", "model-analysis");
}

function keyPath() {
  return join(configDir(), "storage.key");
}

function filePath() {
  return join(configDir(), "credentials.enc");
}

function ensureDir() {
  mkdirSync(configDir(), { recursive: true, mode: 0o700 });
  chmodSync(configDir(), 0o700);
}

function loadOrCreateKey() {
  ensureDir();
  if (!existsSync(keyPath())) {
    writeFileSync(keyPath(), randomBytes(32), { mode: 0o600 });
  }
  chmodSync(keyPath(), 0o600);
  return readFileSync(keyPath());
}

function encrypt(plain) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", loadOrCreateKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64url");
}

function decrypt(payload) {
  const buf = Buffer.from(payload, "base64url");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = createDecipheriv("aes-256-gcm", loadOrCreateKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

function secretToolAvailable() {
  const ran = spawnSync("secret-tool", ["--version"], { encoding: "utf8" });
  return ran.status === 0 || ran.status === 1;
}

function secretToolStore(account, secret) {
  const ran = spawnSync(
    "secret-tool",
    ["store", "--label", `model-analysis ${account}`, "service", SERVICE, "account", account],
    { input: secret, encoding: "utf8" },
  );
  return ran.status === 0;
}

function secretToolLookup(account) {
  const ran = spawnSync("secret-tool", ["lookup", "service", SERVICE, "account", account], {
    encoding: "utf8",
  });
  if (ran.status !== 0) return null;
  return String(ran.stdout || "").trim() || null;
}

function secretToolClear(account) {
  spawnSync("secret-tool", ["clear", "service", SERVICE, "account", account], { encoding: "utf8" });
}

function readFileStore() {
  if (!existsSync(filePath())) return {};
  try {
    return JSON.parse(decrypt(readFileSync(filePath(), "utf8")));
  } catch {
    return {};
  }
}

function writeFileStore(data) {
  ensureDir();
  writeFileSync(filePath(), encrypt(JSON.stringify(data)), { mode: 0o600 });
  chmodSync(filePath(), 0o600);
}

export function saveCredentials(site, record) {
  const account = String(site);
  const payload = JSON.stringify(record);
  if (secretToolAvailable() && secretToolStore(account, payload)) {
    const file = readFileStore();
    delete file[account];
    writeFileStore(file);
    return { backend: "secret-tool" };
  }
  const file = readFileStore();
  file[account] = record;
  writeFileStore(file);
  return { backend: "encrypted-file" };
}

export function loadCredentials(site) {
  const account = String(site);
  if (secretToolAvailable()) {
    const raw = secretToolLookup(account);
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }
  }
  return readFileStore()[account] || null;
}

export function clearCredentials(site) {
  const account = String(site);
  if (secretToolAvailable()) secretToolClear(account);
  const file = readFileStore();
  delete file[account];
  writeFileStore(file);
}

export function credentialStoreStatus() {
  return {
    dir: configDir(),
    keyring: secretToolAvailable(),
    file: existsSync(filePath()),
  };
}
