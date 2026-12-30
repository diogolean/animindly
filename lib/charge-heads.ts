import { existsSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { blobAccess, blobConfigError, onVercel, usesBlob } from "./accounts/config";
import type { Role } from "./accounts/types";
import {
  APPROVED_CHARGE_FILES,
  type ApprovedHeads,
} from "./charge-parity";
import { cropRaster, decodePngRgba, encodePngRgba, opaqueBounds } from "./png-rgba";

const APPROVED_DIR = path.join(process.cwd(), "private/characters/einstein-charge-approved/einstein_v1");
const FALLBACK_FRONT = path.join(process.cwd(), "private/characters/einstein-charge/views/front.png");
const BLOB_PREFIX = "packs/charge-approved/";
const PNG_MAGIC = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
export const CHARGE_HEAD_MAX_BYTES = 10 * 1024 * 1024;

const cropped = new Map<string, { png: Uint8Array; canvas: { w: number; h: number } }>();

export type ChargeHeadPng = { png: Uint8Array; canvas: { w: number; h: number } };

export type ChargeHeadUpload =
  | { ok: true; file: ApprovedChargeFile }
  | { ok: false; status: number; error: string; code: string };

type ApprovedChargeFile = (typeof APPROVED_CHARGE_FILES)[keyof typeof APPROVED_CHARGE_FILES];

async function readChargeBlob(key: string): Promise<Buffer | null> {
  const { get } = await import("@vercel/blob");
  const result = await get(key, { access: blobAccess() });
  if (!result || result.statusCode !== 200 || !result.stream) return null;
  return Buffer.from(await new Response(result.stream).arrayBuffer());
}

async function writeChargeBlob(key: string, bytes: Buffer): Promise<void> {
  const { put } = await import("@vercel/blob");
  await put(key, bytes, {
    access: blobAccess(),
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "image/png",
  });
}

/** Blob IO used by approved-head reads and admin uploads. Tests replace these methods. */
export const chargeBlobStore = {
  read: readChargeBlob,
  write: writeChargeBlob,
};

export function isApprovedChargeFile(file: string): file is ApprovedChargeFile {
  return (Object.values(APPROVED_CHARGE_FILES) as string[]).includes(file);
}

export function canUploadApprovedChargeHeads(role: Role): boolean {
  return role === "admin" || role === "super_admin";
}

export function isPngMagic(bytes: Uint8Array): boolean {
  if (bytes.length < PNG_MAGIC.length) return false;
  return PNG_MAGIC.every((value, index) => bytes[index] === value);
}

export function clearChargeHeadCache(): void {
  cropped.clear();
}

export function chargeBlobKey(file: string): string {
  return `${BLOB_PREFIX}${file}`;
}

function approvedDiskPath(file: string): string {
  return path.join(APPROVED_DIR, file);
}

function readDiskFile(filePath: string): Buffer | null {
  if (!existsSync(/*turbopackIgnore: true*/ filePath)) return null;
  try {
    return readFileSync(/*turbopackIgnore: true*/ filePath);
  } catch {
    return null;
  }
}

function usablePng(bytes: Uint8Array | null): bytes is Uint8Array {
  return Boolean(bytes && decodePngRgba(bytes));
}

async function readBlobBytes(file: string): Promise<Buffer | null> {
  if (!usesBlob()) return null;
  try {
    return await chargeBlobStore.read(chargeBlobKey(file));
  } catch {
    return null;
  }
}

/**
 * Bytes for one approved head.
 * Blob when configured, then the gitignored approved folder, then the committed front view.
 */
async function loadHeadBytes(file: ApprovedChargeFile): Promise<Uint8Array | null> {
  const blob = await readBlobBytes(file);
  if (usablePng(blob)) return blob;
  const disk = readDiskFile(approvedDiskPath(file));
  if (usablePng(disk)) return disk;
  if (file !== APPROVED_CHARGE_FILES.front) return null;
  const fallback = readDiskFile(FALLBACK_FRONT);
  return usablePng(fallback) ? fallback : null;
}

function cropHead(bytes: Uint8Array): ChargeHeadPng | null {
  const raster = decodePngRgba(bytes);
  if (!raster) return null;
  const cut = cropRaster(raster, opaqueBounds(raster));
  const png = encodePngRgba(cut);
  return { png, canvas: { w: cut.width, h: cut.height } };
}

export async function chargeHeadPng(file: string): Promise<ChargeHeadPng | null> {
  if (!isApprovedChargeFile(file)) return null;
  const cached = cropped.get(file);
  if (cached) return cached;
  const bytes = await loadHeadBytes(file);
  if (!bytes) return null;
  const value = cropHead(bytes);
  if (!value) return null;
  cropped.set(file, value);
  return value;
}

export async function discoverApprovedHeads(): Promise<ApprovedHeads | null> {
  const front = await chargeHeadPng(APPROVED_CHARGE_FILES.front);
  if (!front) return null;
  const left = await chargeHeadPng(APPROVED_CHARGE_FILES.left);
  const right = await chargeHeadPng(APPROVED_CHARGE_FILES.right);
  const url = (file: string) => `/api/packs/charge-approved/${file}`;
  return {
    front: { file: APPROVED_CHARGE_FILES.front, url: url(APPROVED_CHARGE_FILES.front), canvas: front.canvas },
    left: left ? { file: APPROVED_CHARGE_FILES.left, url: url(APPROVED_CHARGE_FILES.left), canvas: left.canvas } : null,
    right: right ? { file: APPROVED_CHARGE_FILES.right, url: url(APPROVED_CHARGE_FILES.right), canvas: right.canvas } : null,
  };
}

export async function putApprovedChargeHead(file: string, bytes: Buffer): Promise<void> {
  if (!isApprovedChargeFile(file)) throw new Error("Arquivo de cabeça inválido");
  if (usesBlob()) {
    await chargeBlobStore.write(chargeBlobKey(file), bytes);
    clearChargeHeadCache();
    return;
  }
  if (onVercel()) throw blobConfigError();
  await mkdir(APPROVED_DIR, { recursive: true });
  await writeFile(approvedDiskPath(file), bytes);
  clearChargeHeadCache();
}

export async function acceptApprovedChargeUpload(
  actor: { role: Role },
  file: string,
  bytes: Buffer,
): Promise<ChargeHeadUpload> {
  if (!canUploadApprovedChargeHeads(actor.role)) {
    return { ok: false, status: 403, error: "Sem permissão", code: "forbidden" };
  }
  if (!isApprovedChargeFile(file)) {
    return { ok: false, status: 400, error: "Arquivo inválido", code: "invalid_file" };
  }
  if (bytes.length === 0 || bytes.length > CHARGE_HEAD_MAX_BYTES) {
    return { ok: false, status: bytes.length > CHARGE_HEAD_MAX_BYTES ? 413 : 400, error: "PNG inválido", code: "invalid_png" };
  }
  if (!isPngMagic(bytes)) {
    return { ok: false, status: 400, error: "PNG inválido", code: "invalid_png" };
  }
  await putApprovedChargeHead(file, bytes);
  return { ok: true, file };
}
