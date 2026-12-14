// Media Library: filter photos and videos by event -> sub-event -> type.
// Data: data/events.json (event list + order), data/unicon.json, data/drive.json.

const PAGE = 60;
const TYPES = [["all", "All"], ["photo", "Photos"], ["video", "Videos"], ["graphic", "Graphics"]];
const SOURCES = ["data/unicon.json", "data/drive.json"];

const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids) if (k != null) n.append(k);
  return n;
};
const fmt = n => n.toLocaleString("en-SG");

let EVENTS = [];          // [{id, name, subs:[], drive:[]}]
let EVENT_BY_ID = {};
let ITEMS = [];
let state = { e: "all", s: "all", t: "all", ses: "all", q: "" };
let filtered = [];
let shown = 0;
let viewIndex = -1;

// ---------- load ----------
async function load() {
  // "no-cache" = always check for a newer version, so updates show up right after a push.
  const cfg = await fetch("data/events.json", { cache: "no-cache" }).then(r => r.json());
  const lists = await Promise.all(SOURCES.map(u =>
    fetch(u, { cache: "no-cache" }).then(r => r.ok ? r.json() : []).catch(() => [])));
  ITEMS = dedupe(lists.flat().filter(i => i && i.event));

  EVENTS = cfg.events.map(e => ({ ...e, subs: [...(e.subs || [])], drive: e.drive || [] }));
  EVENT_BY_ID = Object.fromEntries(EVENTS.map(e => [e.id, e]));
  // Any event or sub-event found in the data but missing from events.json is added at the end.
  for (const it of ITEMS) {
    let ev = EVENT_BY_ID[it.event];
    if (!ev) { ev = { id: it.event, name: it.event, subs: [], drive: [] }; EVENTS.push(ev); EVENT_BY_ID[it.event] = ev; }
    if (it.sub && !ev.subs.includes(it.sub)) ev.subs.push(it.sub);
    it._hay = (it.name + " " + (it.session || "") + " " + (it.sub || "")).toLowerCase();
  }
  // Events with nothing in them yet (e.g. an empty Drive folder) stay hidden until media arrives.
  const withMedia = new Set(ITEMS.map(i => i.event));
  EVENTS = EVENTS.filter(e => withMedia.has(e.id));
  // Same for sub-events listed in events.json that have nothing in them.
  for (const ev of EVENTS) {
    const used = new Set(ITEMS.filter(i => i.event === ev.id).map(i => i.sub));
    ev.subs = ev.subs.filter(s => used.has(s));
  }
  EVENT_BY_ID = Object.fromEntries(EVENTS.map(e => [e.id, e]));
  $("summary").textContent = `${fmt(ITEMS.length)} photos, videos and graphics · ${EVENTS.length} events`;

  readHash();
  render();
}

// The same Drive file can be in the UNICON library and in a Drive import.
// Keep one copy: the Drive import's event wins, unless it's marked keep:"existing".
// Whichever copy is kept borrows the other's preview if it has none of its own.
function driveId(it) {
  const m = (it.open || "").match(/\/file\/d\/([\w-]+)/);
  return m ? m[1] : null;
}
function dedupe(list) {
  const byId = new Map();
  const out = [];
  for (const it of list) {
    const id = driveId(it);
    const prev = id && byId.get(id);
    if (!prev) { if (id) byId.set(id, it); out.push(it); continue; }
    const [winner, loser] = it.keep === "existing" ? [prev, it] : [it, prev];
    if ((!winner.thumb || /drive\.google\.com\/thumbnail/.test(winner.thumb)) && loser.thumb) {
      winner.thumb = loser.thumb; winner.hi = loser.hi;
    }
    if (!winner.session && loser.session) winner.session = loser.session;
    if (winner !== prev) { out[out.indexOf(prev)] = winner; byId.set(id, winner); }
  }
  return out;
}

// ---------- url state ----------
function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  state = {
    e: p.get("e") || "all",
    s: p.get("s") || "all",
    t: p.get("t") || "all",
    ses: p.get("ses") || "all",
    q: p.get("q") || "",
  };
  if (state.e !== "all" && !EVENT_BY_ID[state.e]) state.e = "all";
  $("q").value = state.q;
}
function writeHash() {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(state)) if (v && v !== "all") p.set(k, v);
  const h = p.toString();
  history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
}
function set(patch) {
  Object.assign(state, patch);
  writeHash();
  render();
}

// ---------- filtering ----------
const matchQ = it => !state.q || it._hay.includes(state.q.toLowerCase());
const matchT = it => state.t === "all" || it.type === state.t;
const matchE = it => state.e === "all" || it.event === state.e;
const matchS = it => state.s === "all" || it.sub === state.s;
const matchSes = it => state.ses === "all" || it.session === state.ses;

function countBy(list, key) {
  const m = {};
  for (const it of list) m[it[key]] = (m[it[key]] || 0) + 1;
  return m;
}

// ---------- render ----------
function render() {
  const base = ITEMS.filter(matchQ);

  // Event chips (counts respect type + search)
  const evCounts = countBy(base.filter(matchT), "event");
  const evRow = $("events");
  // With many events, a small group label (UNICON, Ground Zero, NES Events…) starts each group.
  const evChips = [chip("All events", base.filter(matchT).length, state.e === "all", () => set({ e: "all", s: "all", ses: "all" }), "ev")];
  let lastGroup = null;
  for (const ev of EVENTS) {
    if (ev.group && ev.group !== lastGroup && ev.group !== ev.name) evChips.push(el("span", { className: "group", textContent: ev.group }));
    lastGroup = ev.group;
    evChips.push(chip(ev.name, evCounts[ev.id] || 0, state.e === ev.id, () => set({ e: ev.id, s: "all", ses: "all" }), "ev"));
  }
  evRow.replaceChildren(...evChips);

  // Sub-event chips
  const ev = EVENT_BY_ID[state.e];
  $("subWrap").hidden = !ev;
  if (ev) {
    const inEv = base.filter(matchE).filter(matchT);
    const subCounts = countBy(inEv, "sub");
    if (state.s !== "all" && !ev.subs.includes(state.s)) state.s = "all";
    $("subs").replaceChildren(
      chip("All", inEv.length, state.s === "all", () => set({ s: "all", ses: "all" })),
      ...ev.subs.map(s => chip(s, subCounts[s] || 0, state.s === s, () => set({ s, ses: "all" })))
    );
  }

  // Session dropdown (third level, only when a sub-event has several sessions)
  const inSub = base.filter(matchE).filter(matchS).filter(matchT);
  const sessions = ev && state.s !== "all" ? Object.entries(countBy(inSub, "session")).filter(([k]) => k) : [];
  $("sessionWrap").hidden = sessions.length < 2;
  if (sessions.length >= 2) {
    sessions.sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));
    if (state.ses !== "all" && !sessions.some(([k]) => k === state.ses)) state.ses = "all";
    $("session").replaceChildren(
      el("option", { value: "all", textContent: `All sessions (${fmt(inSub.length)})` }),
      ...sessions.map(([k, n]) => el("option", { value: k, textContent: `${k} (${fmt(n)})` }))
    );
    $("session").value = state.ses;
  } else state.ses = "all";

  // Type toggle (counts respect event + sub + session + search)
  const scope = base.filter(matchE).filter(matchS).filter(matchSes);
  const tCounts = countBy(scope, "type");
  $("types").replaceChildren(...TYPES.map(([id, label]) => {
    const n = id === "all" ? scope.length : (tCounts[id] || 0);
    const b = el("button", { type: "button" }, label + " ", el("span", { className: "n", textContent: fmt(n) }));
    b.setAttribute("aria-pressed", String(state.t === id));
    b.disabled = n === 0 && state.t !== id && id !== "all";
    b.onclick = () => set({ t: id });
    return b;
  }));

  filtered = scope.filter(matchT);
  $("count").textContent = `${fmt(filtered.length)} shown`;

  // On narrow screens the chip rows scroll sideways; keep the selected chips in view.
  document.querySelectorAll('.chips .chip[aria-pressed="true"]').forEach(c =>
    c.scrollIntoView({ block: "nearest", inline: "center" }));

  renderEmpty(ev);
  $("grid").replaceChildren();
  shown = 0;
  showMore();
}

function chip(label, n, on, onclick, cls = "") {
  const b = el("button", { type: "button", className: "chip " + cls + (n === 0 && !on ? " dim" : "") },
    label, el("span", { className: "n", textContent: fmt(n) }));
  b.setAttribute("aria-pressed", String(on));
  b.onclick = onclick;
  return b;
}

function renderEmpty(ev) {
  const box = $("empty");
  box.replaceChildren();
  box.hidden = filtered.length > 0;
  if (filtered.length) return;
  const evHasMedia = ev && ITEMS.some(i => i.event === ev.id);
  if (ev && !evHasMedia && ev.drive.length) {
    box.append(
      el("h2", { textContent: `${ev.name} hasn't been imported yet` }),
      el("p", { textContent: "These photos are still only in Google Drive. Run the Drive import script (see README) to list them here. Until then, open the folders directly:" }),
      el("ul", {}, ...ev.drive.map(d => el("li", {}, el("a", { href: d.url, target: "_blank", rel: "noopener", textContent: d.label + " ↗" }))))
    );
  } else {
    box.append(
      el("h2", { textContent: "Nothing matches these filters" }),
      el("p", { textContent: "Try another sub-event or type, or clear the search." })
    );
  }
}

function showMore() {
  const grid = $("grid");
  const next = filtered.slice(shown, shown + PAGE);
  const frag = document.createDocumentFragment();
  next.forEach((it, k) => frag.append(card(it, shown + k)));
  grid.append(frag);
  shown += next.length;
  $("more").hidden = shown >= filtered.length;
  $("more").textContent = `Show more (${fmt(filtered.length - shown)} left)`;
}

function card(it, idx) {
  const thumb = el("div", { className: "thumb" });
  if (it.thumb) {
    const img = el("img", { src: it.thumb, alt: it.name, loading: "lazy", decoding: "async" });
    img.onerror = () => img.replaceWith(el("span", { className: "ph", textContent: it.format || "No preview" }));
    thumb.append(img);
  } else thumb.append(el("span", { className: "ph", textContent: it.format || "No preview" }));
  if (it.type === "video") thumb.append(el("span", { className: "play" }));
  if (it.format && /^(ARW|HEIC|AI|EPS|MOV)$/i.test(it.format)) thumb.append(el("span", { className: "badge", textContent: it.format }));

  const evName = EVENT_BY_ID[it.event]?.name || it.event;
  const sub = state.e === "all" ? `${evName} · ${it.sub}` : (it.session ? `${it.sub} · ${it.session}` : it.sub);
  const b = el("button", { type: "button", className: "card", title: it.name },
    thumb, el("div", { className: "cap" }, el("b", { textContent: it.name }), el("span", { textContent: sub })));
  b.onclick = () => openViewer(idx);
  return b;
}

// ---------- viewer ----------
function bigThumb(it) {
  // Imported Drive previews are already large ("hi"); otherwise ask Drive for a bigger version
  // and fall back to the saved thumbnail if that fails.
  if (it.hi) return it.thumb;
  if (it.thumb && it.thumb.includes("drive.google.com/thumbnail")) return it.thumb.replace(/sz=w\d+/, "sz=w1600");
  const m = (it.open || "").match(/\/file\/d\/([\w-]+)/);
  return m ? `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1600` : it.thumb;
}
function openViewer(i) {
  viewIndex = i;
  const it = filtered[i];
  if (!it) return;
  const img = $("vImg");
  const big = bigThumb(it);
  $("vNoPrev").hidden = !!(it.thumb || big);
  img.hidden = !(it.thumb || big);
  if (it.thumb || big) {
    img.alt = it.name;
    img.src = it.thumb || big;          // show the small one instantly
    img.classList.toggle("hi", !it.thumb || !!it.hi);
    if (big && big !== it.thumb) {
      const hi = new Image();
      hi.onload = () => { if (filtered[viewIndex] === it) { img.src = big; img.classList.add("hi"); } };
      hi.src = big;
    }
  }
  $("vName").textContent = it.name;
  const evName = EVENT_BY_ID[it.event]?.name || it.event;
  $("vWhere").textContent = [evName, it.sub, it.session, it.format].filter(Boolean).join(" · ") + `  ·  ${i + 1} of ${fmt(filtered.length)}`;
  $("vOpen").href = it.open;
  $("vOpen").hidden = !it.open;
  $("vOpen").textContent = it.type === "video" ? "Play in Drive ↗" : "Open original in Drive ↗";
  $("vPrev").disabled = i === 0;
  $("vNext").disabled = i === filtered.length - 1;
  if (!$("viewer").open) $("viewer").showModal();
}
function step(d) {
  const i = viewIndex + d;
  if (i < 0 || i >= filtered.length) return;
  while (i >= shown) showMore();
  openViewer(i);
}

// ---------- wiring ----------
$("more").onclick = showMore;
new IntersectionObserver(es => { if (es[0].isIntersecting && !$("more").hidden) showMore(); }, { rootMargin: "600px" })
  .observe($("more"));
let qTimer;
$("q").addEventListener("input", e => { clearTimeout(qTimer); qTimer = setTimeout(() => set({ q: e.target.value.trim() }), 150); });
$("session").onchange = e => set({ ses: e.target.value });
$("vClose").onclick = () => $("viewer").close();
$("vPrev").onclick = () => step(-1);
$("vNext").onclick = () => step(1);
$("viewer").addEventListener("click", e => { if (e.target.classList.contains("v-fig") || e.target === $("viewer")) $("viewer").close(); });
document.addEventListener("keydown", e => {
  if (!$("viewer").open) return;
  if (e.key === "ArrowLeft") step(-1);
  if (e.key === "ArrowRight") step(1);
});
window.addEventListener("hashchange", () => { readHash(); render(); });

load().catch(err => {
  $("summary").textContent = "Couldn't load the media list. If you opened index.html directly from disk, run a local server instead (see README).";
  console.error(err);
});
