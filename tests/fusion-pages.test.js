// Fusion Projets + Objectifs (page « Objectifs », id de section 'projets') : rendu commun et reprise des réglages du bandeau.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

test('la page projets dessine aussi les objectifs ; plus de section objectifs', () => {
  const app = chargerApp('2026-12-21');
  assert.equal(app.run('RENDUS_SECTION.projets.join()'), 'renderProjets,renderObjectifs');
  assert.equal(app.run('"objectifs" in RENDUS_SECTION'), false);
  assert.equal(app.run('SECTION_TITLES.projets'), 'Objectifs');
});

const migrer = (settings) => {
  const app = chargerApp('2026-12-21');
  app.setState({ settings });
  const change = app.run('migrerReglagesPages()');
  return { change, s: JSON.parse(app.run('JSON.stringify(state.settings)')), app };
};

test('Projets masquée, Objectifs visible → la page réunie est affichée', () => {
  const { change, s } = migrer({ navHidden: ['projets', 'immobilier'] });
  assert.equal(change, true);
  assert.deepEqual(s.navHidden, ['immobilier']);
  assert.ok(s.migrationsFaites.includes('fusion-objectifs-2026-12'));
});

test('les deux masquées → la page réunie reste masquée ; ancien id retiré de l\'ordre et des dispositions', () => {
  const { s } = migrer({ navHidden: ['objectifs', 'projets'], navOrder: ['synthese', 'objectifs', 'projets'], layouts: { 'objectifs.blocks': [{ id: 'liste' }], 'projets.blocks': [{ id: 'liste' }] } });
  assert.deepEqual(s.navHidden, ['projets']);
  assert.deepEqual(s.navOrder, ['synthese', 'projets']);
  assert.deepEqual(Object.keys(s.layouts), ['projets.blocks']);
});

test('une seule fois : une page masquée après la migration le reste', () => {
  const { app } = migrer({ navHidden: [] });
  app.run('state.settings.navHidden = ["projets"]');
  assert.equal(app.run('migrerReglagesPages()'), false);
  assert.equal(app.run('state.settings.navHidden.join()'), 'projets');
});

test('un nouveau compte a déjà la marque : rien à migrer', () => {
  const app = chargerApp('2026-12-21');
  assert.equal(app.run('migrerReglagesPages()'), false);
});
