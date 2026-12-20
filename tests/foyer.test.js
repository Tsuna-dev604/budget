// Tests du foyer (js/foyer.js) : patrimoine par personne, compte joint commun, virements entre membres,
// revenus et dépenses par personne, filtre des opérations, validation des données.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

const app = chargerApp('2026-12-20');
const run = code => app.run(code);
const proche = (a, b, tol = 0.01) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

// Foyer : moi, Thomas (conjoint), Léa (enfant). Comptes de chacun + compte joint, livret de Léa, maison commune à crédit.
const foyer = (extra = {}) => ({
  foyer: { membres: [
    { id: 'thomas', prenom: 'Thomas', role: 'conjoint' },
    { id: 'lea', prenom: 'Léa', role: 'enfant', naissance: '2014-03-10' },
  ] },
  comptes: [
    { id: 'cMoi', label: 'Mon compte', soldeInitial: 3000 },
    { id: 'cTho', label: 'Compte Thomas', soldeInitial: 2000, titulaire: 'thomas' },
    { id: 'cJoint', label: 'Joint', soldeInitial: 1000, titulaire: 'commun', joint: { partenaire: 'Thomas', part: 0.5, cle: { mode: 'egal' }, mouvements: [] } },
  ],
  actifs: [
    { id: 'laMoi', label: 'Livret A', category: 'liquide', valeur: 10000 },
    { id: 'laLea', label: 'Livret A Léa', category: 'liquide', valeur: 1500, titulaire: 'lea' },
  ],
  immoBiens: [{ id: 'maison', label: 'Maison', valeur: 300000, acquisition: 280000, creditCRD: 200000, creditMens: 1000, tauxCredit: 2, titulaire: 'commun' }],
  budget: [
    { id: 'o1', date: '2026-12-01', type: 'revenu', montant: 2500, categ: 'Salaire', label: 'Salaire', compteId: 'cMoi' },
    { id: 'o2', date: '2026-12-01', type: 'revenu', montant: 2800, categ: 'Salaire', label: 'Salaire', compteId: 'cTho' },
    { id: 'o3', date: '2026-12-05', type: 'depense', montant: 300, categ: 'Courses', label: 'Courses', compteId: 'cJoint' },
    { id: 'o4', date: '2026-12-03', type: 'virement', montant: 800, categ: 'Virement interne', label: 'Pot commun', compteId: 'cMoi', compteDestId: 'cJoint' },
    { id: 'o5', date: '2026-12-04', type: 'virement', montant: 50, categ: 'Épargne', label: 'Livret Léa', compteId: 'cMoi', actifDestId: 'laLea', _actifFait: true },
  ],
  ...extra,
});

test('patrimoine par personne : la somme retombe exactement sur le patrimoine net', () => {
  app.setState(foyer());
  run("syncActifsFromBiens(); syncBiensFromPassifs()");
  const b = run('foyerBilan()');
  proche(b.total, run('getPatrimoineNet()'));
  proche(b.lignes.lea.net, 1500);
  proche(b.lignes.thomas.comptes, 4800);
  // Maison commune : valeur et crédit (qui suit le bien) sur la ligne « commun ».
  proche(b.lignes.commun.immo, 300000);
  proche(b.lignes.commun.dettes, -200000);
});

test('compte joint « commun » compté à 100 % ; sans ce titulaire, votre seule part', () => {
  app.setState(foyer());
  const solde = run('getSoldeCompte("cJoint")');
  proche(solde, 1000 - 300 + 800);
  proche(run('soldeComptePatrimoine(state.comptes[2])'), solde);
  // Dépense du joint : comptée en entier dans le budget du foyer.
  proche(run('getBudgetOps().find(b=>b.id==="o3").montant'), 300);
  run('delete state.comptes[2].titulaire');
  proche(run('soldeComptePatrimoine(state.comptes[2])'), solde * 0.5);
  proche(run('getBudgetOps().find(b=>b.id==="o3").montant'), 150);
});

test('revenus et dépenses du mois par titulaire du compte', () => {
  app.setState(foyer());
  const f = run('foyerFlux("2026-12")');
  proche(f.moi.revenus, 2500);
  proche(f.thomas.revenus, 2800);
  proche(f.commun.depenses, 300);
});

test('argent entre vous : virements entre comptes et livrets de membres différents', () => {
  app.setState(foyer());
  const tr = run('foyerTransferts("2026-12")');
  assert.deepEqual(tr.map(p => [p.de, p.vers, p.montant]), [['moi', 'commun', 800], ['moi', 'lea', 50]]);
  proche(run('foyerVersementsLivrets("lea", "2026")'), 50);
});

test('filtre des opérations par personne et âge des enfants', () => {
  app.setState(foyer());
  assert.equal(run('state.budget.filter(b=>opDePersonne(b,"thomas")).map(b=>b.id).join()'), 'o2');
  assert.equal(run('state.budget.filter(b=>opDePersonne(b,"commun")).map(b=>b.id).join()'), 'o3,o4');
  assert.equal(run('ageAu("2014-03-10", "2026-12-20")'), 12);
  assert.equal(run('ageAu("2014-12-21", "2026-12-20")'), 11);
});

test('retirer un membre rend ses comptes au titulaire principal', () => {
  app.setState(foyer());
  run(`(() => { document.getElementById = () => ({ value: 'thomas', style:{} }); })()`);
  run(`window.confirm = () => true; (() => {
    const id = 'thomas', siens = state.comptes.filter(o=>o.titulaire===id);
    siens.forEach(o=>{ delete o.titulaire; }); state.foyer.membres = state.foyer.membres.filter(m=>m.id!==id);
  })()`);
  assert.equal(run('titulaireDe(state.comptes[1])'), 'moi');
  assert.equal(run('foyerMembres().map(m=>m.id).join()'), 'moi,lea');
});

test('validation : foyer et titulaires valides acceptés, valeurs piégées refusées', () => {
  app.setState({});
  const d = foyer();
  assert.equal(run(`validateStateShape(${JSON.stringify(d)}).length`), 0);
  d.comptes[0].titulaire = "x');alert(1)//";
  assert.ok(run(`validateStateShape(${JSON.stringify(d)}).length`) > 0);
  const d2 = foyer(); d2.foyer.membres[0].role = 'roi';
  assert.ok(run(`validateStateShape(${JSON.stringify(d2)}).length`) > 0);
});

test('historique : l\'instantané du jour enregistre le patrimoine net de chaque personne', () => {
  app.setState(foyer());
  run('syncActifsFromBiens(); syncBiensFromPassifs()');
  const fn = run(`Object.keys(globalThis).find(k=>typeof globalThis[k]==='function' && /patrimoineHistory/.test(String(globalThis[k])) && /parTitulaire/.test(String(globalThis[k])))`);
  assert.ok(fn, 'fonction d\'instantané introuvable');
  run(`${fn}()`);
  const pt = run('state.patrimoineHistory[state.patrimoineHistory.length-1]');
  const somme = Object.values(pt.parTitulaire).reduce((s, v) => s + v, 0);
  assert.ok(Math.abs(somme - pt.net) < 0.05, `${somme} ≠ ${pt.net}`);
  assert.equal(pt.parTitulaire.lea, 1500);
});
