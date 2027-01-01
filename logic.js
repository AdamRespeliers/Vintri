// Date du dernier message, en millisecondes (0 si inconnue).
const stamp = (c) => Date.parse(c?.last_message?.created_at ?? c?.created_at) || 0;
const login = (c) => c?.opposite_users?.[0]?.data?.login_name ?? "";

const oneLine = (text) => String(text ?? "").replace(/<[^>]*>/g, "").replace(/\s+/g, " ").trim();

// c : conversation de la liste ; d : son détail (messages, offres, étapes de la vente).
// kind : toShip, shipped, agreed, offer, talk, check (commande au statut incertain) ou ignored.
function classify(c, d) {
  const messages = (d.messages ?? [])
    .map(({ data = {} }) => ({ type: data.entity_type, event: data.event_type ?? "", at: Date.parse(data.created_at_ts) || 0, ...data.entity, title: oneLine(data.entity?.title) }))
    .sort((a, b) => a.at - b.at);
  const steps = messages.filter((m) => m.type === "status_message" || m.type === "action_message");
  const offer = messages.filter((m) => m.type === "offer_message" || m.type === "offer_request_message").at(-1);
  const items = [c.data?.inventory_items, d.data?.items, d.data?.inventory_items].find((list) => list?.length) ?? [];
  const sale = steps.find((m) => /^Vendu/.test(m.title));
  const result = {
    login: login(c),
    items: items.map((i) => oneLine(i.title)).join(" + ") || "article à compléter",
    itemIds: items.map((i) => String(i.inventory_item_id ?? i.id)),
    price: Number(offer?.price?.amount ?? d.data?.inquiry_value?.amount) || null,
    at: sale?.at || stamp(c),
    partial: !!d.pagination?.has_next,
  };
  const step = (pattern) => steps.some((m) => pattern.test(`${m.event} ${m.title}`));

  if (c.conversation_type === "order") {
    if (step(/cancel|refund|annul|rembours/i)) result.kind = "check";
    else if (c.statuses?.some((s) => s.type === "status_sold")) result.kind = "toShip";
    else if (!sale && !step(/à l.acheteur/i)) result.kind = "check"; // achat, ou vente trop ancienne pour être reconnue
    else result.kind = step(/shipped|deliver|complet|envoyé|livré|finalis|termin/i) ? "shipped" : "toShip";
  } else if (c.conversation_type !== "inquiry" || d.data?.current_user_side === "buyer") result.kind = "ignored";
  else if (offer?.type === "offer_message") result.kind = "offer"; // prix proposé par toi
  else if (offer?.status === 20) result.kind = "agreed";
  else if (offer?.status === 10) result.kind = "offer"; // offre reçue, sans réponse
  else result.kind = "talk"; // offre refusée, expirée ou aucune offre
  return result;
}

const TAGS = { shipped: "Vendu & expédié", ready: "Prêt à envoyer", sold: "Vendu", offers: "Offres", talk: "Discussions" };
const KIND_TAG = { shipped: "shipped", ready: "ready", toShip: "sold", agreed: "offers", offer: "offers", talk: "talk" };
// « Prêt à envoyer » ne se choisit qu'à la main, et s'efface dès que Vinted signale l'expédition.
const manualTag = (tag, kind) => (tag === "ready" && kind === "shipped" ? undefined : tag);
// Un tag choisi à la main l'emporte sur le classement automatique, y compris dans le rapport.
const withTag = (entry, chosen, tag = manualTag(chosen, entry.kind)) =>
  !tag || KIND_TAG[entry.kind] === tag ? entry : { ...entry, kind: { shipped: "shipped", ready: "ready", sold: "toShip", offers: "offer", talk: "talk" }[tag], partial: false };

// Un tag masqué ne cache jamais une conversation non lue, pour ne pas rater un message.
const isShown = (tag, hiddenTags, c) => !hiddenTags.includes(tag) || !c || !!c.is_unread_by_current_user;

// Le tag choisi d'abord, puis les autres, chacun du plus récent au plus ancien.
// Les conversations sans données restent à la fin, dans leur ordre d'origine.
function sortIds(ids, data, sort, tags) {
  const order = [sort, "sold", "ready", "shipped", "offers", "talk"];
  const rank = (id) => (sort === "recent" ? 0 : (order.indexOf(tags.get(id)) + 7) % 7);
  return [...ids].sort((a, b) => !data.has(a) - !data.has(b) || rank(a) - rank(b) || stamp(data.get(b)) - stamp(data.get(a)));
}

// Prix (hors frais acheteur) dans la page d'une annonce ; null si absent.
function listingPrice(html) {
  for (const [, json] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const product = JSON.parse(json);
      if (product["@type"] === "Product") return Number(product.offers?.price) || null;
    } catch {} // bloc illisible : on essaie le suivant
  }
  return null;
}

// « 1 025,50 € » -> 1025.5 ; null si ce n'est pas un montant.
const parseEuros = (text) => (/^\s*\d[\d\s.]*(,\d+)?\s*€\s*$/.test(text) ? Number(text.replace(/[\s.€]/g, "").replace(",", ".")) : null);
const euros = (n) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} €`;

function report(entries, date, complete) {
  const total = (list) => {
    const missing = list.filter((e) => e.price === null).length;
    return euros(list.reduce((sum, e) => sum + (e.price ?? 0), 0)) + (missing ? ` + ${missing} prix inconnu${missing > 1 ? "s" : ""}` : "");
  };
  const categories = [["Expédié", "shipped"], ["Prêt à envoyer", "ready"], ["Payé, à envoyer", "toShip"], ["Pas encore payé", "agreed"], ["En attente", "offer"]]
    .map(([title, kind]) => [title, entries.filter((e) => e.kind === kind).sort((a, b) => a.at - b.at)]);
  // Statut incertain ou historique incomplet : à signaler, sinon une commande pourrait passer inaperçue.
  const check = entries.filter((e) => e.kind === "check" || (e.partial && ["shipped", "toShip", "agreed", "offer"].includes(e.kind)));
  return [
    `# Commandes Vinted (${date})\n`,
    ...(complete ? [] : ["> Attention : messagerie trop longue, les conversations les plus anciennes manquent.\n"]),
    ...categories.map(([title, list]) =>
      `## ${title} : ${total(list)}\n${list.map((e) => `- **${e.login || "?"}** : ${e.items}, ${e.price === null ? "prix inconnu" : euros(e.price)}`).join("\n") || "Aucune"}\n`),
    `## Total global : ${total(categories.flatMap(([, list]) => list))}\n`,
    ...(check.length ? [`À vérifier sur Vinted : ${check.map((e) => e.login || "?").join(", ")}\n`] : []),
  ].join("\n");
}

const findCsrf = (text) => text.match(/CSRF_TOKEN\\*":\\*"([\w-]+)/)?.[1];

if (typeof module !== "undefined") module.exports = { isShown, manualTag, withTag, sortIds, findCsrf, classify, report, parseEuros, listingPrice };
