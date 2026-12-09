// Thèmes : la liste anti-flash (js/theme-early.js) et la liste des Paramètres (js/theme.js) restent synchronisées,
// et chaque thème a ses styles.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chargerApp } = require('./harness.js');

const lire = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

test('theme-early.js connaît tous les thèmes et les mêmes polices que theme.js', () => {
  const app = chargerApp('2026-12-09');
  const themes = JSON.parse(app.run('JSON.stringify(THEMES)'));
  const early = lire('js/theme-early.js');
  const ids = JSON.parse(early.match(/var themes = (\[[^\]]*\])/)[1].replace(/'/g, '"'));
  assert.deepEqual(ids, themes.map(t => t.id));
  for (const t of themes.filter(t => t.fonts)) {
    assert.ok(early.includes(`${t.id}: '${t.fonts}'`), `police de ${t.id} différente dans theme-early.js`);
  }
});

test('chaque thème a ses variables CSS et chaque thème graphique son aperçu', () => {
  const app = chargerApp('2026-12-09');
  const themes = JSON.parse(app.run('JSON.stringify(THEMES)'));
  const css = lire('css/style.css') + lire('css/themes.css');
  for (const t of themes) {
    assert.ok(css.includes(`:root[data-theme="${t.id}"]{`), `variables manquantes pour ${t.id}`);
    if (t.sig) {
      assert.ok(css.includes(`.theme-sig-${t.id}{`), `aperçu manquant pour ${t.id}`);
      assert.ok(t.fonts.startsWith('https://fonts.googleapis.com/'), 'les polices doivent venir de Google Fonts (CSP)');
    }
  }
});

test('applyAppearance accepte un thème graphique sans erreur hors navigateur', () => {
  const app = chargerApp('2026-12-09');
  app.run('applyAccentVars = () => {}; renderAll = () => {};'); // le DOM factice n'a pas de style.removeProperty
  app.run('applyAppearance("neon", "auto", true)');
  assert.equal(app.run('state.settings.theme'), 'neon');
  assert.equal(app.run('localStorage.getItem("themeDark")'), 'neon');
});
