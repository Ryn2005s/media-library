/**
 * Imports the Ground Zero, Lessons and brand-asset photos/videos from Drive
 * into the Media Library site.
 *
 * It creates a folder in your Drive called "media-library-export" containing:
 *   drive.json          the list of every photo/video, its event and sub-event
 *   previews-NNN.zip    ~800px previews of each one (works for .ARW, .HEIC and videos)
 *   listing.json, done.json   progress, so a rerun carries on where it stopped
 *
 * How to run:
 *   1. Go to https://script.google.com -> New project.
 *   2. Paste this whole file in, replacing what's there. Save (Ctrl+S).
 *   3. Pick "importDriveMedia" in the function dropdown and click Run.
 *      Approve the permission prompt (it reads your Drive and creates the export folder).
 *   4. Google stops scripts after 6 minutes. If the log ends with "Run again",
 *      click Run again; it carries on where it stopped. Repeat until it says "All done".
 *   5. In Drive, right-click "media-library-export" -> Download. Send the .zip to Claude.
 *
 * To add a new event later: add a block to SOURCES and the event to data/events.json.
 */

// Each source: a Drive folder, the event it belongs to, and how its contents map to sub-events.
//   sub:          every file in the folder (and below) goes to this sub-event
//   children:     first-level subfolder name -> sub-event (files deeper down inherit it)
//   childrenAsIs: true -> each first-level subfolder's own name is the sub-event
//   loose:        sub-event for files sitting directly in the folder; omit to skip them
//   onlyMapped:   true -> ignore subfolders not listed in children
const SOURCES = [
  // ---- Ground Zero 2024 ----
  {
    folder: "1EwaqiB_LRcen1YYKPqHNa90UMsel7pkp", event: "gz-2024",            // "Photos"
    children: {
      "Exhibition": "Exhibition",
      "Finalist pitch": "Finalist Pitch",
      "Lunch": "Lunch",
      "Operation BTS": "Behind the Scenes",
      "Prize Presentation": "Prize Presentation",
      "Side Quest": "Side Quest",
    },
    loose: "Unsorted",
  },
  { folder: "1zBsfc4ETX_5slOhtSjYAiLvGGgOcPiNA", event: "gz-2024", sub: "Graphics & Visuals" }, // "Visuals"

  // ---- Ground Zero 2025 ----
  {
    folder: "1ZJPj23b2i_aMF0GPLgE_uwemvwZZ4mPt", event: "gz-2025",            // "Raw Content"
    children: {
      "GZ Day 1": "Day 1",
      "GZ Day 7": "Day 7",
      "Ground Zero 2025 [For Participants]": "Participant Photos",
      "AVA": "Partner: AVA",
      "UOB": "Partner: UOB",
    },
    loose: "Unsorted",
  },
  { folder: "1EXgFeVYm2CxvihGBdBq62q_jcog63Of_", event: "gz-2025", sub: "The Big Picture @ Suntec" },

  // ---- Ground Zero marketing drive: pictures link + brand assets, found by folder name ----
  {
    folder: "1asyk4wOQ2Ew2q9gAaRpbaCfFTqd5HcPR", event: "gz-assets",          // "Marketing" (Folder A)
    children: {
      "Logos": "Logos",
      "Merch": "Merch",
      "Promo posters": "Promo Posters",
    },
    onlyMapped: true,
  },
  { folder: "1v6q3A-lSdO4TyyvheZP_ZYsY3QQ1qK6KqUkhjwfzvfM", event: "gz-2024", sub: "General Photos" }, // "Ground Zero 2024 Pictures"

  // ---- Lessons (photos and videos both use "Lesson N" subfolders) ----
  { folder: "1EWHZHXZh1AuPClP4cAm_FWbTpw1jUENg", event: "lessons", childrenAsIs: true, loose: "Unsorted" },
  { folder: "1hjgqREj2zwZFWfTjGA28FHUBz8weZ_zz", event: "lessons", childrenAsIs: true, loose: "Unsorted" },

  // ---- NES Photo Repository (Society-Wide Resources): each numbered folder is an event ----
  //   eventFolders: subfolder name -> [event id, sub-event for files directly inside]
  //   Deeper subfolders become sub-events under their own names.
  //   keepExisting: files already in the UNICON library keep their UNICON categories.
  {
    folder: "13VdspchecZ7VX5705lQH3gNU3MRmVzZw",
    eventFolders: {
      "0001 - Atlas Incubator 2023 Batch": ["atlas-incubator-2023", "Photos"],
      "0002 - NES Welcome Night AY2023/2024": ["nes-welcome-night-2023", "Photos"],
      "0003 - CATALYSTxAI AY2023/2024": ["catalystxai-2023", "Photos"],
      "0004 - NES 2023 EOY Cohesion": ["nes-eoy-cohesion-2023", "Photos"],
      "0005 - UNICON AY2023/2024": ["unicon-2024", "General Photos", "keepExisting"],
      "0006 - NES x SingCham MOU Signing": ["nes-singcham-mou", "Photos"],
      "0007 - Student Life Fair 2024": ["student-life-fair-2024", "Photos"],
      "0008 - Leadership Photoshoot 2024": ["nes-resources", "Core Team", "keepExisting"],
      "0009 - NES Start 2024/2025 Phase 1": ["nes-start-2024", "Photos"],
      "0010 - CatalystX 2024": ["catalystx-2024", "Photos"],
    },
  },
];

const EXPORT_FOLDER = "media-library-export";
const PREVIEW_PX = 800;
const TIME_BUDGET_MS = 4.6 * 60 * 1000;   // stop before Google's 6-minute limit
const BATCH = 25;
const ZIP_MAX_BYTES = 35 * 1024 * 1024;   // Apps Script files max out near 50 MB
const GRAPHIC_EXT = /\.(png|svg|ai|eps|psd|pdf|gif)$/i;
const RAW_EXT = /\.(arw|heic|heif|cr2|cr3|nef|dng|raf)$/i;

function importDriveMedia() {
  const started = Date.now();
  const exportFolder = getOrCreateFolder_(DriveApp.getRootFolder(), EXPORT_FOLDER);
  const previewFolder = getOrCreateFolder_(exportFolder, "previews"); // single previews from older runs

  // 1. List everything (cached after the first run; re-listed if SOURCES changes)
  const problems = [];
  const sourcesKey = Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(SOURCES)));
  let cache = readJson_(exportFolder, "listing.json");
  let items;
  if (cache && cache.key === sourcesKey) {
    items = cache.items;
    problems.push.apply(problems, cache.problems || []);
    Logger.log("Using the saved file list: " + items.length + " photos/videos/graphics.");
  } else {
    items = listAll_(problems);
    writeJson_(exportFolder, "listing.json", { key: sourcesKey, items: items, problems: problems });
    Logger.log("Listed " + items.length + " photos/videos/graphics.");
  }

  // 2. Which previews exist already? (done.json from zipped runs + single files from older runs)
  const have = readJson_(exportFolder, "done.json") || {};
  const it = previewFolder.getFiles();
  while (it.hasNext()) { const f = it.next(); have[f.getName().replace(/\.\w+$/, "")] = f.getName(); }
  let zipNo = 1;
  while (exportFolder.getFilesByName(zipName_(zipNo)).hasNext()) zipNo++;

  // 3. Make the missing previews, in batches, packed into zips, until time runs out
  const token = ScriptApp.getOAuthToken();
  const auth = { Authorization: "Bearer " + token };
  const todo = items.filter(function (x) { return !have[x.id]; });
  let made = 0, failed = [], ranOut = false;
  let pending = [], pendingBytes = 0;
  function flush_() {
    if (!pending.length) return;
    exportFolder.createFile(Utilities.zip(pending, zipName_(zipNo++)));
    pending = []; pendingBytes = 0;
    writeJson_(exportFolder, "done.json", have);
  }
  for (let i = 0; i < todo.length; i += BATCH) {
    if (Date.now() - started > TIME_BUDGET_MS) { ranOut = true; break; }
    const batch = todo.slice(i, i + BATCH);

    // 3a. ask the Drive API for each file's thumbnail link
    const meta = UrlFetchApp.fetchAll(batch.map(function (x) {
      return {
        url: "https://www.googleapis.com/drive/v3/files/" + x.id + "?fields=thumbnailLink&supportsAllDrives=true",
        headers: auth, muteHttpExceptions: true,
      };
    }));
    const links = meta.map(function (r) {
      if (r.getResponseCode() !== 200) return null;
      const l = JSON.parse(r.getContentText()).thumbnailLink;
      return l ? l.replace(/=s\d+$/, "=s" + PREVIEW_PX) : null;
    });

    // 3b. download the thumbnails
    const reqs = [], idx = [];
    links.forEach(function (l, k) { if (l) { reqs.push({ url: l, headers: auth, muteHttpExceptions: true }); idx.push(k); } });
    const imgs = reqs.length ? UrlFetchApp.fetchAll(reqs) : [];
    const got = {};
    imgs.forEach(function (r, n) { if (r.getResponseCode() === 200) got[idx[n]] = r.getBlob(); });

    batch.forEach(function (x, k) {
      let blob = got[k];
      if (!blob) {
        try { blob = DriveApp.getFileById(x.id).getThumbnail(); } catch (e) { blob = null; } // small fallback
      }
      if (!blob) { failed.push(x.name); return; }
      const ext = /png/.test(blob.getContentType()) ? "png" : "jpg";
      pending.push(blob.setName(x.id + "." + ext));
      pendingBytes += blob.getBytes().length;
      have[x.id] = x.id + "." + ext;
      made++;
    });
    if (pendingBytes > ZIP_MAX_BYTES) flush_();
  }
  flush_();

  // 4. Write drive.json (every run, so it's always usable)
  items.forEach(function (x) { x.thumb = have[x.id] ? "previews/drive/" + have[x.id] : ""; x.hi = !!have[x.id]; });
  const json = "[\n" + items.map(function (o) { return JSON.stringify(o); }).join(",\n") + "\n]\n";
  const old = exportFolder.getFilesByName("drive.json");
  if (old.hasNext()) old.next().setContent(json);
  else exportFolder.createFile("drive.json", json, "application/json");

  // 5. Report
  const counts = {};
  items.forEach(function (o) { const k = o.event + " / " + o.sub; counts[k] = (counts[k] || 0) + 1; });
  Logger.log("Per sub-event:\n" + Object.keys(counts).sort().map(function (k) { return "  " + k + ": " + counts[k]; }).join("\n"));
  if (problems.length) Logger.log("Check these:\n  " + problems.join("\n  "));
  if (failed.length) Logger.log("No preview available for " + failed.length + ": " + failed.slice(0, 30).join(", "));
  const left = items.filter(function (x) { return !have[x.id]; }).length - failed.length;
  Logger.log("Made " + made + " previews this run. " +
    (ranOut ? left + " still to do. Run again to continue." : "All done. Download the '" + EXPORT_FOLDER + "' folder: " + exportFolder.getUrl()));
}

// ---------- listing ----------
function listAll_(problems) {
  const out = [], seen = {};
  SOURCES.forEach(function (src) {
    const root = resolveFolder_(src.folder, problems);
    if (!root) return;
    if (src.eventFolders) {
      const evs = root.getFolders();
      while (evs.hasNext()) {
        const evFolder = evs.next();
        const name = evFolder.getName();
        let rule = src.eventFolders[name];
        if (!rule) {
          rule = [name.replace(/^\d+\s*-\s*/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), "Photos"];
          problems.push("New event folder '" + name + "' -> event id '" + rule[0] + "'. Add it to data/events.json to name it.");
        }
        const keep = rule[2] === "keepExisting";
        eachFile_(evFolder, function (f) { add_(f, rule[0], rule[1], keep); });
        const subs = evFolder.getFolders();
        while (subs.hasNext()) {
          const s = subs.next();
          const subName = s.getName();
          walk_(s, function (f) { add_(f, rule[0], subName, keep); });
        }
      }
      return;
    }
    if (src.sub || src.loose) eachFile_(root, function (f) { add_(f, src.event, src.sub || src.loose); });
    const subs = root.getFolders();
    while (subs.hasNext()) {
      const child = subs.next();
      const name = child.getName();
      let sub = src.sub || (src.children && src.children[name]) || (src.childrenAsIs ? name : null);
      if (!sub) {
        if (src.onlyMapped) continue;
        sub = name;
        problems.push("No mapping for subfolder '" + name + "' in '" + root.getName() + "', used its name");
      }
      walk_(child, function (f) { add_(f, src.event, sub); });
    }
  });
  out.sort(function (a, b) {
    return a.event.localeCompare(b.event) || a.sub.localeCompare(b.sub, undefined, { numeric: true }) || a.name.localeCompare(b.name);
  });
  return out;

  function add_(file, event, sub, keepExisting) {
    let f = file;
    if (f.getMimeType() === "application/vnd.google-apps.shortcut") {
      try { f = DriveApp.getFileById(f.getTargetId()); } catch (e) { return; }
    }
    const id = f.getId();
    if (seen[id]) return;
    const mime = f.getMimeType(), name = f.getName();
    let type;
    if (mime.indexOf("video/") === 0) type = "video";
    else if (mime.indexOf("image/") === 0 || RAW_EXT.test(name)) type = GRAPHIC_EXT.test(name) ? "graphic" : "photo";
    else if (/\.(ai|eps|psd|svg)$/i.test(name)) type = "graphic";
    else return; // docs, sheets, zips etc.
    if (event === "gz-assets" || sub === "Graphics & Visuals") type = type === "video" ? "video" : "graphic";
    seen[id] = true;
    out.push({
      id: id,
      name: name,
      event: event,
      sub: sub,
      session: "",
      type: type,
      format: ((name.match(/\.([a-z0-9]+)$/i) || [, ""])[1] || "").toUpperCase(),
      date: Utilities.formatDate(f.getDateCreated(), "Asia/Singapore", "yyyy-MM-dd"),
      open: "https://drive.google.com/file/d/" + id + "/view",
      keep: keepExisting ? "existing" : undefined,
    });
  }
}

function zipName_(n) { return "previews-" + ("00" + n).slice(-3) + ".zip"; }
function readJson_(folder, name) {
  const it = folder.getFilesByName(name);
  if (!it.hasNext()) return null;
  try { return JSON.parse(it.next().getBlob().getDataAsString()); } catch (e) { return null; }
}
function writeJson_(folder, name, obj) {
  const text = JSON.stringify(obj);
  const it = folder.getFilesByName(name);
  if (it.hasNext()) it.next().setContent(text);
  else folder.createFile(name, text, "application/json");
}

function resolveFolder_(id, problems) {
  try { return DriveApp.getFolderById(id); } catch (e) {}
  try {
    const f = DriveApp.getFileById(id);
    if (f.getMimeType() === "application/vnd.google-apps.shortcut") return DriveApp.getFolderById(f.getTargetId());
    problems.push("'" + f.getName() + "' (" + id + ") is a " + f.getMimeType() + ", not a folder. Skipped; open it and tell Claude where the photos are.");
  } catch (e) {
    problems.push(id + ": can't open (" + e.message + ")");
  }
  return null;
}
function getOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}
function eachFile_(folder, fn) {
  const files = folder.getFiles();
  while (files.hasNext()) fn(files.next());
}
function walk_(folder, fn) {
  eachFile_(folder, fn);
  const subs = folder.getFolders();
  while (subs.hasNext()) walk_(subs.next(), fn);
}
