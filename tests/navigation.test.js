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
