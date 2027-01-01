# Messagerie Vinted

Extension de navigateur pour désencombrer la messagerie de [vinted.fr](https://www.vinted.fr) et suivre ses ventes, sur Firefox (PC et Android) et Chromium (Chrome, Edge, Brave, Opera…).

Extension non officielle, sans lien avec Vinted.

## Fonctions

- **Tags automatiques** : Vendu & expédié, Vendu, Offres, Discussions. Modifiables à la main, et masquables (une conversation non lue reste toujours visible).
- **Tri** par date ou par tag.
- **Sélection multiple** pour changer le tag ou supprimer plusieurs conversations.
- **Rapport des commandes** en Markdown : ce qui est expédié, à envoyer, pas encore payé ou en attente, avec les totaux.
- **Mode sombre** sur tout le site (bouton ◐ dans la messagerie).

> La suppression est définitive, mais ne concerne que ta messagerie : l'autre membre garde la conversation.

## Installation

Les fichiers sont sur la page des [releases](https://github.com/AdamRespeliers/VintedExtension/releases).

**Firefox sur PC** : ouvrir le fichier `.xpi` avec Firefox, puis **Ajouter**.

**Firefox pour Android**
1. Télécharger le fichier `.xpi` sur le téléphone.
2. Dans Paramètres > À propos de Firefox, toucher 5 fois le logo.
3. Dans Paramètres > Installer une extension depuis un fichier, choisir le `.xpi`.

**Chromium**
1. Décompresser le `.zip` dans un dossier à conserver.
2. Ouvrir `chrome://extensions` et activer le mode développeur.
3. **Charger l'extension non empaquetée** et choisir le dossier décompressé.

L'extension agit sur le site, pas dans l'appli Vinted.

## Données

Tags, prix et réglages restent dans le navigateur, sans synchronisation entre appareils. L'extension ne communique qu'avec Vinted.

## Limites

- Vinted ne documente pas les requêtes utilisées : un changement du site peut casser l'extension.
- Au-delà d'environ 400 conversations, les plus anciennes ne sont ni triées ni étiquetées.

## Développement

Aucune dépendance à installer. Le code, à la racine, est commun aux deux versions ; `firefox/` et `chromium/` ne contiennent que leur `manifest.json`.

| Fichier | Rôle |
|---|---|
| `theme.js` | Mode sombre, appliqué dès le début du chargement |
| `logic.js` | Classement, tri et rapport, sans accès à la page |
| `content.js` | Barre d'outils et échanges avec Vinted |
| `style.css` | Apparence |

Assembler les deux versions, à charger depuis `dist/firefox/` et `dist/chromium/` :

```sh
for v in firefox chromium; do
  mkdir -p dist/$v && cp *.js style.css $v/manifest.json dist/$v/
done
```

Pour une nouvelle version, augmenter `version` dans les deux `manifest.json`, puis lancer `./sign.sh` : Mozilla signe la version Firefox sans la publier (clés dans `~/.config/messagerie-vinted/amo.env`).