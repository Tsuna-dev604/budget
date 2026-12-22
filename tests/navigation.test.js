// Pages masquées (Paramètres › Bandeau latéral) : appliquées à chaque rendu, navigation bloquée.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

test('page masquée : showSection refuse de l\'ouvrir, le rendu applique le masquage sans erreur', () => {
  const app = chargerApp('2026-12-03');
  app.setState({ settings: { navHidden: ['immobilier'] } });
  app.run('globalThis.__msg = null; notify = (m) => { __msg = m; }; globalThis.__rendu = []; renderSectionSiBesoin = id => __rendu.push(id);');
  app.run('showSection("immobilier")');
  assert.match(app.run('__msg'), /masquée/);
  assert.equal(app.run('__rendu.length'), 0);
  app.run('applyNavVisibility()');
  assert.equal(app.run('RENDUS_SECTION.synthese.length > 0'), true);
});

test('accessibilité : tout élément cliquable est utilisable au clavier (bouton, lien ou champ)', () => {
  const fs = require('node:fs'), path = require('node:path'), racine = path.join(__dirname, '..');
  const permis = [/sidebar-overlay/, /<tr [^>]*togglePeaPosition/]; // fond du menu mobile (Échap) ; ligne doublée par un bouton
  const fautifs = [];
  for (const f of ['index.html', ...fs.readdirSync(path.join(racine, 'js')).map(x => 'js/' + x)]) {
    const code = fs.readFileSync(path.join(racine, f), 'utf8');
    for (const m of code.matchAll(/<(div|span|td|tr|li|p|img|svg)\b[^<]*?data-(?:onclick|action)=[^<]*/g))
      if (!permis.some(p => p.test(m[0]))) fautifs.push(`${f} : ${m[0].slice(0, 90)}`);
  }
  assert.deepEqual(fautifs, []);
});
