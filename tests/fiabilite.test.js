// Sauvegarde en échec, rapprochement des virements à l'import CSV, performance hors versements, paiements récurrents.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

// ── Sauvegarde ── (faux Supabase : une ligne {updated_at, data}, pannes au choix)
function appConnectee() {
  const app = chargerApp('2026-12-20');
  app.run(`console.error = () => {}; globalThis.__timers = []; setTimeout = (f, ms) => { __timers.push(ms); return __timers.length; };
    ecrireSecours = () => { globalThis.__secours = (globalThis.__secours||0)+1; };
    onCloudConflict = () => { globalThis.__conflit = true; };
    globalThis.__ligne = {updated_at:'2026-12-20T08:00:00.000Z', data:{budget:[]}}; globalThis.__panne = null;
    sb = {from: () => ({
      update: v => { const f = []; const q = {eq:(k,x)=>{ f.push([k,x]); return q; }, select: async () => {
        if (__panne==='coupure') return {data:null, error:{message:'Failed to fetch'}};
        if (f.find(x=>x[0]==='updated_at')[1]!==__ligne.updated_at) return {data:[], error:null};
        __ligne = {updated_at:v.updated_at.replace('Z','+00:00'), data:JSON.parse(JSON.stringify(v.data))};
        if (__panne==='reponse perdue') throw new Error('Failed to fetch');
        return {data:[{updated_at:__ligne.updated_at}], error:null}; }}; return q; },
      select: () => { const q = {eq:()=>q, maybeSingle: async () => ({data:__ligne, error:null})}; return q; }})};
    currentUser = {id:'u'}; cloudReady = true; cloudUpdatedAt = __ligne.updated_at; lastCloudJson = '';
    state.budget = [{id:'b1', date:'2026-12-20', montant:12, type:'depense'}];`);
  return app;
}

test('sauvegarde : un échec est relancé, de plus en plus espacé, puis tout rentre dans l\'ordre', async () => {
  const app = appConnectee();
  app.run('__panne = "coupure"');
  await app.run('saveCloudState()');
  assert.equal(app.run('cloudSavePending()'), true);
  assert.equal(app.run('modificationsNonEnregistrees()'), true);
  assert.equal(app.run('__secours'), 1); // copie locale immédiate
  await app.run('saveCloudState()');
  assert.deepEqual(app.run('__timers.filter(t=>t>=5000).join()'), '5000,10000');
  app.run('__panne = null');
  await app.run('flushCloudSave()');
  assert.equal(app.run('__ligne.data.budget.length'), 1);
  assert.equal(app.run('saveEchecs'), 0);
  assert.equal(app.run('modificationsNonEnregistrees()'), false);
});

test('sauvegarde : une saisie non enregistrée n\'est pas remplacée par la version d\'un autre appareil', async () => {
  const app = appConnectee();
  app.run('__panne = "coupure"');
  await app.run('saveCloudState()');
  app.run('__ligne = {updated_at:"2026-12-20T09:00:00.000Z", data:{budget:[]}}; __panne = null;');
  assert.equal(await app.run('refreshFromCloudIfChanged()'), false);
  assert.equal(app.run('state.budget.length'), 1);
  await app.run('saveCloudState()');
  assert.equal(app.run('globalThis.__conflit'), true); // le choix est laissé à l'utilisateur, rien n'est écrasé
  assert.equal(app.run('__ligne.data.budget.length'), 0);
});

test('sauvegarde : écriture aboutie mais réponse perdue → pas de faux conflit', async () => {
  const app = appConnectee();
  app.run('__panne = "reponse perdue"');
  await app.run('saveCloudState()');
  app.run('__panne = null; state.budget.push({id:"b2", date:"2026-12-20", montant:5, type:"depense"});');
  // Laisse passer une milliseconde fictive : la date est figée dans les tests, l'horodatage serait identique.
  await app.run('saveCloudState()');
  await app.run('flushCloudSave()');
  assert.equal(app.run('globalThis.__conflit'), undefined);
  assert.equal(app.run('__ligne.data.budget.length'), 2);
  assert.equal(app.run('saveEchecs'), 0);
});

// ── Import CSV ──
test('import CSV : virements déjà enregistrés reconnus (sens, montant, date proche), une seule ligne chacun', () => {
  const app = chargerApp('2026-12-20');
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant' }, { id: 'c2', label: 'Joint' }],
    budget: [
      { id: 'v1', date: '2026-12-05', montant: 100, type: 'virement', compteId: 'c1', _versementActif: 'la', label: 'Versement Livret A' },
      { id: 'v2', date: '2026-12-02', montant: 1150, type: 'virement', compteId: 'c1', compteDestId: 'c2', label: 'Virement joint' },
      { id: 'd1', date: '2026-12-10', montant: 9.5, type: 'revenu', compteId: 'c1', _peaDivId: 'x', label: 'Dividende' },
    ],
  });
  const lire = (rows, compte) => {
    app.ctx.__rows = rows.map(([date, type, montant, label]) => ({ date, type, montant, label }));
    app.run(`csvRapprocherVirements(__rows, '${compte}')`);
    return app.ctx.__rows.map(r => r.dupVir || '');
  };
  assert.deepEqual(lire([
    ['2026-12-05', 'depense', 100, 'BOUTIQUE DU PORT'],
    ['2026-12-07', 'depense', 100, 'VIR LIVRET A'],
    ['2026-12-05', 'depense', 100, 'CB SUPERMARCHE'],
    ['2026-12-05', 'revenu', 100, 'VIR RECU'],
    ['2026-12-12', 'depense', 1150, 'VIR JOINT'],
    ['2026-12-11', 'revenu', 9.5, 'COUPON'],
  ], 'c1'), ['', 'Versement Livret A', '', '', '', 'Dividende']);
  assert.deepEqual(lire([['2026-12-03', 'revenu', 1150, 'VIR DE CAMILLE']], 'c2'), ['Virement joint']);
  assert.deepEqual(lire([['2026-12-05', 'depense', 100, 'CB SUPERMARCHE']], 'c1'), ['']);
});

// ── Décomposition de la variation ──
const HISTO = (liquide, semiliquide) => [{ date: '2026-11-30', actifs: liquide + semiliquide, passifs: 0, net: liquide + semiliquide, liquide, semiliquide, immobilier: 0, physique: 0 }];
const decompo = etat => {
  const app = chargerApp('2026-12-20');
  app.setState({ comptes: [{ id: 'c1', label: 'CC', soldeInitial: 5000, horsBudget: false }], ...etat });
  const d = app.run('getDecompositionMoisCourant()');
  return [d.performanceInvest, d.autres].map(v => Math.round(v * 100) / 100);
};
test('variation du patrimoine : un versement ou un retrait n\'est pas de la performance', () => {
  const vir = x => ({ id: 'v', date: '2026-12-05', montant: 1000, type: 'virement', label: 'v', ...x });
  const pel = { id: 'pel', label: 'PEL', category: 'semiliquide' };
  const pea = { peaComptes: [{ id: 'p1', nom: 'PEA', type: 'PEA' }] };
  assert.deepEqual(decompo({ ...pea, budget: [vir({ compteId: 'c1', peaDestId: 'p1' })], patrimoineHistory: HISTO(5000, 0) }), [0, 0]);
  assert.deepEqual(decompo({ actifs: [{ ...pel, valeur: 3000 }], budget: [vir({ compteId: 'c1', actifDestId: 'pel', _actifFait: true })], patrimoineHistory: HISTO(5000, 2000) }), [0, 0]);
  assert.deepEqual(decompo({ actifs: [{ ...pel, valeur: 1000 }], budget: [vir({ compteDestId: 'c1', actifSrcId: 'pel', _actifFait: true })], patrimoineHistory: HISTO(5000, 2000) }), [0, 0]);
  assert.deepEqual(decompo({ actifs: [{ ...pel, valeur: 3050 }], budget: [vir({ compteId: 'c1', _versementActif: 'pel' })], patrimoineHistory: HISTO(5000, 2000) }), [50, 0]);
  // Achat payé par le compte, cours monté de 10 % depuis : seule la hausse est de la performance.
  const titre = { id: 't', compteId: 'p1', nom: 'ETF', devise: 'EUR', cours: 110, achats: [{ id: 'a1', date: '2026-12-05', quantite: 10, prix: 100, frais: 0 }] };
  assert.deepEqual(decompo({ ...pea, peaTitres: [titre], budget: [vir({ compteId: 'c1', _peaAchatId: 'a1' })], patrimoineHistory: HISTO(5000, 0) }), [100, 0]);
  // Vente créditée sur le compte : l'argent est sorti du PEA, sans perte.
  const vendu = { ...titre, cours: 100, achats: [{ id: 'a1', date: '2026-01-05', quantite: 10, prix: 100, frais: 0 }], ventes: [{ id: 's1', date: '2026-12-05', quantite: 10, prix: 100, frais: 0 }] };
  assert.deepEqual(decompo({ ...pea, peaTitres: [vendu], budget: [vir({ compteDestId: 'c1', _peaVenteId: 's1' })], patrimoineHistory: HISTO(5000, 1000) }), [0, 0]);
});

// ── Paiements récurrents ──
test('paiements récurrents : crédits et assurance-vie inclus, virements séparés, part du compte joint', () => {
  const app = chargerApp('2026-12-20');
  const rec = x => ({ jour: 3, fromMonth: 1, fromYear: 2026, categ: 'Autre', ...x });
  app.setState({
    comptes: [{ id: 'c1', label: 'CC' }, { id: 'cj', label: 'Joint', joint: { partenaire: 'Alex', part: 0.5 } }],
    recurrents: [rec({ id: 'r1', label: 'Vers joint', type: 'virement', montant: 600, compteId: 'c1', compteDestId: 'cj' }), rec({ id: 'r2', label: 'Loyer', type: 'depense', montant: 1000, compteId: 'cj' })],
    passifs: [{ id: 'p1', label: 'Auto', crd: 5000, mensualite: 215, taux: 2, jour: 10, compteId: 'c1', lastAmortYm: '2026-12' }, { id: 'p2', label: 'Sans prélèvement', crd: 5000, mensualite: 100, taux: 2 }],
    assurancesVie: [{ id: 'av', nom: 'AV', supports: [], mouvements: [], programme: { montant: 80, jour: 5, compteId: 'c1', repartition: [{ supportId: 's', pct: 100 }], depuis: '2026-01' } }],
  });
  const somme = dep => app.run(`getDebitsRecurrents().filter(d=>debitEstDepense(d)===${dep}).reduce((s,d)=>s+${dep ? 'debitAVotreCharge(d)' : 'd.montant'}, 0)`);
  assert.equal(somme(true), 500 + 215);
  assert.equal(somme(false), 600 + 80);
  assert.equal(app.run('getEcheancesAVenir().map(e=>e.label+" "+e.date+" "+e.montant).sort().join("|")'),
    ['Loyer 2027-01-03 1000', 'Vers joint 2027-01-03 600', 'Versement → AV 2027-01-05 80', 'Échéance Auto 2027-01-10 215'].join('|'));
});
