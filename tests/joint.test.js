// Compte joint : clé de répartition, bilan des contributions, part comptée dans le budget et le patrimoine (js/joint.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

const app = chargerApp('2026-12-20');
const run = code => app.run(code);
const cle = c => { app.ctx.__c = c; return run('calculerCleRepartition(__c)'); };

const comptes = (part=0.4, mouvements=[]) => [
  {id:'perso', label:'Courant', soldeInitial:1000},
  {id:'cj', label:'Joint', soldeInitial:0, joint:{partenaire:'Léa', part, cle:{mode:'manuel', pourcent:part*100}, mouvements}},
];
const bilan = (debut, fin) => { app.ctx.__a = [debut||null, fin||null]; return run("jointBilan(state.comptes.find(c=>c.id==='cj'), __a[0], __a[1])"); };

test('clé de répartition : parts égales, prorata des revenus, reste à vivre, pourcentage', () => {
  assert.equal(cle({mode:'egal'}).part, 0.5);
  assert.equal(cle({mode:'revenus', revMoi:2000, revAutre:3000}).part, 0.4);
  // Reste à vivre : (2000−1000) / ((2000−1000) + (3000−500)) = 1000 / 3500
  assert.equal(cle({mode:'reste', revMoi:2000, revAutre:3000, chargesMoi:1000, chargesAutre:500}).part, 0.2857);
  assert.equal(cle({mode:'manuel', pourcent:35}).part, 0.35);
  assert.equal(cle({mode:'revenus', revMoi:0, revAutre:0}).part, null);
  assert.equal(cle({mode:'manuel', pourcent:120}).part, null);
});

test('bilan : contributions de chacun et écart par rapport à la clé', () => {
  app.setState({comptes:comptes(0.4), budget:[
    {id:'v1', type:'virement', date:'2026-11-02', montant:800, compteId:'perso', compteDestId:'cj', label:'Ma part'},
    {id:'r1', type:'revenu', date:'2026-11-03', montant:1200, compteId:'cj', categ:'Virement reçu', label:'Léa'},
    {id:'d1', type:'depense', date:'2026-11-10', montant:1500, compteId:'cj', categ:'Loyer / Logement', label:'Loyer'},
    {id:'d2', type:'depense', date:'2026-11-15', montant:100, compteId:'perso', categ:'Alimentation', label:'Courses', partageJoint:'cj'},
  ]});
  const r = bilan();
  assert.equal(r.contribMoi, 900);          // 800 versés + 100 payés pour le couple
  assert.equal(r.contribAutre, 1200);       // « Virement reçu » sur le joint : versé par Léa
  assert.equal(r.depensesCommunes, 1600);
  assert.equal(r.ecart, 60);                // 900 − 40 % × 2100 : Léa vous doit 60 €
  // Après un remboursement de 60 € de Léa, les contributions respectent exactement la clé.
  run("state.comptes[1].joint.mouvements.push({id:'m1', type:'regul_recu', date:'2026-11-30', montant:60})");
  assert.equal(bilan().ecart, 0);
});

test('bilan : avances de l\'autre, revenus communs, retraits, opérations futures, période', () => {
  app.setState({comptes:comptes(0.5, [{id:'a1', type:'avance', date:'2026-12-01', montant:200, categ:'Restaurant'}]), budget:[
    {id:'v1', type:'virement', date:'2026-12-02', montant:1000, compteId:'perso', compteDestId:'cj'},
    {id:'v2', type:'virement', date:'2026-12-05', montant:100, compteId:'cj', compteDestId:'perso'},      // retrait vers votre compte
    {id:'r1', type:'revenu', date:'2026-12-06', montant:50, compteId:'cj', categ:'Remboursement', jointPar:'commun'},
    {id:'r2', type:'revenu', date:'2026-12-07', montant:700, compteId:'cj', categ:'Autre', jointPar:'autre'},
    {id:'r3', type:'revenu', date:'2026-12-28', montant:999, compteId:'cj', jointPar:'autre'},              // futur : ignoré
    {id:'v0', type:'virement', date:'2025-06-01', montant:300, compteId:'perso', compteDestId:'cj'},
  ]});
  const r = bilan('2026-01-01', '2026-12-31');
  assert.equal(r.contribMoi, 900);
  assert.equal(r.contribAutre, 900);        // 700 versés + 200 avancés
  assert.equal(r.revenusCommuns, 50);
  assert.equal(r.ecart, 0);
  assert.equal(bilan().contribMoi, 1200);   // depuis le début : + 300 de 2025
});

test('budget : seule votre part des opérations communes compte, les versements de l\'autre ne sont pas vos revenus', () => {
  app.setState({comptes:comptes(0.4, [{id:'a1', type:'avance', date:'2026-12-01', montant:100, categ:'Restaurant'}]), budget:[
    {id:'s', type:'revenu', date:'2026-12-01', montant:2000, compteId:'perso', categ:'Salaire'},
    {id:'r1', type:'revenu', date:'2026-12-03', montant:1200, compteId:'cj', categ:'Virement reçu'},
    {id:'d1', type:'depense', date:'2026-12-10', montant:1500, compteId:'cj', categ:'Loyer / Logement'},
    {id:'d2', type:'depense', date:'2026-12-11', montant:50, compteId:'perso', categ:'Alimentation', partageJoint:'cj'},
    {id:'g1', type:'revenu', date:'2026-12-12', montant:30, compteId:'perso', categ:'Remboursement', regulJoint:'cj'},
  ]});
  const ops = run('getBudgetOps()');
  const somme = t => ops.filter(b=>b.type===t).reduce((s,b)=>s+b.montant, 0);
  assert.equal(somme('revenu'), 2000);       // ni le versement de Léa, ni le remboursement entre vous
  assert.equal(somme('depense'), 600+20+40); // 40 % du loyer, des courses partagées et de l'avance de Léa
  assert.ok(ops.some(b=>b._jointAvance && b.categ==='Restaurant'));
  // L'opération stockée n'est pas modifiée.
  assert.equal(run("state.budget.find(b=>b.id==='d1').montant"), 1500);
});

test('patrimoine : votre part du solde du compte joint ; la somme des groupes reste égale au patrimoine net', () => {
  app.setState({comptes:comptes(0.4), budget:[
    {id:'v1', type:'virement', date:'2026-11-02', montant:500, compteId:'perso', compteDestId:'cj'},
    {id:'r1', type:'revenu', date:'2026-11-03', montant:500, compteId:'cj', jointPar:'autre'},
  ]});
  assert.equal(run("getSoldeCompte('cj')"), 1000);
  assert.equal(run('getTotalComptes()'), 500 + 400);  // compte perso 1000 − 500, plus 40 % du joint
  const somme = run('getSidebarAccountGroups().reduce((s,g)=>s+g.total, 0)');
  assert.equal(Math.round(somme*100)/100, run('getPatrimoineNet()'));
});

test('import : un compte joint valide passe la validation, une part hors de [0, 1] est refusée', () => {
  app.ctx.__d = {comptes:comptes(0.4, [{id:'a1', type:'avance', date:'2026-12-01', montant:20}]), budget:[
    {id:'r1', type:'revenu', date:'2026-12-03', montant:10, compteId:'cj', jointPar:'autre'}]};
  assert.equal(run('validateStateShape(__d)').length, 0);
  app.ctx.__d.comptes[1].joint.part = 1.5;
  assert.equal(run('validateStateShape(__d)').length, 1);
  app.ctx.__d.comptes[1].joint.part = 0.4;
  app.ctx.__d.budget[0].jointPar = 'voisin';
  assert.equal(run('validateStateShape(__d)').length, 1);
});
