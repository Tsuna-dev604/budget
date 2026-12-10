// Projets : montant réservé sur un compte courant (js/projets.js).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

const app = chargerApp('2026-12-10');
const run = code => app.run(code);
const reserve = p => { app.ctx.__p = p; return run('getProjetReserve(__p)'); };
const base = {id:'p1', label:'Cadeau', compteId:'c1', cible:1000, echeance:'', mensuel:0, debut:'2026-12', mouvements:[], statut:'en_cours'};

test('mise de côté mensuelle : du mois de début au mois en cours inclus, jamais en avance', () => {
  assert.equal(reserve({...base, mensuel:200, debut:'2026-10'}).total, 600);   // oct., nov., déc.
  assert.equal(reserve({...base, mensuel:200, debut:'2027-01'}).total, 0);     // commence le mois prochain
});

test('mise de côté mensuelle : s\'arrête à la cible et à l\'échéance', () => {
  assert.equal(reserve({...base, mensuel:300, debut:'2026-08'}).total, 1000);  // 5 × 300 plafonné à 1000
  assert.equal(reserve({...base, mensuel:100, debut:'2026-08', echeance:'2026-09'}).total, 200);
});

test('mouvements ponctuels : ajouts et retraits, les mouvements futurs ne comptent pas encore', () => {
  const mvts = [
    {id:'m1', date:'2026-11-15', montant:300, note:'Prime'},
    {id:'m2', date:'2026-12-05', montant:-50, note:'Imprévu'},
    {id:'m3', date:'2026-12-20', montant:100, note:'À venir'},
  ];
  const r = reserve({...base, mensuel:200, debut:'2026-12', mouvements:mvts});
  assert.equal(r.ponctuel, 250);
  assert.equal(r.mensuel, 200);
  assert.equal(r.total, 450);
  // Le ponctuel peut dépasser la cible ; la part mensuelle des mois suivants tombe alors à 0.
  assert.equal(reserve({...base, mensuel:200, mouvements:[{id:'m', date:'2026-11-20', montant:1200}]}).total, 1200);
});

test('réservé par compte : seuls les projets en cours de ce compte', () => {
  app.setState({
    comptes:[{id:'c1', label:'Courant', soldeInitial:2000}, {id:'c2', label:'Joint', soldeInitial:500}],
    projets:[
      {...base, id:'a', mensuel:100, debut:'2026-11'},                        // 200
      {...base, id:'b', compteId:'c2', mensuel:50, debut:'2026-12'},          // 50 sur c2
      {...base, id:'c', mensuel:500, debut:'2026-01', statut:'realise'},      // réalisé : ne compte plus
    ],
  });
  assert.equal(run('getReserveProjetsCompte("c1")'), 200);
  assert.equal(run('getReserveProjetsCompte("c2")'), 50);
});

test('mois d\'atteinte au rythme actuel', () => {
  app.ctx.__p = {...base, mensuel:200};
  assert.equal(run('projetMoisAtteinte(__p, 200)'), '2027-04'); // reste 800 → 4 mois
  assert.equal(run('projetMoisAtteinte(__p, 1000)'), '2026-12');
  app.ctx.__p = {...base, mensuel:0};
  assert.equal(run('projetMoisAtteinte(__p, 200)'), null);
});

test('import : mouvements de projet invalides refusés', () => {
  app.ctx.__d = {projets:[{id:'p1', label:'x', cible:10, mouvements:[{id:'m1', date:'pas-une-date', montant:5}]}]};
  assert.ok(run('validateStateShape(__d)').length > 0);
  app.ctx.__d = {projets:[{id:'p1', label:'x', cible:10, mouvements:[{id:'m1', date:'2026-12-01', montant:5}]}]};
  assert.equal(run('validateStateShape(__d)').length, 0);
});

test('bug : un retrait fait après avoir atteint la cible n\'est plus effacé par la mise de côté mensuelle', () => {
  const p = {...base, mensuel:200, debut:'2026-06', mouvements:[{id:'m', date:'2026-12-05', montant:-300}]};
  assert.equal(reserve(p).total, 700);                       // cible atteinte en octobre, retrait de 300 en décembre
  // Le mois suivant complète à nouveau jusqu'à la cible (200 €/mois).
  const app2 = chargerApp('2027-01-15'); app2.ctx.__p = p;
  assert.equal(app2.run('getProjetReserve(__p)').total, 900);
});

test('bug : changer la mensualité ne réécrit pas les mois passés', () => {
  app.ctx.__p = {...base, cible:5000, mensuel:100, debut:'2026-07'};
  assert.equal(run('getProjetReserve(__p).total'), 600);          // juillet → décembre à 100 €
  run('appliquerNouvelleMensualite(__p, 300)');                    // à partir de décembre
  assert.equal(run('__p.mensuel'), 300);
  assert.equal(run('getProjetReserve(__p).total'), 800);           // 5 × 100 + 300
  assert.equal(run('JSON.stringify(__p.paliers)'), '[{"depuis":"2026-07","montant":100},{"depuis":"2026-12","montant":300}]');
  run('appliquerNouvelleMensualite(__p, 250)');                    // deuxième changement le même mois : remplace
  assert.equal(run('__p.paliers.length'), 2);
  assert.equal(run('getProjetReserve(__p).total'), 750);
  // Projet pas encore commencé : simple remplacement, sans historique.
  app.ctx.__q = {...base, mensuel:100, debut:'2027-02'};
  run('appliquerNouvelleMensualite(__q, 150)');
  assert.equal(run('__q.paliers'), undefined);
  assert.equal(run('__q.mensuel'), 150);
  // Montant réservé à la fin d'un mois passé (sert à la suggestion de la fenêtre).
  assert.equal(run('getProjetReserve(__p, "2026-11").total'), 500);
});

test('bug : « Libre » ne compte que les projets dont le compte existe', () => {
  app.setState({
    comptes:[{id:'c1', label:'A', soldeInitial:1000}],
    projets:[
      {...base, id:'a', mouvements:[{id:'m1', date:'2026-12-01', montant:200}]},
      {...base, id:'b', compteId:'supprime', mouvements:[{id:'m2', date:'2026-12-01', montant:400}]},
    ],
  });
  const textes = {};
  const doc = app.ctx.document, getById = doc.getElementById;
  doc.getElementById = id => { const el = getById(id); el.id = id; textes[id] = el; return el; };
  try { run('renderProjets()'); } finally { doc.getElementById = getById; }
  assert.equal(textes['pj-libre'].textContent, run('fmt(800)'));
  assert.match(textes['pj-libre-sub'].textContent, /1 projet sans compte/);
});

test('bug : import — champs de projet invalides refusés, données valides acceptées', () => {
  const erreurs = projet => { app.ctx.__d = {projets:[{id:'p1', label:'x', cible:10, ...projet}]}; return run('validateStateShape(__d)').length; };
  assert.ok(erreurs({debut:'n importe quoi'}) > 0);
  assert.ok(erreurs({echeance:'2026-13'}) > 0);
  assert.ok(erreurs({statut:42}) > 0);
  assert.ok(erreurs({mensuel:'abc'}) > 0);
  assert.ok(erreurs({paliers:[{depuis:'2026-01', montant:-5}]}) > 0);
  assert.equal(erreurs({debut:'2026-07', echeance:'', mensuel:100, statut:'en_cours', compteId:'c1',
    paliers:[{depuis:'2026-07', montant:100}]}), 0);
  // Un mois invalide ne fait plus planter l'affichage.
  assert.equal(run('fmtMoisAn("x")'), '—');
});
