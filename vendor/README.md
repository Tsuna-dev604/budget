# Dépendances embarquées

Ces fichiers sont servis depuis le dépôt (plus aucun script chargé depuis un CDN) : une compromission d'un CDN
ne peut plus injecter de code dans une application qui manipule des données financières et un jeton de session.

| Fichier | Paquet npm | Version | SHA-256 |
|---|---|---|---|
| `chart-4.4.1.umd.js` | `chart.js` | 4.4.1 | `74401d738dd3e03ee5dfb3b6841210fe2c4ead8a960c4011ca4ba0b78a9fd8f3` |
| `supabase-js-2.119.2.umd.js` | `@supabase/supabase-js` | 2.119.2 | `8816af04d9915dbba1882d6f84f0b402dc40268063a63d9c66d24f52f371c263` |
| `chartjs-chart-geo-4.3.6.umd.min.js` | `chartjs-chart-geo` (`build/index.umd.min.js`) | 4.3.6 | `f03f8cf9cd8f7f6ceec4d2f86a33a279b9ca307eb16564fc104825fd89b048fa` |
| `world-countries-110m.js` | `world-atlas` (`countries-110m.json`, enveloppé dans `window.WORLD_TOPO=…;`) | 2.0.2 | `05f898ade0631952c9cf01aa72b366d2fdac41b5842f07b1b9582ae5fd1955a8` |

Licences : `LICENSE-chartjs.md`, `LICENSE-supabase-js`, `LICENSE-chartjs-chart-geo` (MIT), `LICENSE-world-atlas` (ISC ; données Natural Earth, domaine public).

La carte (`chartjs-chart-geo` et `world-countries-110m.js`, ~190 Ko) n'est chargée qu'à la première ouverture de la page Investissements (js/inv-geo.js).

## Mettre à jour une dépendance

```bash
mkdir /tmp/vendor-update && cd /tmp/vendor-update && npm init -y
npm install --ignore-scripts chart.js@X.Y.Z @supabase/supabase-js@X.Y.Z
cp node_modules/chart.js/dist/chart.umd.js          <repo>/vendor/chart-X.Y.Z.umd.js
cp node_modules/@supabase/supabase-js/dist/umd/supabase.js <repo>/vendor/supabase-js-X.Y.Z.umd.js
sha256sum <repo>/vendor/*.js     # reporter les empreintes ci-dessus
```

Puis mettre à jour les balises `<script src="vendor/…">` d'`index.html` et supprimer l'ancien fichier.
