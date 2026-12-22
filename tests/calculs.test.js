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
  // Format américain MM/JJ/AAAA (ex. 12/18/2026) : illisible en JJ/MM, lu en 'mdy', détecté automatiquement
  assert.equal(run('csvParseDate("12/18/2026")'), null);
  assert.equal(run('csvParseDate("12/18/2026", "mdy")'), '2026-12-18');
  assert.equal(run('csvParseDate("2026-12-18", "mdy")'), '2026-12-18');
  assert.equal(run('csvDetectDateFmt(["12/01/2026", "12/18/2026"])'), 'mdy');
  assert.equal(run('csvDetectDateFmt(["18/12/2026", "01/12/2026"])'), 'dmy');
  assert.equal(run('csvDetectDateFmt(["01/02/2026"])'), 'dmy');
  // Motif proposé pour une règle créée depuis une ligne de l'aperçu
  assert.equal(run(`csvSuggestMotif("PRELEVEMENT EUROPE", "PRELEVEMENT EUROPEEN 7806072453 DE: SFR ID: FR44ZZZ332801 MOTIF: SFR Prlvt")`), 'SFR');
  assert.equal(run(`csvSuggestMotif("CARTE X1234 05/12 CARREFOUR MARKET RENNES", "")`), 'CARREFOUR MARKET');
  assert.equal(run(`csvSuggestMotif("PRLV SEPA FREE MOBILE", "")`), 'FREE MOBILE');
  assert.equal(run(`csvSuggestMotif("VIR INST DE: JEAN DUPONT", "")`), 'JEAN DUPONT');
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

test('virements entre toutes les poches : compte courant, livret, compte-titres', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 1000 }],
    actifs: [
      { id: 'a1', label: 'Livret A', category: 'liquide', valeur: 5000 },
      { id: 'a2', label: 'LDDS', category: 'liquide', valeur: 0 },
    ],
    peaComptes: [{ id: 'p1', nom: 'PEA', type: 'PEA' }],
    budget: [
      { id: 'v1', date: '2026-11-01', type: 'virement', montant: 200, ...run('champsPoches("c:c1","a:a1")') },
      { id: 'v2', date: '2026-11-02', type: 'virement', montant: 300, ...run('champsPoches("a:a1","c:c1")') },
      { id: 'v3', date: '2026-11-03', type: 'virement', montant: 1000, ...run('champsPoches("a:a1","a:a2")') },
      { id: 'v4', date: '2026-11-04', type: 'virement', montant: 400, ...run('champsPoches("c:c1","p:p1")') },
      { id: 'v5', date: '2026-12-20', type: 'virement', montant: 50, ...run('champsPoches("c:c1","a:a2")') }, // futur
    ],
  });
  assert.equal(run('appliquerVirementsPoches()'), true);
  assert.equal(run('appliquerVirementsPoches()'), false); // idempotent
  assert.equal(run('getSoldeCompte("c1")'), 1000 - 200 + 300 - 400);
  assert.equal(run('state.actifs[0].valeur'), 5000 + 200 - 300 - 1000);
  assert.equal(run('state.actifs[1].valeur'), 1000); // le virement du 20/12 n'est pas encore passé
  run('viderCaissePea()');
  assert.equal(run('peaEspeces("p1")'), 400);
  assert.equal(run('peaVersements("p1")'), 400); // compte dans le plafond du PEA
  // Ni revenu ni dépense ; patrimoine net = avoirs de départ (1 000 € + 5 000 €) : l'argent a seulement changé de poche
  assert.equal(run('getBudgetOps().filter(b=>b.type!=="virement").length'), 0);
  assert.equal(run('centimes(getPatrimoineNet())'), 6000);
  assert.equal(run('estTransfert(state.budget[2])'), true);
  // Supprimer un virement appliqué défait son effet sur les livrets
  run('defaireVirementPoches(state.budget[2]); state.budget.splice(2,1)');
  assert.equal(run('state.actifs[0].valeur'), 4900);
  assert.equal(run('state.actifs[1].valeur'), 0);
});

test('virement récurrent vers un livret : généré au jour J puis appliqué au livret', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 0 }],
    actifs: [{ id: 'a1', label: 'Livret A', category: 'liquide', valeur: 0 }],
    recurrents: [{ id: 'rec_l', label: 'Épargne', type: 'virement', montant: 100, jour: 5, fromYear: 2026, fromMonth: 10,
      ...run('champsPoches("c:c1","a:a1")') }],
  });
  run('syncRecurrents(); appliquerVirementsPoches()');
  assert.equal(run("state.budget.length"), 2); // octobre et novembre ; le 5 décembre n'est pas encore passé
  assert.equal(run("getSoldeCompte(\"c1\")"), -200);
  assert.equal(run("state.actifs[0].valeur"), 200);
});

test('dépense « Épargne » (catégorie ou libellé) : hors des dépenses, mais le compte reste débité', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 1000 }],
    budget: [
      { id: 'r', type: 'revenu', categ: 'Salaire', label: 'Salaire', montant: 2000, date: '2026-12-01', compteId: 'c1' },
      { id: 'd', type: 'depense', categ: 'Alimentation', label: 'Courses', montant: 300, date: '2026-12-02', compteId: 'c1' },
      { id: 'e1', type: 'depense', categ: 'Épargne', label: 'Mise de côté', montant: 500, date: '2026-12-02', compteId: 'c1' },
      { id: 'e2', type: 'depense', categ: 'Autre', label: ' epargne ', montant: 100, date: '2026-12-02', compteId: 'c1' },
    ],
  });
  const m = JSON.parse(run('JSON.stringify(getEpargneMoisCourant())'));
  assert.equal(m.rev, 2000);
  assert.equal(m.dep, 300);
  assert.equal(m.solde, 1700);
  assert.equal(run('getDepensesMensuelles()'), 300);
  assert.equal(run('getSoldeCompte("c1")'), 1000 + 2000 - 300 - 500 - 100);
  assert.equal(run('estDepenseEpargne({type:"depense", categ:"Epargne"})'), true);
  assert.equal(run('estDepenseEpargne({type:"revenu", categ:"Épargne"})'), false);
});

test('À rembourser : catégories par défaut, réglage par catégorie, disposition qui remplace le taux d\'épargne', () => {
  app.setState({ categories: null });
  assert.equal(run('categARembourser("Alimentation")'), true);
  assert.equal(run('categARembourser("Restaurant")'), false);
  assert.equal(run('categARembourser("Loyer / Logement")'), false);
  app.setState({ categories: { depense: [{ nom: 'Restaurant', couleur: '#e74c3c', desc: '', rembourser: true }, { nom: 'Santé', couleur: '#16a34a', desc: '', rembourser: false }, { nom: 'Autre', couleur: '#95a5a6', desc: '' }] } });
  assert.equal(run('categARembourser("Restaurant")'), true);
  assert.equal(run('categARembourser("Santé")'), false);
  assert.equal(run('normaliserCategories([{nom:"A", couleur:"#000000", rembourser:false}], "depense")[0].rembourser'), false);
  // Disposition : défaut sans enregistrement, puis disposition enregistrée avant l'arrivée du bloc.
  const defs = '[{id:"rev",span:12},{id:"taux",span:12,hidden:true},{id:"remb",span:12,replaces:"taux"}]';
  const vis = code => JSON.parse(run(`JSON.stringify(${code}.map(b=>b.id+":"+b.visible))`));
  assert.deepEqual(vis(`normalizeLayoutList(undefined, ${defs}, false)`), ['rev:true', 'taux:false', 'remb:true']);
  assert.deepEqual(vis(`normalizeLayoutList([{id:"taux",visible:true},{id:"rev",visible:true}], ${defs}, false)`), ['taux:false', 'remb:true', 'rev:true']);
  assert.deepEqual(vis(`normalizeLayoutList([{id:"rev"},{id:"taux",visible:true},{id:"remb",visible:false}], ${defs}, false)`), ['rev:true', 'taux:true', 'remb:false']);
});

test('disposition : un ancien bloc découpé transmet sa place, sa largeur et sa visibilité aux blocs qui en sont issus', () => {
  const defs = '[{id:"lignes",span:8},{id:"a",span:4,splitFrom:"panneau"},{id:"b",span:4,splitFrom:"panneau"}]';
  const lire = saved => JSON.parse(run(`JSON.stringify(normalizeLayoutList(${saved}, ${defs}, true).map(b=>[b.id,b.visible,b.span,b.h].join(":")))`));
  assert.deepEqual(lire('undefined'), ['lignes:true:8:', 'a:true:4:', 'b:true:4:']);
  assert.deepEqual(lire('[{id:"panneau",visible:true,span:6,h:900},{id:"lignes",visible:true,span:6}]'), ['a:true:6:', 'b:true:6:', 'lignes:true:6:']);
  assert.deepEqual(lire('[{id:"lignes"},{id:"panneau",visible:false}]'), ['lignes:true:8:', 'a:false:4:', 'b:false:4:']);
  assert.deepEqual(lire('[{id:"b",visible:false},{id:"lignes"},{id:"a"}]'), ['b:false:4:', 'lignes:true:8:', 'a:true:4:']);
});

test('patrimoine brut : actifs et comptes sans retirer les dettes (= net + dettes)', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 2000 }],
    actifs: [{ id: 'a1', label: 'Livret A', category: 'liquide', valeur: 10000 }],
    passifs: [{ id: 'p1', label: 'Prêt auto', crd: 7000, mensualite: 300, taux: 4 }],
  });
  assert.equal(run('getPatrimoineBrut()'), 12000);
  assert.equal(run('getPatrimoineNet()'), 5000);
  assert.equal(run('getPatrimoineBrut() - getPatrimoineNet()'), run('getTotalPassifs()'));
});

test('livret exclu de l\'argent disponible : hors liquidités et mois couverts, toujours dans le patrimoine', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 2000 }],
    actifs: [{ id: 'a1', label: 'Livret A', category: 'liquide', valeur: 10000 },
             { id: 'a2', label: 'LDDS précaution', category: 'liquide', valeur: 6000, horsDispo: true }],
  });
  const liq = run('getLiquidity()');
  assert.equal(liq.liquid, 12000);
  assert.equal(liq.exclu, 6000);
  assert.equal(run('getPatrimoineNet()'), 18000);
  assert.equal(run('getAllocationClasses().groups.liquide'), 18000);
  run('setLivretDispo("a2", true)');
  assert.equal(run('getLiquidity().liquid'), 18000);
});

test('crédit : prélèvement automatique de la mensualité et échéancier', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 5000 }],
    passifs: [{ id: 'p1', label: 'Prêt auto', crd: 10000, mensualite: 500, taux: 6, jour: 5,
      lastAmortYm: '2026-09', compteId: 'c1', categPrelev: 'Transport', prelevYm: '2026-09', capitalInitial: 15000 }],
  });
  run('syncAmortissementCredits()');
  // « Aujourd'hui » = 3 décembre : octobre et novembre sont dus (le 5 décembre pas encore).
  const ops = JSON.parse(run('JSON.stringify(state.budget.filter(b=>b._creditId==="p1").map(b=>[b.date,b.montant,b.categ,b.type]))'));
  assert.deepEqual(ops, [['2026-10-05', 500, 'Transport', 'depense'], ['2026-11-05', 500, 'Transport', 'depense']]);
  let crd = 10000; for (let i = 0; i < 2; i++) crd -= 500 - crd * 0.005;
  assert.ok(Math.abs(run('state.passifs[0].crd') - crd) < 0.02);
  // Relancer ne recrée rien ; supprimer une opération ne la fait pas revenir.
  run('syncAmortissementCredits(); state.budget = state.budget.slice(1); syncAmortissementCredits()');
  assert.equal(run('state.budget.length'), 1);
  assert.equal(run('getSoldeCompte("c1")'), 4500);
  // Échéancier : commence à décembre, se termine, intérêts positifs ; avancement cohérent.
  const ech = run('creditEcheancier(state.passifs[0])');
  assert.equal(ech.mois[0].ym, '2026-12');
  assert.ok(ech.mois[ech.mois.length - 1].crd < 0.01 && ech.interets > 0);
  assert.ok(Math.abs(run('creditAvancement(state.passifs[0]).pct') - (15000 - crd) / 15000 * 100) < 0.01);
  // Mensualité trop faible : pas d'échéancier.
  assert.equal(run('creditEcheancier({crd:10000, mensualite:40, taux:6})'), null);
});

test('solde prévu : les mensualités de crédit prélevées automatiquement sont anticipées, sans double compte', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 3000 }],
    passifs: [{ id: 'p1', label: 'Prêt', crd: 5000, mensualite: 400, taux: 0, jour: 10, lastAmortYm: '2026-11', compteId: 'c1', prelevYm: '2026-11' }],
    settings: { prevVariables: false },
  });
  const mv = JSON.parse(run('JSON.stringify(getMouvementsFuturs("2027-01-31").filter(m=>m.compteId==="c1").map(m=>[m.date,m.delta]))'));
  assert.deepEqual(mv, [['2026-12-10', -400], ['2027-01-10', -400]]);
  // Échéance de décembre déjà générée (opération datée) : comptée une seule fois, pas anticipée en plus.
  run('state.budget.push({id:"x", type:"depense", montant:400, date:"2026-12-10", compteId:"c1", _creditId:"p1", _ym:"2026-12"})');
  assert.equal(run('getMouvementsFuturs("2027-01-31").filter(m=>m.compteId==="c1").reduce((s,m)=>s+m.delta,0)'), -800);
  // Et elle n'entre pas dans la moyenne des dépenses courantes.
  run('state.budget.push({id:"y", type:"depense", montant:400, date:"2026-11-10", compteId:"c1", _creditId:"p1", _ym:"2026-11"})');
  assert.equal(run('depensesVariablesMensuelles("c1")'), 0);
});

test('crédit : l\'assurance emprunteur est prélevée mais ne rembourse pas de capital', () => {
  app.setState({
    comptes: [{ id: 'c1', label: 'Courant', soldeInitial: 5000 }],
    passifs: [{ id: 'p1', label: 'Prêt', crd: 10000, mensualite: 530, assurance: 30, taux: 0, jour: 1,
      lastAmortYm: '2026-10', compteId: 'c1', prelevYm: '2026-10' }],
  });
  run('syncAmortissementCredits()');
  // Novembre et décembre : 2 × 500 € de capital ; 2 × 530 € prélevés.
  assert.equal(run('state.passifs[0].crd'), 9000);
  assert.equal(run('getSoldeCompte("c1")'), 5000 - 1060);
  const ech = run('creditEcheancier(state.passifs[0])');
  assert.equal(ech.mois.length, 18);
  assert.equal(ech.assurance, 18 * 30);
});
