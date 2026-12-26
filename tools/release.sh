#!/bin/bash
# Publie une nouvelle version de l'appli téléphone Le Saint Teh.
# Usage : bash tools/release.sh 98   (numéro = BUILD suivant)
# Met à jour BUILD dans index.html, le cache du service worker (sw.js) et version.json,
# puis commit + push sur main (GitHub Pages met en ligne en ~1 min).
set -e
N=$1; [ -z "$N" ] && { echo "Usage : bash tools/release.sh <numéro de build>"; exit 1; }
cd "$(dirname "$0")/.."
sed -i -E "s/var BUILD=[0-9]+;/var BUILD=$N;/" index.html
sed -i -E "s/const V='lst-[0-9]+';/const V='lst-$N';/" sw.js
echo "{\"build\":$N}" > version.json
git add index.html sw.js version.json
git commit -q -m "v$N : ${2:-mise à jour}"
git push -q origin main
echo "v$N publiée. Vérif : curl -s https://gregoose92.github.io/Sainteh/version.json"
