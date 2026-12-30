#!/usr/bin/env node
/**
 * Uploads the three approved charge Einstein heads to Vercel Blob.
 *
 *   node scripts/upload-charge-heads.mjs [folder] [--dry-run] [--via blob|api] [--origin URL]
 *
 * Default folder: ./private/characters/einstein-charge-approved/einstein_v1
 * Keys: packs/charge-approved/head_front.png, head_3q_left.png, head_3q_right.png
 *
 * Direct Blob mode uses BLOB_READ_WRITE_TOKEN. Access matches blobAccess() in
 * lib/accounts/config.ts: private only when ANIMINDLY_BLOB_ACCESS (or ANIMIND_BLOB_ACCESS)
 * is exactly "private"; otherwise public.
 *
 * API mode PUTs each file to /api/packs/charge-approved/<file> with the admin
 * session cookie from ANIMINDLY_SESSION_COOKIE (or ANIMIND_SESSION_COOKIE).
 *
 * Never prints token or cookie values.
 */

import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const DEFAULT_HEADS_DIR = "./private/characters/einstein-charge-approved/einstein_v1";
export const CHARGE_HEAD_FILES = ["head_front.png", "head_3q_left.png", "head_3q_right.png"];
export const CHARGE_HEAD_MAX_BYTES = 10 * 1024 * 1024;
export const BLOB_PREFIX = "packs/charge-approved/";
export const SESSION_COOKIE_NAME = "animind_session";

const PNG_MAGIC = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);

/** @typedef {Record<string, string | undefined>} EnvMap */

export class ChargeHeadUploadError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = "ChargeHeadUploadError";
  }
}

/** @param {unknown} value */
function present(value) {
  if (value === undefined || value === null) return undefined;
  const trimmed = String(value).trim();
  return trimmed === "" ? undefined : trimmed;
}

/**
 * Same rule as productEnv(): ANIMINDLY_* wins, ANIMIND_* is the fallback.
 * @param {string} suffix
 * @param {EnvMap} [env]
 */
export function productEnv(suffix, env = process.env) {
  return present(env[`ANIMINDLY_${suffix}`]) ?? present(env[`ANIMIND_${suffix}`]);
}

/**
 * Same rule as blobAccess() in lib/accounts/config.ts.
 * @param {EnvMap} [env]
 * @returns {"public" | "private"}
 */
export function blobAccess(env = process.env) {
  return productEnv("BLOB_ACCESS", env) === "private" ? "private" : "public";
}

export function chargeBlobKey(file) {
  return `${BLOB_PREFIX}${file}`;
}

export function isPngMagic(bytes) {
  if (!bytes || bytes.length < PNG_MAGIC.length) return false;
  return PNG_MAGIC.every((value, index) => bytes[index] === value);
}

/** @param {EnvMap} [env] */
export function sessionCookieValue(env = process.env) {
  return productEnv("SESSION_COOKIE", env);
}

/** @param {EnvMap} [env] */
export function blobToken(env = process.env) {
  return present(env.BLOB_READ_WRITE_TOKEN);
}

/**
 * @param {unknown} text
 * @param {Array<string | undefined>} secrets
 */
export function redactSecrets(text, secrets) {
  let out = String(text ?? "");
  for (const secret of secrets) {
    if (!secret) continue;
    out = out.split(secret).join("[redacted]");
  }
  return out;
}

function parseEnvFile(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const body = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const eq = body.indexOf("=");
    if (eq <= 0) continue;
    const key = body.slice(0, eq).trim();
    let value = body.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) out[key] = value;
  }
  return out;
}

async function readEnvFile(file) {
  try {
    return parseEnvFile(await readFile(file, "utf8"));
  } catch (error) {
    if (error && error.code === "ENOENT") return {};
    throw error;
  }
}

/** Loads `.env` then `.env.local`. Existing process variables win. */
export async function loadLocalEnv(cwd = process.cwd(), env = process.env) {
  if (productEnv("SKIP_ENV_FILE", env) === "1") return;
  const merged = {
    ...(await readEnvFile(path.join(cwd, ".env"))),
    ...(await readEnvFile(path.join(cwd, ".env.local"))),
  };
  for (const [key, value] of Object.entries(merged)) {
    if (env[key] === undefined) env[key] = value;
  }
}

export function parseArgs(argv) {
  const args = {
    folder: DEFAULT_HEADS_DIR,
    dryRun: false,
    via: null,
    origin: null,
    help: false,
  };
  const rest = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "--dry-run") {
      args.dryRun = true;
      continue;
    }
    if (token === "--help" || token === "-h") {
      args.help = true;
      continue;
    }
    if (token === "--via-api") {
      args.via = "api";
      continue;
    }
    if (token === "--via") {
      const value = argv[i + 1];
      if (value !== "blob" && value !== "api") {
        throw new ChargeHeadUploadError("Use --via blob or --via api.");
      }
      args.via = value;
      i += 1;
      continue;
    }
    if (token === "--origin") {
      const value = argv[i + 1];
      if (!value || value.startsWith("--")) {
        throw new ChargeHeadUploadError("Use --origin with a URL.");
      }
      args.origin = value;
      i += 1;
      continue;
    }
    if (token.startsWith("--")) {
      throw new ChargeHeadUploadError(`Unknown flag: ${token}`);
    }
    rest.push(token);
  }
  if (rest.length > 1) {
    throw new ChargeHeadUploadError("Pass at most one folder argument.");
  }
  if (rest[0]) args.folder = rest[0];
  return args;
}

/**
 * @param {"blob" | "api" | null} requested
 * @param {EnvMap} [env]
 * @returns {"blob" | "api"}
 */
export function resolveVia(requested, env = process.env) {
  if (requested === "blob" || requested === "api") return requested;
  if (sessionCookieValue(env) && !blobToken(env)) return "api";
  return "blob";
}

/**
 * @param {string | null | undefined} explicit
 * @param {EnvMap} [env]
 */
export function resolveOrigin(explicit, env = process.env) {
  const origin = present(explicit) ?? productEnv("AUTH_URL", env);
  if (!origin) {
    throw new ChargeHeadUploadError("Set --origin or ANIMINDLY_AUTH_URL for API upload.");
  }
  return origin.replace(/\/+$/, "");
}

export function cookieHeader(raw) {
  const value = present(raw);
  if (!value) {
    throw new ChargeHeadUploadError("Set ANIMINDLY_SESSION_COOKIE for API upload.");
  }
  if (value.startsWith(`${SESSION_COOKIE_NAME}=`) || value.includes(";")) return value;
  return `${SESSION_COOKIE_NAME}=${value}`;
}

function readHeadFile(folder, file) {
  const filePath = path.join(folder, file);
  if (!existsSync(filePath) || !statSync(filePath).isFile()) {
    throw new ChargeHeadUploadError(`Missing ${file} in ${folder}`);
  }
  const bytes = readFileSync(filePath);
  if (bytes.length === 0) {
    throw new ChargeHeadUploadError(`${file} is empty`);
  }
  if (bytes.length > CHARGE_HEAD_MAX_BYTES) {
    throw new ChargeHeadUploadError(`${file} is larger than 10MB`);
  }
  if (!isPngMagic(bytes)) {
    throw new ChargeHeadUploadError(`${file} is not a PNG`);
  }
  return { file, filePath, bytes, key: chargeBlobKey(file) };
}

export function loadChargeHeads(folder) {
  const resolved = path.resolve(folder);
  if (!existsSync(resolved) || !statSync(resolved).isDirectory()) {
    throw new ChargeHeadUploadError(`Folder not found: ${folder}`);
  }
  return CHARGE_HEAD_FILES.map((file) => readHeadFile(resolved, file));
}

/**
 * @param {string} key
 * @param {Buffer} bytes
 * @param {{ access: "public" | "private", addRandomSuffix: boolean, allowOverwrite: boolean, contentType: string, token: string }} options
 */
async function defaultPut(key, bytes, options) {
  const { put } = await import("@vercel/blob");
  return put(key, bytes, options);
}

/** @param {EnvMap} env */
function secretsFrom(env) {
  return [blobToken(env), sessionCookieValue(env)].filter(Boolean);
}

/**
 * @param {(line: string) => void} logger
 * @param {string} message
 * @param {string[]} secrets
 */
function logLine(logger, message, secrets) {
  logger(redactSecrets(message, secrets));
}

/**
 * Validates the three PNGs and uploads them, or reports the plan on dry-run.
 * `put` and `fetchImpl` are injected by tests so the Blob SDK and HTTP stay mocked.
 * @param {{
 *   env?: EnvMap,
 *   log?: (line: string) => void,
 *   folder?: string,
 *   dryRun?: boolean,
 *   via?: "blob" | "api" | null,
 *   origin?: string | null,
 *   put?: (key: string, bytes: Buffer, options: { access: "public" | "private", addRandomSuffix: boolean, allowOverwrite: boolean, contentType: string, token: string }) => Promise<unknown> | unknown,
 *   fetchImpl?: (url: string, init: { method: string, headers: Record<string, string>, body: Buffer }) => Promise<{ ok: boolean, status: number }>,
 * }} [options]
 */
export async function uploadChargeHeads(options = {}) {
  const env = options.env ?? process.env;
  const logger = options.log ?? console.log;
  const secrets = secretsFrom(env);
  const folder = options.folder ?? DEFAULT_HEADS_DIR;
  const dryRun = Boolean(options.dryRun);
  const via = resolveVia(options.via ?? null, env);
  const access = blobAccess(env);
  const heads = loadChargeHeads(folder);

  const plan = heads.map((head) => ({
    file: head.file,
    key: head.key,
    bytes: head.bytes.length,
  }));

  if (dryRun) {
    logLine(logger, `dry-run via=${via} access=${access} folder=${path.resolve(folder)}`, secrets);
    for (const item of plan) {
      logLine(logger, `${item.file} -> ${item.key} (${item.bytes} bytes)`, secrets);
    }
    return { ok: true, dryRun: true, via, access, files: plan };
  }

  if (via === "blob") {
    const token = blobToken(env);
    if (!token) {
      throw new ChargeHeadUploadError("Set BLOB_READ_WRITE_TOKEN for Blob upload.");
    }
    const put = options.put ?? defaultPut;
    const uploaded = [];
    for (const head of heads) {
      try {
        await put(head.key, head.bytes, {
          access,
          addRandomSuffix: false,
          allowOverwrite: true,
          contentType: "image/png",
          token,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new ChargeHeadUploadError(`Blob upload failed for ${head.file}: ${redactSecrets(message, secrets)}`);
      }
      uploaded.push({ file: head.file, key: head.key, bytes: head.bytes.length });
      logLine(logger, `uploaded ${head.file} -> ${head.key} access=${access}`, secrets);
    }
    return { ok: true, dryRun: false, via, access, files: uploaded };
  }

  const origin = resolveOrigin(options.origin, env);
  const cookie = cookieHeader(sessionCookieValue(env));
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new ChargeHeadUploadError("fetch is not available for API upload.");
  }
  const uploaded = [];
  for (const head of heads) {
    const url = `${origin}/api/packs/charge-approved/${head.file}`;
    let response;
    try {
      response = await fetchImpl(url, {
        method: "PUT",
        headers: {
          "content-type": "image/png",
          cookie,
        },
        body: head.bytes,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new ChargeHeadUploadError(`API upload failed for ${head.file}: ${redactSecrets(message, secrets)}`);
    }
    if (!response.ok) {
      throw new ChargeHeadUploadError(`API upload failed for ${head.file}: HTTP ${response.status}`);
    }
    uploaded.push({ file: head.file, key: head.key, bytes: head.bytes.length });
    logLine(logger, `uploaded ${head.file} via PUT ${url}`, secrets);
  }
  return { ok: true, dryRun: false, via, access, files: uploaded };
}

export function usage() {
  return [
    "Usage: node scripts/upload-charge-heads.mjs [folder] [--dry-run] [--via blob|api] [--origin URL]",
    `Default folder: ${DEFAULT_HEADS_DIR}`,
    "Blob mode reads BLOB_READ_WRITE_TOKEN. API mode reads ANIMINDLY_SESSION_COOKIE.",
  ].join("\n");
}

async function main(argv = process.argv.slice(2)) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      console.log(usage());
      return;
    }
    await loadLocalEnv();
    await uploadChargeHeads({
      folder: args.folder,
      dryRun: args.dryRun,
      via: args.via,
      origin: args.origin,
    });
  } catch (error) {
    const secrets = secretsFrom(process.env);
    const message = error instanceof Error ? error.message : String(error);
    console.error(redactSecrets(message, secrets));
    process.exitCode = 1;
  }
}

const invoked = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (invoked === import.meta.url) {
  void main();
}
