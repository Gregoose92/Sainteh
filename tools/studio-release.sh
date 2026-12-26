#!/bin/bash
# Publie une nouvelle version de Saint Teh Studio (logiciel Windows, Electron).
# Usage : bash tools/studio-release.sh 0.13.1 "ce qui change"
# 1. met la version dans studio/src/package.json
# 2. emballe studio/src → studio/app-<version>.asar (npx @electron/asar)
# 3. écrit studio/latest.json {version, file, size, sha256, notes}
# 4. ne garde que la version précédente (supprime les .asar plus anciens)
# 5. commit + push : les PC de Greg téléchargent la mise à jour au lancement suivant de Studio
#    (vérif taille + SHA-256, installée à la fermeture, ancienne version rangée dans « [old] … »)
set -e
V=$1; NOTES=${2:-"mise à jour"}; [ -z "$V" ] && { echo "Usage : bash tools/studio-release.sh <x.y.z> \"notes\""; exit 1; }
cd "$(dirname "$0")/.."
python3 - "$V" <<'PY'
import json,sys
p='studio/src/package.json';j=json.load(open(p));j['version']=sys.argv[1]
open(p,'w').write(json.dumps(j,ensure_ascii=False,separators=(',',':')))
PY
npx -y @electron/asar pack studio/src "studio/app-$V.asar"
python3 - "$V" "$NOTES" <<'PY'
import hashlib,json,os,sys,glob
v,notes=sys.argv[1],sys.argv[2];f=f'app-{v}.asar';b=open('studio/'+f,'rb').read()
json.dump({'version':v,'file':f,'size':len(b),'sha256':hashlib.sha256(b).hexdigest(),'notes':notes},open('studio/latest.json','w'),ensure_ascii=False,indent=1)
key=lambda p:[int(x) for x in os.path.basename(p)[4:-5].split('.')]
old=sorted(glob.glob('studio/app-*.asar'),key=key)[:-2]
for p in old: os.remove(p)
PY
git add -A studio
git commit -q -m "Saint Teh Studio v$V : $NOTES"
git push -q origin main
echo "Studio v$V publiée. Vérif : curl -s https://gregoose92.github.io/Sainteh/studio/latest.json"
