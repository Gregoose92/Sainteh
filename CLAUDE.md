# Projet « sainte » — Le Saint Teh + Saint Teh Studio

Dépôt GitHub `Gregoose92/Sainteh` (public), servi par GitHub Pages : https://gregoose92.github.io/Sainteh/
Propriétaire : Greg (FR, technicien lumière/AV). Il écrit en français, souvent en messages courts.

## Façon de travailler avec Greg (à respecter)
- Répondre **en français**, technique et visuel : tableaux, schémas ASCII, plans ; expliquer **ce qui a été fait et pourquoi**.
- **Ne pas lancer de tests** (Playwright, navigateur, etc.) : ils consomment ses tokens. Il teste lui-même sur iPhone / PC et signale les bugs.
  Une relecture de syntaxe rapide est acceptée (`node -e "new Function(...)"`, `bash -n`). Tests seulement s'il les demande.
- Publier directement sur `main` est accepté (c'est le déploiement).
- Ne pas toucher au dossier `artnetgen/` (autre projet de Greg : ArtNetGen, télécommande Art-Net) sauf demande explicite.
- Ne pas toucher au dépôt privé `Gregoose92/Le-saint-teh`.

## Contenu du dépôt
```
/                       Le Saint Teh — appli web groovebox pour iPhone (PWA)
  index.html            TOUTE l'appli (un seul fichier, IIFE, Web Audio). Numéro : var BUILD=NN;
  sw.js                 service worker (cache 'lst-NN')
  version.json          {"build":NN} — l'appli propose « Mettre à jour (vNN) » quand il change
  manifest.webmanifest, icon-*.png, peerjs.min.js (jam à plusieurs), qrcode.js
studio/                 Saint Teh Studio — logiciel Windows (DAW simplifié), Electron
  src/                  sources de l'interface (index.html, style.css, main.js = coquille Electron, js/*.js)
  app-X.Y.Z.asar        version emballée téléchargée par les PC (on garde la dernière + la précédente)
  latest.json           {version, file, size, sha256, notes} lu par Studio au démarrage
artnetgen/              autre projet (ne pas modifier sans demande)
tools/release.sh        publier l'appli téléphone
tools/studio-release.sh publier Studio
```

## Publier l'appli téléphone (Le Saint Teh)
1. Modifier `index.html`. Relecture syntaxe du gros script :
   `node -e "const s=require('fs').readFileSync('index.html','utf8');const m=s.match(/<script>\n\(function\(\)\{[\s\S]*?<\/script>/);new Function(m[0].replace(/^<script>|<\/script>$/g,''));console.log('ok')"`
2. `bash tools/release.sh <BUILD+1> "résumé"` (met à jour BUILD, sw.js, version.json, commit, push).
3. Vérifier en ligne : `curl -s https://gregoose92.github.io/Sainteh/version.json` puis comparer `index.html` en ligne (`cmp`).

## Publier Saint Teh Studio (PC Windows)
- Studio est installé chez Greg dans `Bureau\SAINT TEH STUDIO` (exe Electron + `resources\app.asar`). Le portable a une copie du dossier.
- Depuis la v0.13.0, **Studio se met à jour tout seul** : au démarrage, `main.js` lit `studio/latest.json`, télécharge
  `app-X.Y.Z.asar`, vérifie taille + SHA-256, l'écrit en `resources\app.asar.new`, installé **à la fermeture**
  (ancienne version rangée dans « [old] Saint Teh Studio vX » avec un `Lancer vX.cmd` ; une seule ancienne version gardée).
- Donc : modifier `studio/src/…`, relecture syntaxe, puis `bash tools/studio-release.sh <x.y.z> "notes"`.
- Le nom de l'exe ne change plus (Windows refuse de renommer un exe en cours) ; la version est dans la barre de titre.
- `journal.txt` à côté de l'exe = journal de diagnostic (Greg peut l'envoyer).

## Lien téléphone → PC (synchro ☁)
- Téléphone : bouton « ☁ PC » → code secret de 16 caractères. Envoi 3 s après chaque modif vers Firestore
  (projet Firebase **duo-couleur**, partagé avec l'appli WHATMOOD), document `sainteh/st_<CODE>` via l'API REST
  (champs `app`, `at`, `data` = JSON `{app:'le-saint-teh', kind:'banque', pads, song, vox}`).
- Studio : bouton « ☁ Téléphone » (js/sainteh.js, `STSync`) → relit le document au démarrage, au retour sur la fenêtre et toutes les 20 s,
  et remplace le dossier « ☁ Téléphone » de la bibliothèque (ne touche jamais aux clips déjà posés).
- Règle Firestore nécessaire (à coller par Greg dans la console Firebase, avant les deux dernières `}`) :
  `match /sainteh/{id}` → get si id `^st_[A-Z0-9]{16}$` ; create/update si clés ⊂ {app, at, data}, app == 'le-saint-teh',
  at timestamp, data string < 1 Mo ; list/delete interdits.

## Mode PC sur le téléphone (Studio au doigt)
- `index.html` ouvre `studio/src/index.html?tel=1` dans un cadre plein écran (`#pcov`, code `PCM`/`pcOpen`) : rotation à l'horizontale, ou bouton « 🖥 Mode PC ».
- Mêmes sources que le logiciel Windows. Tout l'ajout tactile est dans `studio/src/js/tel.js` + `studio/src/tel.css` (constante `TEL`, fausse sous Electron) :
  onglets, gestes, projets dans IndexedDB `saint-teh-pc`, contenu de l'appli reçu en direct (`telApi.phone`).
- Donc : modifier `studio/src` change AUSSI le téléphone dès le push sur `main` ; publier alors avec `tools/release.sh` (cache hors ligne).
  Un nouveau fichier dans `studio/src` s'ajoute à la liste `PC` de `sw.js`.

## Repères dans index.html (téléphone)
- Moteur : `tick()`/`pump()` (planification, 2,5 s d'avance écran verrouillé + horloge Worker), `step()`, `hit()` (batterie, kick 'bd').
- Navigation : `body.nav` + `data-view` (home, b, y, g, l, c, w, d, m) ; tuiles `#ihub` ; barre `#vback` (Retour, Mute, Effacer, Copier/Coller, ⬇ Exporter).
- Modes : `lst-mode` rookie / pro / disc. Pads : `PADS`, `PADG`, `OFFG` (∅), `padUI()`, `ipadsUI()`.
- Sauvegarde : `songObj()` → localStorage `acidline16` ; pads `lst-pads` ; voix `lst-vox` ; synchro `lst-sync`.
- Instruments : basses (3 voix, `VK.b`, potards dont Pompe/Souffle = sidechain `bPumpAt`), synthés (`VK.y`), guitare, looper, congas,
  VOIX (`VX`, `vxWord`, synthèse par formants, règles de prononciation `vxG2P`), batterie (variations A–D, 64 pas).
- Visuel du son (`WED`, `wedPut`, `wedKnob`, `WK` = potards liés) : courbes fixes Onde / Filtre / Volume / LFO, modifiables au doigt ou aux potards, collées en haut des réglages.
  Forme dessinée = texte `~x,y,k;…` rangé dans `wave` / `Y.wave` ou collé à `lfoT` (`cut~…`) ; lire la cible avec `lfT()`, valider avec `oneW()` / `oneL()`. Studio ne connaît pas ces formes.
- Loop « 1/2/3/5/10 PAS » : démarre uniquement sur un pas avec kick (`KLOG`).
- Exports : banque complète (pads + morceau + voix) ; une piste seule en `.mid` ou `.json` (`trkNotes`, `midiFile`).
