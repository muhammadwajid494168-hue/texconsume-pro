TexConsume Pro ERP - GitHub Pages (offline) setup

1) github.com > New repository > name: texconsume-pro > Public > Create.
2) "uploading an existing file" > drag ALL files from this folder:
   index.html, manifest.webmanifest, sw.js, icon-192.png, icon-512.png,
   apple-touch-icon.png, .nojekyll  > Commit changes.
3) Settings > Pages > Source: "Deploy from a branch" > Branch: main, folder /(root) > Save.
4) After ~1 minute your link is: https://YOUR-USERNAME.github.io/texconsume-pro/
5) Open the link ONCE with internet. Then:
   - Phone (Chrome): menu > "Install app" / "Add to Home screen"
   - Laptop (Chrome/Edge): install icon in the address bar
   It now opens and works with no internet.

Updating later: upload the new index.html (replace) and change VERSION in sw.js
(texconsume-pro-v1 -> v2). Users get the update the next time they open it online.

NOTE: data (orders, standards, history) is saved inside each browser on each device.
Use Data & Backup > export to move data between devices.
