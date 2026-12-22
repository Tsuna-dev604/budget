// Démonstration (js/demo-data.js) : données valides quel que soit le jour, toutes les parties remplies, aucune écriture.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

for (const jour of ['2026-12-22', '2027-01-01', '2027-03-31', '2028-02-29']) {
  test(`démo au ${jour} : schéma valide, rien de daté dans le futur, aucun compte à découvert`, () => {
    const app = chargerApp(jour);
    app.run('loadDemo()');
    assert.equal(app.run('validateStateShape(JSON.parse(JSON.stringify(state))).join()'), '');
    assert.equal(app.run('state.budget.filter(b=>b.date>today()).length'), 0);
    assert.equal(app.run('new Set(state.budget.map(b=>b.id)).size'), app.run('state.budget.length'));
    assert.ok(app.run('Math.min(...state.comptes.flatMap(c=>Array.from({length:720}, (_, i)=>getSoldeCompte(c.id, addDaysIso(today(), -i)))))') >= 0);
  });
}

test('démo : chaque partie de l\'application a des données, et l\'historique rejoint le patrimoine du jour', () => {
  const app = chargerApp('2026-12-22');
  app.run('loadDemo()');
  for (const k of ['budget','actifs','passifs','recurrents','immoBiens','locataires','charges','priceHistory','patrimoineHistory','comptes','peaComptes','peaTitres','assurancesVie','objectifs','projets'])
    assert.ok(app.run(`state.${k}.length`) > 0, k);
  assert.equal(app.run('["PEA","PEA-PME","CTO"].every(t=>state.peaComptes.some(c=>c.type===t))'), true);
  assert.ok(app.run('comptesJoints().length && foyerActif() && getPlan().groupes.length'));
  const [avant, net] = app.run('[state.patrimoineHistory[state.patrimoineHistory.length-1].net, getPatrimoineNet()]');
  assert.ok(Math.abs(net-avant)/net < 0.05, `${avant} → ${net}`);
});

test('démo : aucun appel à Supabase ni copie locale, même après des modifications', async () => {
  const app = chargerApp('2026-12-22');
  app.run(`globalThis.__appels = 0; sb = new Proxy({}, {get(){ __appels++; throw new Error('Supabase appelé'); }});
    globalThis.__timers = 0; setTimeout = () => { __timers++; return 1; }; modeDemo = true; loadDemo(); state.budget.pop(); scheduleCloudSave();`);
  await app.run('saveCloudState()'); await app.run('flushCloudSave()'); await app.run('refreshFromCloudIfChanged()'); await app.run('ecrireSecours()');
  await app.run('onAuthReady({id:"u1", email:"x"})'); // session reprise pendant la démo : ignorée
  assert.equal(app.run('__appels'), 0);
  assert.equal(app.run('__timers'), 0);
  assert.equal(app.run('currentUser'), null);
});
