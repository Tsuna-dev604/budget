// Tests de la récupération des cours (Alpha Vantage, js/market-data.js) avec des réponses simulées :
// symbole interrogé, valeurs écrites sur la position, erreurs et quota. Lancer : node --test tests/
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

const app = chargerApp('2026-12-08');
const run = code => app.run(code);

// Réponses simulées par symbole ; appels mémorisés dans __appels.
const REPONSES = {
  'DCAM.PAR': { 'Global Quote': { '01. symbol': 'DCAM.PAR', '05. price': '6.3080', '07. latest trading day': '2026-12-04' } },
  'AAPL': { 'Global Quote': { '01. symbol': 'AAPL', '05. price': '210.50', '07. latest trading day': '2026-12-07' } },
  'AUTRE.PAR': { 'Global Quote': { '01. symbol': 'AUTRE', '05. price': '99' } },
  'QUOTA.PAR': { Information: 'Our standard API rate limit is 25 requests per day.' },
  'ERR.PAR': { 'Error Message': 'Invalid API call.' },
};
function simulerApi() {
  app.ctx.__appels = [];
  app.ctx.fetch = async url => {
    const sym = new URL(url).searchParams.get('symbol');
    app.ctx.__appels.push(sym);
    return { ok: true, json: async () => REPONSES[sym] || { 'Global Quote': {} } };
  };
  app.ctx.__notes = [];
  run('notify = (m, err) => __notes.push({m, err: !!err}); attendreQuota = () => Promise.resolve(); renderAll = () => {}; resetCoursFormulaire();');
  app.ctx.localStorage.removeItem('priceCache_DCAM.PAR');
  app.ctx.localStorage.removeItem('priceCache_AAPL');
}
const position = (id, ticker, devise = 'EUR', quantite = 10) => ({
  id, compteId: 'p1', nom: 'Ligne ' + id, ticker, devise, ter: 0.2, cours: 5.9, coursDate: '01/11/2026', coursSource: 'Saisie manuelle',
  achats: [{ id: 'a' + id, date: '2026-01-02', quantite, prix: 5, frais: 0, fxFraisPct: 0 }], ventes: [], dividendes: [],
});
const etat = titres => ({ peaComptes: [{ id: 'p1', nom: 'PEA', type: 'PEA' }], peaTitres: titres, settings: { apiKeyAlpha: 'CLE', cacheTtlMin: 15 } });

test('symbole Alpha Vantage : suffixe Yahoo converti, Paris par défaut, USD sans suffixe', () => {
  assert.equal(run('avSymbole("DCAM.PAR","EUR")'), 'DCAM.PAR');
  assert.equal(run('avSymbole("DCAM","EUR")'), 'DCAM.PAR');
  assert.equal(run('avSymbole("DCAM.PA","EUR")'), 'DCAM.PAR');
  assert.equal(run('avSymbole(" dcam.par ","EUR")'), 'DCAM.PAR');
  assert.equal(run('avSymbole("AAPL","USD")'), 'AAPL');
  assert.equal(run('avSymbole("TSCO.L","GBP")'), 'TSCO.LON');
  assert.equal(run('avSymbole("BRK.B","USD")'), 'BRK.B');
});

for (const ticker of ['DCAM.PAR', 'DCAM', 'DCAM.PA', 'dcam.par']) {
  test(`DCAM (« ${ticker} ») : un seul appel, cours, date de séance et source écrits sur la position`, async () => {
    app.setState(etat([position('t1', ticker)]));
    simulerApi();
    await run('fetchPeaTitreCours("t1")');
    assert.deepEqual([...app.ctx.__appels], ['DCAM.PAR']);
    const t = run('state.peaTitres[0]');
    assert.equal(t.cours, 6.308);
    assert.equal(t.coursDate, '04/12/2026'); // séance cotée, pas la date de l'appel
    assert.equal(t.coursSource, 'Alpha Vantage (DCAM.PAR)');
    assert.equal(run('peaValeurEur(state.peaTitres[0])'), 10 * 6.308); // le cours sert bien à la valorisation
  });
}

test('deuxième appel servi par le cache, sans requête', async () => {
  app.setState(etat([position('t1', 'DCAM')]));
  simulerApi();
  await run('fetchPeaTitreCours("t1")');
  await run('fetchPeaTitreCours("t1")');
  assert.equal(app.ctx.__appels.length, 1);
  assert.equal(run('state.peaTitres[0].coursSource'), 'Alpha Vantage (DCAM.PAR, cache)');
  assert.equal(run('state.peaTitres[0].coursDate'), '04/12/2026');
});

test('réponse pour un autre symbole, quota ou erreur : la position n\'est pas modifiée', async () => {
  for (const [ticker, code] of [['AUTRE', 'symbole_different'], ['QUOTA', 'quota'], ['ERR', 'api_error'], ['INCONNU', 'not_found']]) {
    app.setState(etat([position('t1', ticker)]));
    simulerApi();
    await assert.rejects(run(`fetchStockPrice(${JSON.stringify(ticker)}, "EUR")`), { message: code });
    await run('fetchPeaTitreCours("t1")');
    const t = run('state.peaTitres[0]');
    assert.equal(t.cours, 5.9);
    assert.equal(t.coursSource, 'Saisie manuelle');
    assert.ok(app.ctx.__notes.at(-1).err);
  }
});

test('ligne en USD : interrogée sans suffixe, jamais en .PAR', async () => {
  app.setState(etat([position('t1', 'AAPL', 'USD')]));
  simulerApi();
  await run('fetchPeaTitreCours("t1")');
  assert.deepEqual([...app.ctx.__appels], ['AAPL']);
  assert.equal(run('state.peaTitres[0].cours'), 210.5);
});

test('fenêtre de saisie : date et source du cours récupéré conservées à l\'enregistrement', async () => {
  app.setState(etat([position('t1', 'DCAM')]));
  simulerApi();
  // Champs du formulaire simulés
  const champs = { ptTicker: 'DCAM', ptDevise: 'EUR', ptCours: '' };
  app.ctx.__champs = champs;
  run(`__origGet = document.getElementById; document.getElementById = id => (id in __champs)
      ? { get value() { return __champs[id]; }, set value(v) { __champs[id] = String(v); }, textContent: '', dataset: {}, style: {} } : __origGet(id);`);
  await run('fetchPeaTitreCoursForm()');
  assert.equal(champs.ptCours, '6.308');
  const meta = run('coursMetaFormulaire(parseFloat(__champs.ptCours), state.peaTitres[0])');
  assert.deepEqual({ ...meta }, { coursDate: '04/12/2026', coursSource: 'Alpha Vantage (DCAM.PAR)' });
  // Cours modifié à la main après la récupération : saisie manuelle datée du jour
  assert.equal(run('coursMetaFormulaire(6.5, state.peaTitres[0]).coursSource'), 'Saisie manuelle');
  // Cours inchangé : date et source d'origine conservées
  run('resetCoursFormulaire()');
  assert.equal(run('coursMetaFormulaire(5.9, state.peaTitres[0]).coursDate'), '01/11/2026');
  assert.equal(run('coursMetaFormulaire(null, state.peaTitres[0]).coursSource'), null);
  run('document.getElementById = __origGet');
});

test('actualiser tout : positions soldées ignorées, arrêt au quota, bilan des échecs', async () => {
  app.setState(etat([position('t1', 'DCAM'), position('t2', 'VENDU', 'EUR', 0), position('t3', 'QUOTA'), position('t4', 'AAPL', 'USD')]));
  simulerApi();
  const r = await run('refreshAllPeaCours()');
  assert.deepEqual([...app.ctx.__appels], ['DCAM.PAR', 'QUOTA.PAR']); // VENDU ignoré, AAPL non tenté après le quota
  assert.equal(r.ok, 1);
  assert.deepEqual([...r.echecs], ['QUOTA', 'AAPL']);
  assert.equal(run('state.peaTitres[0].cours'), 6.308);
  assert.equal(run('state.peaTitres[3].cours'), 5.9);
  const derniere = app.ctx.__notes.at(-1);
  assert.ok(derniere.err && /quota/.test(derniere.m));
});
