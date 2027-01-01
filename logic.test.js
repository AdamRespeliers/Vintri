const test = require("node:test");
const assert = require("node:assert");
const { isShown, withTag, sortIds, findCsrf, classify, report, parseEuros, listingPrice } = require("./logic.js");

const conv = (day, type = "inquiry", extra = {}) => ({
  conversation_type: type,
  last_message: { created_at: `2026-12-${day}T10:00:00Z` },
  opposite_users: [{ data: { id: "7", login_name: `membre${day}` } }],
  data: { inventory_items: [{ title: `Objet ${day}` }] },
  ...extra,
});
const msg = (entity_type, entity, day = "10", event_type) => ({ data: { entity_type, event_type, created_at_ts: `2026-12-${day}T10:00:00+01:00`, entity } });
const price = (amount) => ({ amount, currency_code: "EUR" });
const sold = [{ type: "status_sold", status_text: "Vendu" }];
const soldMsg = msg("action_message", { title: "Vendu (à envoyer avant le 05 janv. 10:50)" }, "11", "success");
const shippedMsg = msg("action_message", { title: "Colis envoyé à l’acheteur. " }, "12", "shipped_tracked");
const seller = (extra = {}) => ({ current_user_side: "seller", inquiry_value: price("25.0"), ...extra });

test("classement d'après les réponses observées de Vinted", () => {
  const kind = (c, d) => classify(c, d).kind;
  assert.equal(kind(conv("10", "order", { statuses: sold }), { messages: [soldMsg] }), "toShip");
  assert.equal(kind(conv("10", "order", { statuses: [] }), { messages: [msg("status_message", { title: "Vendu" }, "11"), shippedMsg] }), "shipped");
  assert.equal(kind(conv("10", "order"), { messages: [shippedMsg] }), "shipped");
  assert.equal(kind(conv("10", "order"), { messages: [soldMsg] }), "toShip");
  assert.equal(kind(conv("10", "order"), { messages: [soldMsg, msg("status_message", { title: "Commande annulée" }, "12")] }), "check");
  assert.equal(kind(conv("10", "order"), { messages: [msg("status_message", { title: "Colis envoyé" })] }), "check");
  assert.equal(kind(conv("10", "notice"), { messages: [] }), "ignored");
  assert.equal(kind(conv("10"), { data: seller({ current_user_side: "buyer" }), messages: [] }), "ignored");
  const request = (status, day) => msg("offer_request_message", { status, price: price("40.0") }, day);
  assert.equal(kind(conv("10"), { data: seller(), messages: [request(10)] }), "offer");
  assert.equal(kind(conv("10"), { data: seller(), messages: [request(20)] }), "agreed");
  assert.equal(kind(conv("10"), { data: seller(), messages: [request(30)] }), "talk");
  assert.equal(kind(conv("10"), { data: seller(), messages: [msg("offer_message", { price: price("30") }, "12"), request(30, "11")] }), "offer");
  assert.equal(kind(conv("10"), { data: seller(), messages: [] }), "talk");
});

test("prix et objet", () => {
  const order = conv("10", "order", { statuses: sold });
  const e = classify(order, { messages: [msg("offer_request_message", { status: 20, price: price("90.0") }), soldMsg] });
  assert.deepEqual([e.price, e.items], [90, "Objet 10"]);
  assert.equal(classify(order, { messages: [soldMsg] }).price, null);
  assert.equal(classify(conv("10"), { data: seller(), messages: [] }).price, 25);
});

test("lecture d'un montant affiché", () => {
  assert.deepEqual(["90,00 €", "1\u202f025,50\u00a0€", "1.025,50 €", "15 €", "Vendu", "", "2 x 5,00 €"].map(parseEuros), [90, 1025.5, 1025.5, 15, null, null, null]);
});

test("prix dans la page d'une annonce", () => {
  const ld = (o) => `<script type="application/ld+json">${typeof o === "string" ? o : JSON.stringify(o)}</script>`;
  assert.equal(listingPrice(ld("{cassé") + ld({ "@type": "BreadcrumbList" }) + ld({ "@type": "Product", offers: { price: 23.99, priceCurrency: "EUR" } })), 23.99);
  assert.equal(listingPrice("<html></html>"), null);
  assert.equal(listingPrice(ld({ "@type": "Product" })), null);
});

test("tri par tag", () => {
  const data = new Map([["a", conv("10")], ["b", conv("14")], ["c", conv("11")], ["d", conv("12")], ["e", conv("13")]]);
  const tags = new Map([["a", "sold"], ["b", "talk"], ["c", "offers"], ["d", "shipped"]]); // e : sans tag
  const ids = ["x", "a", "b", "c", "d", "e"]; // x : pas de données
  assert.deepEqual(sortIds(ids, data, "recent", tags), ["b", "e", "d", "c", "a", "x"]);
  assert.deepEqual(sortIds(ids, data, "sold", tags), ["a", "d", "c", "b", "e", "x"]);
  assert.deepEqual(sortIds(ids, data, "shipped", tags), ["d", "a", "c", "b", "e", "x"]);
  assert.deepEqual(sortIds(ids, data, "offers", tags), ["c", "a", "d", "b", "e", "x"]);
  assert.deepEqual(sortIds(ids, data, "talk", tags), ["b", "a", "d", "c", "e", "x"]);
});

test("un tag choisi à la main l'emporte", () => {
  assert.equal(withTag({ kind: "check", partial: true }, "shipped").kind, "shipped");
  assert.equal(withTag({ kind: "toShip" }, "talk").kind, "talk");
  assert.equal(withTag({ kind: "agreed" }, "offers").kind, "agreed"); // déjà dans ce tag : on garde le détail
  assert.equal(withTag({ kind: "toShip" }, undefined).kind, "toShip");
});

test("rapport : catégories, totaux et alertes", () => {
  const e = (kind, price, at = 0, partial = false) => ({ kind, price, at, partial, login: `${kind}${at}`, items: "Objet" });
  const text = report([e("toShip", 10, 2), e("toShip", 90, 1), e("shipped", 15), e("agreed", 40.5, 3, true), e("offer", null), e("check", 1000), e("talk", 300), e("ignored", 500)], "29/12/2026", true);
  assert.equal(text, `# Commandes Vinted (29/12/2026)

## Expédié : 15 €
- **shipped0** : Objet, 15 €

## Payé, à envoyer : 100 €
- **toShip1** : Objet, 90 €
- **toShip2** : Objet, 10 €

## Pas encore payé : 40,5 €
- **agreed3** : Objet, 40,5 €

## En attente : 0 € + 1 prix inconnu
- **offer0** : Objet, prix inconnu

## Total global : 155,5 € + 1 prix inconnu

À vérifier sur Vinted : agreed3, check0
`);
  assert.match(report([], "x", false), /Attention/);
});

test("un tag masqué ne cache pas une conversation non lue", () => {
  assert.equal(isShown("talk", ["talk"], { is_unread_by_current_user: false }), false);
  assert.equal(isShown("talk", ["talk"], { is_unread_by_current_user: true }), true);
  assert.equal(isShown("sold", ["talk"], {}), true);
  assert.equal(isShown(undefined, ["talk"], {}), true);
  assert.equal(isShown("talk", ["talk"], undefined), true);
});

test("jeton CSRF, échappé ou non", () => {
  assert.equal(findCsrf('\\"CSRF_TOKEN\\":\\"75f6-ab\\",'), "75f6-ab");
  assert.equal(findCsrf('"CSRF_TOKEN":"75f6-ab"'), "75f6-ab");
  assert.equal(findCsrf("rien"), undefined);
});
