// Firefox expose browser, Opera GX expose chrome.
const { storage } = typeof browser === "undefined" ? chrome : browser;

// Vinted a déjà un thème sombre complet, jamais activé : cet attribut suffit.
function setDark(on) {
  if (on) document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
}
setDark(true); // avant de lire le réglage, pour éviter un flash blanc au chargement
storage.local.get({ dark: true }).then((s) => setDark(s.dark));
storage.onChanged.addListener((changes) => {
  if (changes.dark) setDark(changes.dark.newValue ?? true);
});
