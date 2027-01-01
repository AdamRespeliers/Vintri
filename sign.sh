#!/bin/sh
# Fait signer l'extension par Mozilla, sans la publier ; le .xpi signé arrive dans signed/.
# Clés lues hors du projet : https://addons.mozilla.org/developers/addon/api/key/
# Mozilla refuse deux fois le même numéro : augmenter "version" dans manifest.json avant de relancer.
set -e
cd "$(dirname "$0")"
set -a
. "$HOME/.config/messagerie-vinted/amo.env"
set +a
: "${WEB_EXT_API_KEY:?clé manquante dans amo.env}" "${WEB_EXT_API_SECRET:?secret manquant dans amo.env}"
src=$(mktemp -d)
trap 'rm -rf "$src"' EXIT
cp manifest.json theme.js logic.js content.js style.css "$src"
npx --yes web-ext@latest sign --channel unlisted --source-dir "$src" --artifacts-dir "$PWD/signed"
