// Tests de l'assurance-vie (js/assurance-vie.js) : valorisation fonds € + UC, part de gains des rachats,
// fiscalité au rachat (8 ans, abattement, seuil des 150 000 €), contrôles d'encours, patrimoine net, validation.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

const app = chargerApp('2026-12-20');
const run = code => app.run(code);
const proche = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b} (tolérance ${tol})`);

// Contrat ouvert en 2016 : 10 000 € versés (4 000 € fonds €, 6 000 € sur un ETF à 100 €), intérêts 2017, ETF à 150 €.
const contrat = (extra = {}) => ({
  id: 'av1', nom: 'Contrat test', fraisVersementPct: 0, dateOuverture: '2016-01-01',
  supports: [
    { id: 'euro', nom: 'Fonds euros', kind: 'euro' },
    { id: 'etf', nom: 'ETF Monde', kind: 'uc', classe: 'actions', vl: 150, vlDate: '2026-12-19' },
  ],
  mouvements: [
    { id: 'm1', date: '2016-01-01', type: 'versement', brut: 10000, frais: 0, lignes: [{ supportId: 'euro', montant: 4000 }, { supportId: 'etf', montant: 6000, vl: 100 }] },
    { id: 'm2', date: '2017-12-31', type: 'interets', ps: 17.2, lignes: [{ supportId: 'euro', montant: 100 }] },
  ],
  ...extra,
});

test('valorisation : fonds € en euros, UC en parts × VL, intérêts nets de prélèvements sociaux', () => {
  app.setState({ assurancesVie: [contrat()] });
  const sy = run('assvSynthese(state.assurancesVie[0])');
  proche(sy.supports[0].valeur, 4082.8);
  proche(sy.supports[1].st.parts, 60, 1e-9);
  proche(sy.supports[1].valeur, 9000);
  proche(sy.valeur, 13082.8);
  proche(sy.rj.primesRestantes, 10000);
  proche(sy.gains, 3082.8);
  proche(sy.rj.psPool, 82.8); // intérêts nets : PS déjà payés
  proche(sy.supports[1].pv, 3000); // plus-value de l'ETF
  assert.equal(sy.huitAns.atteint, true);
});

test('fiscalité après 8 ans : abattement puis 7,5 %, PS sur les seuls gains non encore soumis', () => {
  app.setState({ assurancesVie: [contrat()] });
  // Gains 3 082,80 € < abattement 4 600 € : pas d'impôt sur le revenu ; PS sur 3 082,80 − 82,80 = 3 000 €.
  const r = run('assvImpotRachat(assvSynthese(state.assurancesVie[0]), undefined, 4600, 10000)');
  proche(r.partGains, 3082.8);
  proche(r.abattement, 3082.8);
  proche(r.ir, 0);
  proche(r.ps, 3000 * 0.172);
  // Sans abattement disponible : 7,5 % sur les gains.
  const r2 = run('assvImpotRachat(assvSynthese(state.assurancesVie[0]), undefined, 0, 10000)');
  proche(r2.ir, 3082.8 * 0.075);
  // Primes de 300 000 € tous contrats : la moitié des gains à 7,5 %, l'autre à 12,8 %.
  const r3 = run('assvImpotRachat(assvSynthese(state.assurancesVie[0]), undefined, 0, 300000)');
  proche(r3.ir, 3082.8 * (0.5 * 0.075 + 0.5 * 0.128));
});

test('fiscalité avant 8 ans : 12,8 % sur les gains, sans abattement', () => {
  app.setState({ assurancesVie: [contrat({ dateOuverture: '2022-01-01' })] });
  const sy = run('assvSynthese(state.assurancesVie[0])');
  assert.equal(sy.huitAns.atteint, false);
  assert.equal(sy.huitAns.date, '2030-01-01');
  const r = run('assvImpotRachat(assvSynthese(state.assurancesVie[0]), undefined, 4600, 10000)');
  proche(r.abattement, 0);
  proche(r.ir, 3082.8 * 0.128);
});

test('rachat partiel : part de gains au prorata de la valeur, primes restantes diminuées du capital', () => {
  const c = contrat();
  c.mouvements.push({ id: 'r1', date: '2025-01-01', type: 'rachat', lignes: [{ supportId: 'etf', montant: 3000, vl: 120 }] });
  app.setState({ assurancesVie: [c] });
  const sy = run('assvSynthese(state.assurancesVie[0])');
  const V = 4082.8 + 60 * 120, G = V - 10000, part = 3000 * G / V;
  proche(sy.rj.parRachat.r1.valeurAvant, V);
  proche(sy.rj.parRachat.r1.partGains, part);
  proche(sy.rj.primesRestantes, 10000 - (3000 - part));
  proche(sy.supports[1].st.parts, 60 - 25, 1e-9); // 3 000 € à 120 € = 25 parts
  proche(sy.valeur, 4082.8 + 35 * 150);
  proche(sy.plusValue, sy.valeur + 3000 - 10000);
});

test('arbitrage et frais : la valeur ne change que des frais, les parts suivent les VL', () => {
  const c = contrat();
  c.mouvements.push(
    { id: 'a1', date: '2024-06-01', type: 'arbitrage', frais: 10, lignes: [{ supportId: 'euro', montant: -1010 }, { supportId: 'etf', montant: 1000, vl: 125 }] },
    { id: 'f1', date: '2025-12-31', type: 'frais', lignes: [{ supportId: 'etf', montant: 50, vl: 140 }] },
  );
  app.setState({ assurancesVie: [c] });
  const sy = run('assvSynthese(state.assurancesVie[0])');
  proche(sy.supports[0].valeur, 4082.8 - 1010);
  proche(sy.supports[1].st.parts, 60 + 8 - 50 / 140, 1e-9);
  proche(sy.rj.fraisArbitrage + sy.rj.fraisGestion, 60);
});

test('contrôle d\'encours : un rachat supérieur au fonds € ou aux parts détenues est refusé', () => {
  const c = contrat();
  c.mouvements.push({ id: 'r1', date: '2025-01-01', type: 'rachat', lignes: [{ supportId: 'euro', montant: 5000 }] });
  app.setState({ assurancesVie: [c] });
  assert.match(run('assvVerifierEncours(state.assurancesVie[0])'), /deviendrait négatif/);
  c.mouvements[2] = { id: 'r1', date: '2025-01-01', type: 'rachat', lignes: [{ supportId: 'etf', montant: 7000, vl: 100 }] };
  app.setState({ assurancesVie: [c] });
  assert.match(run('assvVerifierEncours(state.assurancesVie[0])'), /plus de parts/);
  app.setState({ assurancesVie: [contrat()] });
  assert.equal(run('assvVerifierEncours(state.assurancesVie[0])'), null);
});

test('patrimoine net, allocation et barre latérale comptent l\'assurance-vie une seule fois', () => {
  app.setState({ assurancesVie: [contrat()], comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 1000 }] });
  proche(run('getTotalAssuranceVie()'), 13082.8);
  proche(run('getPatrimoineNet()'), 1000 + 13082.8);
  proche(run('getAllocationClasses().groups.semiliquide'), 13082.8);
  const groupes = run('getSidebarAccountGroups().reduce((s,g)=>s+g.total,0)');
  proche(groupes, run('getPatrimoineNet()'));
  const rep = run('assvRepartition([assvSynthese(state.assurancesVie[0])])');
  assert.deepEqual(rep.map(r => r.cle), ['actions', 'fonds_euro']);
  proche(rep[0].pct, 9000 / 13082.8 * 100);
});

test('versement lié à un compte courant : virement sortant tenu à jour, supprimé avec le lien', () => {
  app.setState({ assurancesVie: [contrat()], comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 20000 }] });
  run(`(() => { const c = state.assurancesVie[0]; const m = {...c.mouvements[0], compteId:'c1'}; c.mouvements[0] = m; assvSyncBudget(c, m); })()`);
  const op = run('state.budget.find(b=>b._avMvtId==="m1")');
  assert.equal(op.type, 'virement');
  assert.equal(op.compteId, 'c1');
  assert.equal(op.montant, 10000);
  assert.equal(run('origineLiee(state.budget[0])'), 'Investissements › Assurance-vie (mouvements du contrat)');
  run(`(() => { const c = state.assurancesVie[0]; delete c.mouvements[0].compteId; assvSyncBudget(c, c.mouvements[0]); })()`);
  assert.equal(run('state.budget.length'), 0);
});

test('validation des données : un contrat valide passe, un identifiant piégé est refusé', () => {
  app.setState({});
  assert.equal(run(`validateStateShape({assurancesVie:${JSON.stringify([contrat()])}}).length`), 0);
  const piege = contrat();
  piege.mouvements[0].lignes[0].supportId = "x');alert(1);//";
  assert.ok(run(`validateStateShape(${JSON.stringify({ assurancesVie: [piege] })})`).length > 0);
});

test('versement programmé : créé chaque mois échu, frais et répartition, compte débité, sans doublon', () => {
  const c = contrat({ fraisVersementPct: 1 });
  c.programme = { montant: 200, jour: 5, depuis: '2026-11', compteId: 'cc', repartition: [{ supportId: 'euro', pct: 50 }, { supportId: 'etf', pct: 50 }] };
  app.setState({ assurancesVie: [c], comptes: [{ id: 'cc', label: 'Courant', soldeInitial: 5000 }] });
  run('syncVersementsAssv(); syncVersementsAssv()');
  const progs = JSON.parse(run('JSON.stringify(state.assurancesVie[0].mouvements.filter(m=>m.programme).map(m=>[m.date,m.brut,m.frais,m.lignes.map(l=>[l.supportId,l.montant,l.vl||null])]))'));
  assert.deepEqual(progs, [
    ['2026-11-05', 200, 2, [['euro', 99, null], ['etf', 99, 150]]],
    ['2026-12-05', 200, 2, [['euro', 99, null], ['etf', 99, 150]]],
  ]);
  assert.equal(run('state.assurancesVie[0].programme.dernierYm'), '2026-12');
  assert.equal(run('getSoldeCompte("cc")'), 5000 - 400);
  assert.equal(run('state.budget.filter(b=>b._avMvtId).length'), 2);
  // Solde prévu : le versement de janvier est anticipé.
  assert.equal(run('assvVersementsFuturs("2027-01-31").length'), 1);
});
