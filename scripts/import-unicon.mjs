// Converts the UNICON image library catalogue into this site's media format.
//
//   node scripts/import-unicon.mjs              -> writes data/unicon.json
//   node scripts/import-unicon.mjs --previews   -> also copies preview images into previews/unicon/
//
// Source: source/unicon-catalogue.json (from https://ryn2005s.github.io/unicon-image-library/catalogue.json)

import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_SITE = "https://ryn2005s.github.io/unicon-image-library/";

// Folder "edition" in the old library -> event id on this site
const EDITION_TO_EVENT = {
  "2024 folder label": "unicon-2024",
  "2025 folder label": "unicon-2025",
  "2026 folder label": "unicon-2026",
  "Society resources": "nes-resources",
};

// Old category -> sub-event name on this site
const CATEGORY_TO_SUB = {
  "Committee and team": "Core Team",
  "Pitching competition": "Pitch",
  "Talks panels and firesides": "Talks & Panels",
  "Workshops and masterclasses": "Workshops",
  "Startup carnival and demos": "Startup Carnival",
  "Networking and startup carnival": "Startup Carnival",
  "Sponsor activations": "Sponsors",
  "Ceremonies and guests of honour": "Ceremonies & Guests",
  "Awards and appreciation": "Awards",
  "Awards and winners": "Awards",
  "Group photos": "Group Photos",
  "Audience and candid moments": "Audience & Candids",
  "Registration and arrivals": "Registration",
  "Emcees and event hosts": "Emcees",
  "Catering and breaks": "Catering",
  "Speaker portraits": "Speaker Portraits",
  "Venue and wayfinding": "Venue",
  "Event signage and branding": "Signage & Branding",
  "Publicity and event artwork": "Publicity Artwork",
  "Logos": "Logos",
  "Mascots and illustrations": "Mascots",
  "Other NES events": "Other NES Events",
  "Other event photos": "Other Photos",
  "Internal references": "Internal References",
};

const GRAPHIC_SUBS = new Set(["Publicity Artwork", "Logos", "Mascots", "Signage & Branding"]);
const GRAPHIC_FORMATS = new Set(["AI", "EPS", "SVG"]);

const args = new Set(process.argv.slice(2));
const catalogue = JSON.parse(await readFile(path.join(ROOT, "source/unicon-catalogue.json"), "utf8"));

const items = [];
const skipped = [];
for (const x of catalogue) {
  // Respect what the old library kept private
  if (x.previewKind === "Private reference" || x.availability === "Access required" ||
      x.availability?.startsWith("Preview withheld")) {
    skipped.push(x.ref);
    continue;
  }
  const event = EDITION_TO_EVENT[x.edition];
  const sub = CATEGORY_TO_SUB[x.category] ?? x.category;
  if (!event) { skipped.push(x.ref); continue; }
  items.push({
    id: x.ref,
    name: x.name,
    event,
    sub,
    session: x.subcategory || "",
    type: GRAPHIC_SUBS.has(sub) || GRAPHIC_FORMATS.has(x.format) ? "graphic" : "photo",
    format: x.format,
    thumb: x.preview ? `previews/unicon/${path.basename(x.preview)}` : "",
    open: x.source,
  });
}

await mkdir(path.join(ROOT, "data"), { recursive: true });
await writeFile(path.join(ROOT, "data/unicon.json"), "[\n" + items.map(i => JSON.stringify(i)).join(",\n") + "\n]\n");
console.log(`data/unicon.json: ${items.length} items (${skipped.length} private/withheld left out: ${skipped.join(", ")})`);

if (args.has("--previews")) {
  const dir = path.join(ROOT, "previews/unicon");
  await mkdir(dir, { recursive: true });
  const todo = items.filter(i => i.thumb);
  let done = 0, fetched = 0, failed = [];
  const worker = async () => {
    while (todo.length) {
      const it = todo.shift();
      const file = path.join(ROOT, it.thumb);
      try { await access(file); done++; continue; } catch {}
      try {
        const res = await fetch(SOURCE_SITE + "previews/" + path.basename(it.thumb));
        if (!res.ok) throw new Error(res.status);
        await writeFile(file, Buffer.from(await res.arrayBuffer()));
        fetched++;
      } catch (e) { failed.push(`${it.id} (${e.message})`); }
      if (++done % 200 === 0) console.log(`  ${done} previews checked`);
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  console.log(`previews: ${fetched} downloaded, ${failed.length} failed${failed.length ? ": " + failed.join(", ") : ""}`);
}
