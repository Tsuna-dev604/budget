// Tests des calculs de la page Investissements : frais courus, cascade, seuil de rentabilité, cap des 5 ans du PEA,
// répartition géographique. Lancer : node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

const app = chargerApp('2026-12-03');
const run = code => app.run(code);
const proche = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b} (tolérance ${tol})`);

const etat = () => ({
  peaComptes: [
    { id: 'p1', nom: 'PEA', type: 'PEA', courtagePct: 0.5, gardePct: 0.4 },
    { id: 'c1', nom: 'CTO', type: 'CTO', courtagePct: 0, gardePct: 0 },
  ],
  peaTitres: [
    { id: 't1', compteId: 'p1', nom: 'Amundi PEA Monde (MSCI World)', ticker: 'DCAM.PAR', devise: 'EUR', ter: 0.2, cours: 6,
      achats: [{ id: 'a1', date: '2024-01-01', quantite: 1000, prix: 5, frais: 10, fxFraisPct: 0 }],
      ventes: [{ id: 'v1', date: '2025-01-01', quantite: 500, prix: 5.5, frais: 5 }], dividendes: [] },
    { id: 't2', compteId: 'c1', nom: 'Apple', ticker: 'AAPL', devise: 'USD', ter: 0, cours: 200,
      achats: [{ id: 'a2', date: '2026-01-02', quantite: 10, prix: 180, frais: 1, fxFraisPct: 0.25, change: 0.9 }],
      ventes: [], dividendes: [{ id: 'd1', date: '2026-06-01', montant: 3 }] },
  ],
  settings: { devises: { taux: { USD: 0.9 } } },
});

test('droits de garde courus : taux × prix de revient détenu, coupés au 31 décembre', () => {
  app.setState(etat());
  const g = run('peaFraisCourus(state.peaTitres[0], 0.4)');
  // 2024 : 5000 € × 0,4 % sur 366 jours ; 2025 et 2026 : 2500 € (moitié vendue le 01/01/2025)
  proche(g.flux[0].montant, 5000 * 0.004 * 366 / 365.25, 1e-6);
  assert.equal(g.flux[0].date, '2024-12-31');
  assert.equal(g.flux[1].date, '2025-12-31');
  proche(g.flux[1].montant, 2500 * 0.004 * 365 / 365.25, 1e-6);
  assert.equal(g.flux[2].date, '2026-12-03'); // prorata de l'année en cours
  proche(g.total, g.flux.reduce((s, f) => s + f.montant, 0));
  assert.equal(run('peaFraisCourus(state.peaTitres[0], 0).total'), 0);
});

test('cascade : gain avant impôt = latent + réalisé + dividendes − garde', () => {
  app.setState(etat());
  const c = run('invCascade(state.peaTitres)');
  const rows = run('state.peaTitres.map(peaPositionRow)');
  const attendu = rows.reduce((s, r) => s + r.pv + r.realise + r.dividendes - r.gardeCumul, 0);
  proche(c.avantImpot, attendu, 1e-6);
  proche(c.net, c.avantImpot - c.impot, 1e-9);
  // Variation des cours = valeur + ventes brutes − achats bruts
  proche(c.marche, c.valeur + 500 * 5.5 + 0 - (1000 * 5 + 10 * 180 * 0.9), 1e-6);
  assert.ok(c.ter > 0, 'TER estimé pour l\'ETF');
  // Le TER n'est pas soustrait (déjà dans le cours)
  proche(c.avantImpot, c.marche - (c.courtage + c.change + c.ttf + c.fraisVentes + c.garde) + c.dividendes, 1e-9);
});

test('seuil de rentabilité : vendre au seuil rembourse tout ce qui a été payé', () => {
  app.setState(etat());
  const s = run('invSeuilRow(peaPositionRow(state.peaTitres[0]))');
  const r = s.r;
  const produit = r.quantite * s.seuilEur * (1 - s.sortiePct);
  proche(produit, r.investi + r.gardeCumul, 1e-6);
  proche(s.sortiePct, 0.005);
  assert.ok(s.ecart < 0, 'cours actuel (6) au-dessus du seuil');
});

test('PEA : cap des 5 ans depuis la date d\'ouverture, sinon depuis le premier achat', () => {
  app.setState(etat());
  let i = run('peaCinqAns(state.peaComptes[0])');
  assert.equal(i.estimee, true);
  assert.equal(i.dateCinqAns, '2029-01-01');
  assert.equal(i.atteint, false);
  run('state.peaComptes[0].dateOuverture = "2020-02-29"');
  i = run('peaCinqAns(state.peaComptes[0])');
  assert.equal(i.dateCinqAns, '2025-02-28');
  assert.equal(i.atteint, true);
  assert.equal(run('getCompteFiscalInfo(state.peaComptes[0]).rate'), 0.186);
  assert.equal(run('peaCinqAns(state.peaComptes[1])'), null); // CTO
});

test('TRI : les droits de garde sont une sortie d\'argent', () => {
  app.setState(etat());
  const avec = run('xirr(perfFlux([state.peaTitres[0]]))');
  run('state.peaComptes[0].gardePct = 0');
  const sans = run('xirr(perfFlux([state.peaTitres[0]]))');
  assert.ok(avec < sans);
});

test('géographie : poids d\'indice complets, reconnaissance des ETF et des actions', () => {
  app.setState(etat());
  for (const k of ['world', 'world_exus', 'acwi', 'em', 'em_imi', 'europe', 'es50', 'us', 'fr']) {
    const p = run(`geoPoidsIndice('${k}')`);
    proche(Object.values(p).reduce((s, v) => s + v, 0), 100, 1e-6);
  }
  assert.equal(run('geoRepartition(state.peaTitres[0]).cle'), 'world');        // nom « MSCI World »
  assert.equal(run('geoRepartition({nom:"Mon ETF", ticker:"CW8.PAR", ter:0.38}).cle'), 'world'); // ticker connu
  assert.equal(run('geoRepartition({nom:"Amundi PEA S&P 500 ESG", ticker:"", ter:0.15}).cle'), 'us');
  assert.equal(run('geoRepartition({nom:"iShares Core MSCI EM IMI", ticker:"", ter:0.18}).cle'), 'em_imi');
  assert.equal(run('geoRepartition({nom:"Amundi MSCI World ex USA", ter:0.15}).cle'), 'world_exus');
  assert.equal(run('geoRepartition({nom:"Amundi MSCI World ex USA", ter:0.15}).poids.US'), undefined);
  assert.equal(run('geoRepartition({nom:"Europcar", ticker:"EUCAR.PAR", devise:"EUR"}).poids.FR'), 100); // action, pas un indice
  assert.equal(run('geoRepartition({nom:"SAP", ticker:"SAP.DEX", devise:"EUR"}).poids.DE'), 100);
  assert.equal(run('geoRepartition(state.peaTitres[1]).poids.US'), 100);       // USD sans place
  assert.equal(run('geoRepartition({nom:"Fonds X", ticker:"ZZZ", ter:0.3}).mode'), 'inconnu');
  assert.equal(run('geoRepartition({nom:"Fonds X", ticker:"ZZZ", ter:0.3, geoAuto:{nom:"Xtrackers MSCI Japan UCITS ETF", type:"ETF"}}).cle'), 'jp');
  assert.equal(run('geoRepartition({nom:"Fonds X", geoChoix:"pays:IT"}).poids.IT'), 100);
  const e = run('geoExposition(state.peaTitres.map(peaPositionRow))');
  proche(e.pays.reduce((s, p) => s + p.eur, 0) + e.inconnu, e.total, 1e-6);
});

test('rendus Frais & gain net et carte : aucune erreur, y compris sans données', () => {
  run('globalThis.Chart = class { constructor(){ } destroy(){} static register(){} }');
  app.setState(etat());
  run('renderInvFrais(); renderInvGeo(); renderPeaComptesList(); renderPerformance();');
  run('invFraisScope = "c:p1"; renderInvCascade(); invFraisScope = "t:t2"; renderInvCascade();');
  app.setState({ peaComptes: [], peaTitres: [] });
  run('renderInvFrais(); renderInvGeo();');
});
