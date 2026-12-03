// Tests des calculs financiers. Lancer : node --test tests/
// Aucun paquet à installer : node:test et node:assert sont inclus dans Node (version 18 ou plus).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

const app = chargerApp('2026-12-03'); // « aujourd'hui » figé pour des résultats reproductibles
const run = code => app.run(code);
const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b} (tolérance ${tol})`);

test('centimes : arrondi au centime, y compris les cas flottants piégeux', () => {
  assert.equal(run('centimes(0.1 + 0.2)'), 0.3);
  assert.equal(run('centimes(1.005)'), 1.01);
  assert.equal(run('centimes(-1.005)'), -1.01);
  assert.equal(run('centimes(2.675)'), 2.68);
  assert.equal(run('centimes("12.344")'), 12.34);
  assert.equal(run('centimes(NaN)'), 0);
});

test('dates : mois suivant/précédent et échéance des jours 29 à 31', () => {
  assert.equal(run('nextYm("2026-12")'), '2027-01');
  assert.equal(run('prevYm("2026-01")'), '2025-12');
  assert.equal(run('dateEcheance("2026-02", 31)'), '2026-02-28');
  assert.equal(run('dateEcheance("2028-02", 30)'), '2028-02-29'); // bissextile
  assert.equal(run('dateEcheance("2026-04", 31)'), '2026-04-30');
  assert.equal(run('dateEcheance("2026-05", 0)'), '2026-05-01'); // borné à 1
  assert.equal(run('addMonths("2026-01-31", 1)').slice(0, 7), '2026-02');
});

test('crédit : mensualité et durée restante (formule d\'annuité)', () => {
  proche(run('getMensualiteCredit(100000, 0, 100)'), 1000);
  proche(run('getMensualiteCredit(100000, 12, 12)'), 8884.8788, 1e-3);
  proche(run('getMensualiteCredit(200000, 3.6, 300)'), 1012.0054, 1e-3);
  const info = run('getCreditInfo(200000, 3.6, getMensualiteCredit(200000, 3.6, 300))');
  assert.equal(info.moisRestants, 300);
  proche(info.interetMensuel, 600);
  // Mensualité qui ne couvre pas les intérêts : pas d'amortissement
  assert.equal(run('getCreditInfo(100000, 12, 900)').moisRestants, null);
});

test('TRI (xirr) : 10 % sur un an, null si non calculable', () => {
  const tri = run('xirr([{date:"2025-01-01", montant:-1000}, {date:"2026-01-01", montant:1100}])');
  proche(tri, Math.pow(1.1, 365.25 / 365) - 1, 1e-6);
  assert.equal(run('xirr([{date:"2026-01-01", montant:-1000}])'), null);
  assert.equal(run('xirr([{date:"2026-01-01", montant:-1000}, {date:"2026-01-10", montant:1010}])'), null); // < 30 jours
});

test('import CSV : montants et dates aux formats bancaires courants', () => {
  assert.equal(run('csvParseAmount("1 234,56")'), 1234.56);
  assert.equal(run('csvParseAmount("1 234,56 €")'), 1234.56);
  assert.equal(run('csvParseAmount("1.234,56")'), 1234.56);
  assert.equal(run('csvParseAmount("1,234.56")'), 1234.56);
  assert.equal(run('csvParseAmount("-12,30")'), -12.3);
  assert.equal(run('csvParseAmount("−12,30")'), -12.3);
  assert.equal(run('csvParseAmount("(45.00)")'), -45);
  assert.equal(run('csvParseAmount("abc")'), null);
  assert.equal(run('csvParseDate("31/12/2025")'), '2025-12-31');
  assert.equal(run('csvParseDate("01/02/26")'), '2026-02-01');
  assert.equal(run('csvParseDate("2025-02-30")'), null);
});

test('solde d\'un compte : à ce jour, à une date, virements entrants', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 100 }, { id: 'c2', label: 'Joint', soldeInitial: 0 }],
    budget: [
      { id: 'o1', date: '2026-11-01', type: 'revenu', montant: 0.1, compteId: 'c1' },
      { id: 'o2', date: '2026-11-02', type: 'revenu', montant: 0.2, compteId: 'c1' },
      { id: 'o3', date: '2026-11-15', type: 'depense', montant: 50.3, compteId: 'c1' },
      { id: 'o4', date: '2026-11-20', type: 'virement', montant: 20, compteId: 'c1', compteDestId: 'c2' },
      { id: 'o5', date: '2026-12-20', type: 'depense', montant: 999, compteId: 'c1' }, // future : pas encore comptée
    ],
  });
  assert.equal(run('getSoldeCompte("c1")'), 30);
  assert.equal(run('getSoldeCompte("c1", "2026-11-10")'), 100.3);
  assert.equal(run('getSoldeCompte("c2")'), 20);
  assert.equal(run('getTotalComptes()'), 50);
});

test('opérations récurrentes : jamais en avance, rattrapage des mois manqués, jour 31', () => {
  app.setState({
    recurrents: [{ id: 'rec_a', label: 'Loyer', type: 'depense', categ: 'Loyer / Logement', montant: 800, jour: 31, fromYear: 2026, fromMonth: 9 }],
  });
  run('syncRecurrents()');
  const dates = run('state.budget.map(b=>b.date).sort()');
  assert.deepEqual([...dates], ['2026-09-30', '2026-10-31', '2026-11-30']); // décembre : le 31 n'est pas encore échu
  run('syncRecurrents()');
  assert.equal(run('state.budget.length'), 3); // idempotent
});

test('budget mensuel : report de l\'excédent et du dépassement', () => {
  app.setState({
    budget: [
      { id: 'o1', date: '2026-10-05', type: 'depense', montant: 150, categ: 'Alimentation' },
      { id: 'o2', date: '2026-11-05', type: 'depense', montant: 250, categ: 'Alimentation' },
    ],
    budgetPlan: {
      groupes: [{ id: 'g1', nom: 'Courant', lignes: [
        { id: 'l1', nom: 'Courses', categs: ['Alimentation'], report: 'tout' },
        { id: 'l2', nom: 'Courses bis', categs: [], report: 'surplus' },
      ] }],
      alloc: { '2026-10': { l1: 200, l2: 0 } },
    },
  });
  run('planMemo = new Map()');
  const l1 = 'planLignes().find(l=>l.id==="l1")';
  assert.equal(run(`planDispo("2026-10", ${l1})`), 50);   // 200 − 150
  assert.equal(run(`planDispo("2026-11", ${l1})`), 0);    // 50 reporté + 200 − 250
  assert.equal(run(`planDispo("2026-12", ${l1})`), 200);
});

test('remboursement : réduit la dépense remboursée, pas compté en revenu, mais crédite le compte', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 0 }],
    budget: [
      { id: 'o1', date: '2026-11-03', type: 'revenu', montant: 2000, categ: 'Salaire', compteId: 'c1' },
      { id: 'o2', date: '2026-11-05', type: 'depense', montant: 100, categ: 'Santé', compteId: 'c1' },
      { id: 'o3', date: '2026-11-20', type: 'revenu', montant: 70, categ: 'Remboursement', rembourse: 'Santé', compteId: 'c1' },
    ],
  });
  assert.equal(run('getSoldeCompte("c1")'), 1970);
  const ops = run('getBudgetOps()');
  const rev = ops.filter(b => b.type === 'revenu').reduce((s, b) => s + b.montant, 0);
  const sante = ops.filter(b => b.type === 'depense' && b.categ === 'Santé').reduce((s, b) => s + b.montant, 0);
  assert.equal(rev, 2000);
  assert.equal(sante, 30);
  run('planMemo = new Map()');
  assert.equal(run('planDepensesMois("2026-11")["Santé"]'), 30);
});

test('rapprochement : écart entre solde calculé et solde de la banque à une date', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 500, rapprochements: [
      { id: 'r1', date: '2026-11-10', solde: 450 },
      { id: 'r2', date: '2026-11-30', solde: 400 },
    ] }],
    budget: [
      { id: 'o1', date: '2026-11-08', type: 'depense', montant: 50, compteId: 'c1' },
      { id: 'o2', date: '2026-11-25', type: 'depense', montant: 20, compteId: 'c1' },
    ],
  });
  const c = 'state.comptes[0]';
  assert.equal(run(`ecartRapprochement(${c}, ${c}.rapprochements[0]).ecart`), 0);
  const e = run(`ecartRapprochement(${c})`); // dernier relevé
  assert.equal(e.date, '2026-11-30');
  assert.equal(e.calcule, 430);
  assert.equal(e.ecart, 30); // une dépense de 30 € manque
  assert.equal(run('controlesRapprochement().length'), 1);
});

test('anomalies : catégorie au-dessus de sa moyenne et dépense isolée inhabituelle', () => {
  const budget = [];
  ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].forEach((ym, i) =>
    budget.push({ id: 'h' + i, date: ym + '-10', type: 'depense', montant: 100, categ: 'Alimentation' }));
  budget.push({ id: 'd1', date: '2026-12-02', type: 'depense', montant: 500, categ: 'Alimentation', label: 'Gros plein' });
  app.setState({ budget });
  const a = run('detectAnomalies()');
  assert.equal(a.length, 2);
  assert.ok(a.some(x => x.text.includes('supérieures de 400')));
  assert.ok(a.some(x => x.text.includes('Gros plein')));
});
