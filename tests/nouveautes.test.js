// Notes de mise à jour (js/nouveautes.js) : journal bien formé, affichage une seule fois, aucune écriture sur un compte vierge.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

const SECTIONS = ['synthese','plan','budget','comptes','actifs','simu_pea','famille','immobilier','simulations','projets','joint','objectifs','parametres'];

test('journal : ids datés, strictement décroissants, points avec une section existante', () => {
  const app = chargerApp('2026-12-21');
  const liste = app.run('NOUVEAUTES');
  assert.ok(liste.length > 0);
  liste.forEach((n, i) => {
    assert.match(n.id, /^\d{4}-\d{2}-\d{2}[a-z]?$/);
    if (i) assert.ok(liste[i-1].id > n.id, `${liste[i-1].id} doit être plus récent que ${n.id}`);
    assert.ok(n.titre && n.points.length);
    n.points.forEach(([t, sec]) => { assert.ok(t); if (sec) assert.ok(SECTIONS.includes(sec), sec); });
  });
});

test('nouveautesNonVues : jamais vue → la dernière seulement ; à jour → rien ; en retard → les manquantes', () => {
  const app = chargerApp('2026-12-21');
  const dernier = app.run('NOUVEAUTES[0].id');
  assert.equal(app.run('nouveautesNonVues(undefined).length'), 1);
  assert.equal(app.run(`nouveautesNonVues(${JSON.stringify(dernier)}).length`), 0);
  assert.equal(app.run('nouveautesNonVues("2000-01-01").length'), Math.min(5, app.run('NOUVEAUTES.length')));
});

test('verifierNouveautes : ouverte une fois, marquée vue, sauvegarde programmée', () => {
  const app = chargerApp('2026-12-21');
  app.setState({ budget: [{ id: 'b1', date: '2026-12-01', montant: 10, type: 'depense', categ: 'Autre' }] });
  app.run('cloudReady = true; cloudDonneesRejetees = false; globalThis.__save = 0; scheduleCloudSave = () => { __save++; }; globalThis.__modal = []; openModal = id => __modal.push(id);');
  assert.equal(app.run('verifierNouveautes()'), true);
  assert.equal(app.run('state.settings.nouveautesVues'), app.run('NOUVEAUTES[0].id'));
  assert.equal(app.run('__modal.join()'), 'modalNouveautes');
  assert.equal(app.run('__save'), 1);
  assert.equal(app.run('verifierNouveautes()'), false); // deuxième ouverture du site : plus rien
});

test('verifierNouveautes : rien sur un compte vierge ni quand la synchronisation est suspendue', () => {
  const app = chargerApp('2026-12-21');
  app.run('cloudReady = true; globalThis.__save = 0; scheduleCloudSave = () => { __save++; }; openModal = () => {};');
  assert.equal(app.run('verifierNouveautes()'), false);
  app.setState({ budget: [{ id: 'b1', date: '2026-12-01', montant: 10, type: 'depense', categ: 'Autre' }] });
  app.run('cloudReady = false;');
  assert.equal(app.run('verifierNouveautes()'), false);
  assert.equal(app.run('__save'), 0);
});
