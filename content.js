// La requête doit partir de la page, comme celles de Vinted, sinon CORS la refuse : content.fetch dans Firefox, fetch dans Opera GX.
const pageFetch = (...args) => (typeof content !== "undefined" && content.fetch ? content : window).fetch(...args);

const API = `https://${location.hostname.replace("www", "api")}/messaging/main`;
const ROW = /^inbox-list-item-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-container$/i;
const MAX_PAGES = 20; // shortcut: au-delà d'environ 400 conversations, les plus anciennes ne sont ni triées ni étiquetées ; augmenter si besoin

let data = new Map(); // id -> conversation renvoyée par Vinted
let tags = {}; // id -> tag choisi à la main ; sinon le tag vient du classement automatique
let hiddenTags = [];
let details = new Map(); // id -> { key, entry } : classement de la conversation, gardé tant qu'elle ne change pas
let prices = {}; // id -> prix de l'annonce (ou affiché dans la conversation), pour les commandes payées sans offre
const deleted = {}; // id -> date du dernier message, jusqu'au rechargement : Vinted garde la ligne dans sa liste
const selected = new Set();
let rows = new Map(); // id -> élément de la liste
let sort = "recent";
let selecting = false;
let deleting = false;
let signature = "";

// --- API Vinted (non documentée) ---
async function api(path, method = "GET") {
  const csrf = [...document.scripts].map((s) => findCsrf(s.textContent)).find(Boolean);
  if (!csrf) throw new Error("jeton Vinted introuvable, recharge la page");
  const headers = { "X-CSRF-Token": csrf, Locale: document.documentElement.lang || "fr", platform: "web", "x-next-app": "marketplace-web" };
  const anonId = document.cookie.match(/(?:^|; )anon_id=([^;]+)/)?.[1];
  if (anonId) headers["X-Anon-Id"] = anonId;
  const response = await pageFetch(API + path, { method, headers, credentials: "include" });
  if (!response.ok) throw new Error(response.status === 401 ? "session expirée, recharge la page" : `Vinted a répondu ${response.status}`);
  const body = JSON.parse((await response.text()) || "{}");
  if (body.code) throw new Error(`Vinted a refusé (code ${body.code})`);
  return body;
}

// Lit la messagerie page par page, jusqu'à ce que done() soit satisfait ou qu'il n'y ait plus rien.
async function loadInbox(done) {
  const found = new Map();
  let query = "?per_page=20";
  for (let page = 0; page < MAX_PAGES && query; page++) {
    const { conversations, pagination } = await api(`/inbox${query}`);
    for (const c of conversations) found.set(c.id, c);
    query = !done(found) && pagination?.has_next && pagination.next_cursor && `?next_cursor=${encodeURIComponent(pagination.next_cursor)}`;
  }
  return { found, complete: !query };
}

// Changer le numéro de version quand classify() change, pour ignorer les classements enregistrés.
const detailKey = (c) => JSON.stringify(["v1", stamp(c), c.conversation_type, c.statuses, c.nudges]);
let classifying = Promise.resolve();
// Offres et étapes de vente ne sont que dans le détail : une requête par conversation nouvelle ou modifiée, l'une après l'autre.
function classifyAll(conversations) {
  const run = async () => {
    const todo = conversations.filter((c) => details.get(c.id)?.key !== detailKey(c));
    if (!todo.length) return;
    try {
      for (const [i, c] of todo.entries()) {
        say(`Lecture des conversations ${i + 1}/${todo.length}…`);
        const detail = c.conversation_type === "notice" ? {} : await api(`/conversations/${c.id}`);
        details.set(c.id, { key: detailKey(c), entry: classify(c, detail) });
        await new Promise((r) => setTimeout(r, 150));
      }
      say("");
    } finally {
      await storage.local.set({ details: Object.fromEntries(details) }); // évite de tout relire à chaque visite
    }
  };
  return (classifying = classifying.catch(() => {}).then(run));
}

let loading = false;
let reload = false;
async function refresh() {
  if (loading) return void (reload = true);
  loading = true;
  try {
    do {
      reload = false;
      data = (await loadInbox((found) => [...rows.keys()].every((id) => found.has(id) || id in deleted))).found;
      if (rows.size && ![...rows.keys()].some((id) => data.has(id))) throw new Error("conversations non reconnues");
      render();
      await classifyAll([...rows.keys()].filter((id) => data.has(id)).map((id) => data.get(id)));
    } while (reload);
  } catch (e) {
    say(`Tri et tags incomplets : ${e.message}`);
  } finally {
    loading = false;
  }
  render();
  rememberPrice();
}

// --- Page ---
function findList() {
  const list = document.querySelector('[data-testid="conversation-list"]');
  const found = new Map();
  for (const row of list?.children ?? []) {
    const id = row.dataset.testid?.match(ROW)?.[1];
    if (id) found.set(id, row);
  }
  return [list, found];
}

const el = (tag, props, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const tagOptions = () => Object.entries(TAGS).map(([value, label]) => new Option(label, value));
const ui = {
  sort: el("select", { ariaLabel: "Trier les conversations", onchange: () => { sort = ui.sort.value; render(); } },
    new Option("Plus récents", "recent"), ...["sold", "ready", "offers", "talk"].map((t) => new Option(TAGS[t], t))),
  report: el("button", { type: "button", textContent: "Rapport", title: "Télécharger un rapport des commandes", onclick: downloadReport }),
  select: el("button", { type: "button", onclick: () => setSelecting(!selecting) }),
  dark: el("button", { type: "button", textContent: "◐", title: "Mode sombre / clair", ariaLabel: "Mode sombre", onclick: () => storage.local.set({ dark: !isDark() }) }),
  all: el("input", { type: "checkbox", className: "vm-check", onchange: () => {
    for (const id of visibleIds()) ui.all.checked ? selected.add(id) : selected.delete(id);
    render();
  } }),
  count: el("span"),
  tag: el("select", { className: "vm-push", ariaLabel: "Changer le tag des conversations sélectionnées", onchange: () => {
    const tag = ui.tag.value;
    ui.tag.selectedIndex = 0;
    setTag([...selected], tag);
    setSelecting(false);
  } }, Object.assign(new Option("Changer le tag", "-"), { hidden: true }), ...tagOptions(), new Option("Automatique", "")),
  remove: el("button", { type: "button", className: "vm-danger", textContent: "Supprimer", onclick: removeSelected }),
  status: el("div"),
};
ui.status.setAttribute("role", "status");
ui.report.className = "vm-push";
// Un bouton par tag : enfoncé = affiché.
ui.filters = Object.keys(TAGS).map((tag) => {
  const button = el("button", { type: "button", className: "vm-tag", onclick: () => {
    hiddenTags = hiddenTags.includes(tag) ? hiddenTags.filter((t) => t !== tag) : [...hiddenTags, tag];
    storage.local.set({ hiddenTags });
    render();
  } });
  button.dataset.tag = tag;
  return button;
});
ui.actions = el("div", { className: "vm-line vm-actions" }, el("label", {}, ui.all, ui.count), ui.tag, ui.remove);
const bar = el("div", { id: "vm-bar" }, el("div", { className: "vm-line" }, ui.sort, ui.report, ui.select, ui.dark),
  el("div", { className: "vm-line", role: "group", ariaLabel: "Tags affichés" }, ...ui.filters), ui.actions, ui.status);

function setSelecting(on) {
  selecting = on;
  if (!on) selected.clear();
  say("");
  render();
}

// Séparateur à glisser entre la liste et la conversation ; double-clic pour revenir à la largeur de départ.
const DEFAULT_WIDTH = 45;
let width = DEFAULT_WIDTH;
const handle = el("div", { id: "vm-handle", tabIndex: 0, role: "separator", ariaOrientation: "vertical", ariaLabel: "Largeur de la liste", ariaValueMin: 20, ariaValueMax: 80, title: "Glisser pour régler la largeur" });
function setWidth(percent, save) {
  width = Math.min(80, Math.max(20, percent));
  document.documentElement.style.setProperty("--vm-width", `${width}%`);
  handle.ariaValueNow = Math.round(width);
  if (save) storage.local.set({ width });
}
handle.addEventListener("pointerdown", (e) => { e.preventDefault(); handle.setPointerCapture(e.pointerId); });
handle.addEventListener("pointermove", (e) => {
  if (!handle.hasPointerCapture(e.pointerId)) return;
  const box = handle.parentElement.getBoundingClientRect();
  setWidth(((e.clientX - box.left) / box.width) * 100);
});
handle.addEventListener("lostpointercapture", () => setWidth(width, true));
handle.addEventListener("dblclick", () => setWidth(DEFAULT_WIDTH, true));
handle.addEventListener("keydown", (e) => {
  const step = { ArrowLeft: -2, ArrowRight: 2 }[e.key];
  if (step) { e.preventDefault(); setWidth(width + step, true); }
});

const isDark = () => document.documentElement.dataset.theme === "dark";

function say(text) {
  ui.status.textContent = text;
}

const autoTag = (id) => KIND_TAG[details.get(id)?.entry.kind];
const chosenTag = (id) => manualTag(tags[id], details.get(id)?.entry.kind);
const tagOf = (id) => chosenTag(id) ?? autoTag(id);
const isDeleted = (id) => stamp(data.get(id)) <= deleted[id];
// La conversation ouverte reste dans la liste, même si la lire vient de la rendre masquable.
const isVisible = (id) => !isDeleted(id) && (isShown(tagOf(id), hiddenTags, data.get(id)) || location.pathname.includes(id));
const visibleIds = () => [...rows.keys()].filter(isVisible);
const setText = (node, text) => { if (node.textContent !== text) node.textContent = text; };

const observer = new MutationObserver(() => {
  clearTimeout(observer.timer);
  observer.timer = setTimeout(update, 300);
});

function render() {
  observer.disconnect(); // nos propres changements ne doivent pas relancer update()
  const [list, found] = location.pathname.startsWith("/inbox") ? findList() : [null, new Map()];
  rows = found;
  const layout = list?.closest('[class*="inbox-page__layout"]');
  if (!layout) handle.remove();
  else if (handle.parentElement !== layout) layout.append(handle);
  if (!list) bar.remove();
  else {
    for (const old of document.querySelectorAll("[data-vm-list]")) if (old !== list) delete old.dataset.vmList;
    list.dataset.vmList = "";
    list.toggleAttribute("data-vm-selecting", selecting);
    if (bar.parentElement !== list) list.prepend(bar);

    const visible = new Set(visibleIds());
    for (const id of selected) if (!visible.has(id)) selected.delete(id);

    // On change l'ordre en CSS sans déplacer les éléments, que React continue de gérer.
    const children = [...list.children].filter((c) => c !== bar);
    children.forEach((c, i) => (c.style.order = i));
    const slots = [...rows.values()].map((r) => children.indexOf(r)).sort((a, b) => a - b);
    sortIds(rows.keys(), data, sort, new Map([...rows.keys()].map((id) => [id, tagOf(id)]))).forEach((id, i) => (rows.get(id).style.order = slots[i]));
    // Un séparateur suit la ligne qui le précède.
    for (const c of children) if (/Divider/.test(c.className) && c.previousElementSibling !== bar) c.style.order = c.previousElementSibling?.style.order;

    for (const [id, row] of rows) {
      row.dataset.vmRow = "";
      row.dataset.vmState = isVisible(id) ? "visible" : "hidden";
      let check = row.querySelector(":scope > .vm-check");
      if (!check) {
        check = el("input", { type: "checkbox", className: "vm-check" });
        check.addEventListener("click", (e) => e.stopPropagation()); // ne pas ouvrir la conversation
        row.append(check);
        // En mode sélection, toute la ligne coche la case au lieu d'ouvrir la conversation (capture : avant Vinted).
        row.addEventListener("click", (e) => {
          if (!selecting || e.target.closest(".vm-check, .vm-tag")) return;
          e.preventDefault();
          e.stopPropagation();
          check.click();
        }, true);
      }
      let tag = row.querySelector(":scope > .vm-tag");
      if (!tag) {
        tag = el("select", { className: "vm-tag" }, new Option("", ""), ...tagOptions());
        tag.addEventListener("click", (e) => e.stopPropagation());
        row.append(tag);
      }
      tag.onchange = () => setTag([id], tag.value);
      setText(tag.options[0], `${TAGS[autoTag(id)] ?? "Sans tag"} (auto)`);
      if (tag.value !== (chosenTag(id) ?? "")) tag.value = chosenTag(id) ?? "";
      tag.dataset.tag = tagOf(id) ?? "";
      tag.setAttribute("aria-label", `Tag de la conversation avec ${login(data.get(id)) || "ce membre"}`);
      check.onchange = () => { check.checked ? selected.add(id) : selected.delete(id); render(); };
      check.checked = selected.has(id);
      check.disabled = deleting;
      check.setAttribute("aria-label", `Sélectionner la conversation avec ${login(data.get(id)) || "ce membre"}`);
    }
    for (const button of ui.filters) {
      const { tag } = button.dataset;
      const shown = !hiddenTags.includes(tag);
      button.textContent = `${TAGS[tag]} ${[...rows.keys()].filter((id) => !isDeleted(id) && tagOf(id) === tag).length}`;
      button.setAttribute("aria-pressed", shown);
      button.title = shown ? "Cliquer pour masquer ce tag" : "Tag masqué, sauf conversations non lues. Cliquer pour l'afficher";
    }
    ui.select.textContent = selecting ? "Annuler" : "Sélectionner";
    ui.select.disabled = deleting;
    ui.dark.setAttribute("aria-pressed", isDark());
    ui.actions.hidden = !selecting;
    ui.count.textContent = selected.size ? `${selected.size} sélectionnée${selected.size > 1 ? "s" : ""}` : "Tout";
    ui.all.checked = visible.size > 0 && selected.size === visible.size;
    for (const b of [ui.tag, ui.remove]) b.disabled = deleting || !selected.size;
    ui.all.disabled = deleting;
  }
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

// Les prix des commandes sans offre ne sont lisibles que dans la conversation ouverte.
function openPrice() {
  const id = location.pathname.match(/^\/inbox\/([0-9a-f-]{36})/i)?.[1];
  const c = data.get(id);
  const pane = document.querySelector('[class*="inbox-page__content"]');
  // Le pseudo doit être affiché : juste après un clic, l'ancienne conversation peut encore être à l'écran.
  if (c?.conversation_type !== "order" || !login(c) || !pane?.textContent.includes(login(c))) return null;
  const price = parseEuros(pane.querySelector('[data-testid="hero-message-price"]')?.textContent ?? "");
  return price ? { id, price } : null;
}
async function rememberPrice() {
  const seen = openPrice();
  if (!seen || prices[seen.id] === seen.price) return;
  await new Promise((r) => setTimeout(r, 600));
  const again = openPrice();
  if (again?.id !== seen.id || again.price !== seen.price) return;
  await savePrices({ [seen.id]: seen.price });
}
async function savePrices(added) {
  prices = { ...(await storage.local.get({ prices: {} })).prices, ...added };
  await storage.local.set({ prices });
}

// Commandes sans offre : prix des annonces, lu sur leur page. S'arrête si Vinted refuse ; le rapport signale alors les prix manquants.
async function fetchListingPrices(entries) {
  const todo = [...entries].filter(([id, e]) => ["shipped", "ready", "toShip"].includes(e.kind) && e.price === null && !prices[id] && e.itemIds.length && e.itemIds.every((i) => /^\d+$/.test(i)));
  const added = {};
  try {
    for (const [i, [id, entry]] of todo.entries()) {
      say(`Lecture des annonces ${i + 1}/${todo.length}…`);
      let total = 0;
      for (const item of entry.itemIds) {
        const response = await pageFetch(`${location.origin}/items/${item}`, { credentials: "include" });
        if ([401, 403, 429].includes(response.status)) return;
        const price = response.ok ? listingPrice(await response.text()) : null;
        total = price && total !== null ? total + price : null;
        await new Promise((r) => setTimeout(r, 300));
      }
      if (total) added[id] = total;
    }
  } catch {
    // réseau coupé : le rapport se fait quand même, prix manquants signalés
  } finally {
    await savePrices(added);
  }
}

// Appelé quand la page change : on ne réinterroge Vinted que si la liste elle-même a changé.
function update() {
  render();
  rememberPrice();
  const now = [...rows].map(([id, row]) => id + row.firstElementChild?.textContent).join("\n");
  if (now === signature) return;
  signature = now;
  if (rows.size) refresh();
}

// --- Actions ---
async function setTag(ids, tag) {
  const saved = (await storage.local.get({ tags: {} })).tags;
  for (const id of ids) tag ? (saved[id] = tag) : delete saved[id];
  await storage.local.set({ tags: saved });
  tags = saved;
  render();
}

async function downloadReport() {
  ui.report.disabled = true;
  try {
    say("Lecture de la messagerie…");
    const { found, complete } = await loadInbox(() => false);
    const conversations = [...found.values()].filter((c) => !(stamp(c) <= deleted[c.id]));
    await classifyAll(conversations);
    const tagged = new Map(conversations.map((c) => [c.id, withTag(details.get(c.id).entry, tags[c.id])]));
    await fetchListingPrices(tagged);
    const entries = [...tagged].map(([id, entry]) => ({ ...entry, price: entry.price ?? prices[id] ?? null }));
    const now = new Date();
    const url = URL.createObjectURL(new Blob([report(entries, now.toLocaleDateString("fr-FR"), complete)], { type: "text/markdown" }));
    el("a", { href: url, download: `commandes_vinted_${now.toLocaleDateString("sv")}.md` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    const unknown = entries.filter((e) => e.price === null && ["shipped", "ready", "toShip"].includes(e.kind)).map((e) => e.login);
    say("Rapport téléchargé." + (unknown.length ? ` Annonce introuvable pour : ${unknown.join(", ")}. Ouvre ces conversations une fois, puis refais le rapport.` : ""));
  } catch (e) {
    say(`Rapport impossible : ${e.message}`); // jamais de rapport partiel : une commande pourrait manquer
  } finally {
    ui.report.disabled = false;
  }
  render();
}

async function removeSelected() {
  const locked = [...selected].filter((id) => data.get(id)?.is_deletable === false);
  const ids = [...selected].filter((id) => !locked.includes(id));
  const note = locked.length ? `\n${locked.length} non supprimable(s) selon Vinted, ignorée(s).` : "";
  if (!ids.length) return say("Vinted ne permet pas de supprimer ces conversations.");
  if (!confirm(`Supprimer définitivement ${ids.length} conversation(s) de ta messagerie ?${note}`)) return;
  deleting = true;
  let done = 0;
  try {
    for (const id of ids) {
      say(`Suppression ${done + 1}/${ids.length}…`);
      render();
      await api(`/conversations/${id}`, "DELETE");
      deleted[id] = stamp(data.get(id)) || Infinity;
      selected.delete(id);
      done++;
      if (done < ids.length) await new Promise((r) => setTimeout(r, 800));
    }
    setSelecting(false);
    say(`${done} conversation(s) supprimée(s).`);
  } catch (e) {
    say(`Arrêt après ${done}/${ids.length} suppression(s) : ${e.message}. Les autres restent sélectionnées.`);
  } finally {
    deleting = false;
    render();
  }
}

storage.onChanged.addListener((changes) => {
  if (changes.tags) tags = changes.tags.newValue ?? {};
  if (changes.hiddenTags) hiddenTags = changes.hiddenTags.newValue ?? [];
  if (changes.tags || changes.hiddenTags || changes.dark) render();
});
storage.local.get({ tags: {}, hiddenTags: [], details: {}, prices: {}, width }).then((s) => {
  ({ tags, hiddenTags, prices } = s);
  details = new Map(Object.entries(s.details));
  setWidth(s.width);
  update();
});
