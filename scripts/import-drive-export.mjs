// Unpacks the "media-library-export" download from Drive into the site.
//
//   node scripts/import-drive-export.mjs <zip or folder> [more zips...]
//
// Drive may split a big download into several zips; pass them all.
// Result: data/drive.json and previews/drive/<id>.jpg

import { mkdtemp, readdir, readFile, writeFile, mkdir, copyFile, stat, rm } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inputs = process.argv.slice(2);
if (!inputs.length) {
  console.error("Usage: node scripts/import-drive-export.mjs <zip or folder> [more zips...]");
  process.exit(1);
}

const tmp = await mkdtemp(path.join(os.tmpdir(), "drive-export-"));
const roots = [];
for (const inp of inputs) {
  const p = path.resolve(inp);
  if ((await stat(p)).isDirectory()) { roots.push(p); continue; }
  const dest = path.join(tmp, path.basename(p, ".zip"));
  await mkdir(dest, { recursive: true });
  execFileSync("tar", ["-xf", p, "-C", dest]);   // Windows 10+ tar reads .zip
  roots.push(dest);
}

// Find drive.json and every previews/ file, wherever they sit inside the zips
async function* walk(dir) {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full); else yield full;
  }
}
// The export holds previews-001.zip, previews-002.zip… (and maybe a previews/ folder): unpack inner zips too.
for (const r of roots) {
  for await (const f of walk(r)) {
    if (/\.zip$/i.test(f)) {
      const dest = f.replace(/\.zip$/i, "");
      await mkdir(dest, { recursive: true });
      execFileSync("tar", ["-xf", f, "-C", dest]);
    }
  }
}
let driveJson = null;
const previews = new Map();
for (const r of roots) {
  for await (const f of walk(r)) {
    const b = path.basename(f);
    if (b === "drive.json") driveJson = f;
    else if (/\.(jpe?g|png|webp)$/i.test(b)) previews.set(b, f);
  }
}
if (!driveJson) { console.error("No drive.json found in the export. Did the script finish a run?"); process.exit(1); }

const items = JSON.parse(await readFile(driveJson, "utf8"));
const outDir = path.join(ROOT, "previews/drive");
await mkdir(outDir, { recursive: true });

let copied = 0, missing = [];
for (const it of items) {
  const want = it.thumb ? path.basename(it.thumb) : null;
  const src = want && previews.get(want);
  if (src) {
    await copyFile(src, path.join(outDir, want));
    it.thumb = "previews/drive/" + want;
    it.hi = true;
    copied++;
  } else {
    // Preview not in this download: fall back to Drive's own thumbnail link
    it.thumb = `https://drive.google.com/thumbnail?id=${it.id}&sz=w480`;
    it.hi = false;
    missing.push(it.name);
  }
}
await writeFile(path.join(ROOT, "data/drive.json"), "[\n" + items.map(i => JSON.stringify(i)).join(",\n") + "\n]\n");
await rm(tmp, { recursive: true, force: true });

const counts = {};
for (const it of items) counts[`${it.event} / ${it.sub}`] = (counts[`${it.event} / ${it.sub}`] || 0) + 1;
console.log(`data/drive.json: ${items.length} items, ${copied} previews copied to previews/drive/`);
console.log(Object.entries(counts).sort().map(([k, n]) => `  ${k}: ${n}`).join("\n"));
if (missing.length) console.log(`${missing.length} without a saved preview (they use Drive's link instead): ${missing.slice(0, 20).join(", ")}${missing.length > 20 ? " …" : ""}`);
