import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeImportFiles } from "../lib/accounts/factory-pack";

/**
 * Builds a local Isaac Newton folder from a factory pack.
 *   npx tsx scripts/prepare-newton-import.ts --from /path/to/assets/puppets --out /path/to/newton_import
 * The output is puppet.json + views + layers/<view>/. Do not commit the PNG output.
 * Diogo has not approved this pack. Seed and login do not import it.
 */
function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : undefined;
}

async function collect(dir: string, prefix = ""): Promise<{ path: string; bytes: Buffer }[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const files: { path: string; bytes: Buffer }[] = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const abs = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      files.push(...(await collect(abs, rel)));
      continue;
    }
    if (!entry.isFile()) continue;
    files.push({ path: rel, bytes: await readFile(abs) });
  }
  return files;
}

async function main() {
  const from = arg("from");
  const out = arg("out");
  if (!from || !out) {
    console.error("Uso: npx tsx scripts/prepare-newton-import.ts --from <pasta dos puppets> --out <pasta de import>");
    process.exit(1);
  }
  const converted = normalizeImportFiles(await collect(from));
  for (const file of converted) {
    const dest = path.join(out, file.path);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, file.bytes);
  }
  console.log(JSON.stringify({ files: converted.length, out }, null, 2));
}

void main();
