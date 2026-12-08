// ═══════════════════════════════════════
//  Cours en temps réel (API Alpha Vantage) + cache local + saisie manuelle
// ═══════════════════════════════════════
function openApiSettingsModal() {
  document.getElementById('settApiKey').value = state.settings?.apiKeyAlpha || '';
  document.getElementById('settCacheTtl').value = state.settings?.cacheTtlMin || 15;
  openModal('modalApiSettings');
}
function saveApiSettings() {
  if (!state.settings) state.settings = {};
  state.settings.apiKeyAlpha = document.getElementById('settApiKey').value.trim();
  state.settings.cacheTtlMin = parseInt(document.getElementById('settCacheTtl').value)||15;
  closeModal('modalApiSettings');
  scheduleCloudSave();
  notify('Paramètres API enregistrés');
}

// ── Symbole Alpha Vantage ──
// Suffixes de place au format Yahoo / Reuters (ex. DCAM.PA, celui des fiches Amundi et de justETF) → format Alpha Vantage.
const AV_SUFFIXES = {PA:'PAR', L:'LON', DE:'DEX', TO:'TRT', V:'TRV', BO:'BSE', SS:'SHH', SZ:'SHZ'};
// Sans suffixe : place de Paris, sauf pour une ligne en USD (cotation américaine, sans suffixe chez Alpha Vantage).
// Pas de second essai sur un autre symbole : un homonyme d'une autre place renverrait un prix dans une autre devise.
function avSymbole(ticker, devise) {
  const t = String(ticker||'').trim().toUpperCase();
  if (!t) return '';
  const m = t.match(/^(.+)\.([A-Z]{1,5})$/);
  if (m) return AV_SUFFIXES[m[2]] ? `${m[1]}.${AV_SUFFIXES[m[2]]}` : t;
  return devise==='USD' ? t : t+'.PAR';
}

// Cache local (localStorage) pour limiter les appels API et respecter le rate-limiting du quota gratuit
function getCachedPrice(sym) {
  try {
    const raw = localStorage.getItem('priceCache_'+sym);
    if (!raw) return null;
    const data = JSON.parse(raw);
    const ttlMs = (state.settings?.cacheTtlMin||15)*60*1000;
    if (Date.now()-data.ts > ttlMs) return null;
    return data;
  } catch { return null; }
}
function setCachedPrice(sym, price, date) {
  try { localStorage.setItem('priceCache_'+sym, JSON.stringify({price, date:date||null, ts:Date.now()})); } catch {}
}

// Interroge Alpha Vantage GLOBAL_QUOTE. Retourne {price, date (AAAA-MM-JJ de la dernière séance), symbole, cached}
// ou lève une erreur dont le message est un code (voir messageErreurCours).
async function fetchStockPrice(ticker, devise) {
  const sym = avSymbole(ticker, devise);
  if (!sym) throw new Error('ticker_manquant');
  const cached = getCachedPrice(sym);
  if (cached) return {price: cached.price, date: cached.date||null, symbole: sym, cached: true};
  const apiKey = state.settings?.apiKeyAlpha;
  if (!apiKey) throw new Error('no_api_key');
  const url = `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(sym)}&apikey=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('http_error');
  const data = await res.json();
  // Quota dépassé (ou clé refusée) : signalé par « Note » ou « Information », pas par « Global Quote ».
  if (data?.Note || data?.Information) throw new Error('quota');
  if (data?.['Error Message']) throw new Error('api_error');
  const q = data?.['Global Quote'];
  const priceStr = q?.['05. price'];
  if (!priceStr) throw new Error('not_found');
  // Le prix doit être celui du symbole demandé, jamais celui d'un autre titre.
  if (q['01. symbol'] && String(q['01. symbol']).toUpperCase()!==sym) throw new Error('symbole_different');
  const price = parseFloat(priceStr);
  if (!(price>0)) throw new Error('parse_error');
  const jour = q['07. latest trading day'];
  const date = /^\d{4}-\d{2}-\d{2}$/.test(jour||'') ? jour : null;
  setCachedPrice(sym, price, date);
  return {price, date, symbole: sym, cached: false};
}

function messageErreurCours(e, ticker, devise) {
  const sym = avSymbole(ticker, devise);
  switch (e && e.message) {
    case 'ticker_manquant': return 'Aucun ticker renseigné — saisis le cours manuellement';
    case 'no_api_key': return 'Aucune clé API configurée (Outils › Clé API des cours) — saisis le cours manuellement';
    case 'quota': return 'Alpha Vantage refuse la requête (quota de 25 appels/jour ou 5/min atteint, ou clé refusée) — réessaie plus tard ou saisis le cours manuellement';
    case 'api_error': return `Appel refusé par Alpha Vantage pour « ${sym} » (clé ou symbole invalide)`;
    case 'not_found': return `« ${sym} » introuvable chez Alpha Vantage (format attendu : DCAM.PAR, AAPL pour une ligne en USD) — saisis le cours manuellement`;
    case 'symbole_different': return `Alpha Vantage a répondu pour un autre symbole que « ${sym} » — cours ignoré`;
    default: return `Échec de récupération du cours (${e && e.message}) — saisis-le manuellement`;
  }
}

// Champs de la position décrivant le cours : date de la séance cotée (et non de l'appel) et source.
function coursMeta(r) {
  return {
    coursDate: r.date ? new Date(r.date+'T00:00:00').toLocaleDateString('fr-FR') : new Date().toLocaleString('fr-FR'),
    coursSource: `Alpha Vantage (${r.symbole}${r.cached?', cache':''})`
  };
}
function appliquerCours(t, r) {
  Object.assign(t, {cours: r.price}, coursMeta(r));
}

async function fetchPeaTitreCours(id) {
  const t = state.peaTitres.find(x=>x.id===id);
  if (!t) return;
  if (!t.ticker) { notify('Aucun ticker renseigné pour cette ligne — modifie-la pour en ajouter un, ou saisis le cours manuellement',true); return; }
  try {
    const r = await fetchStockPrice(t.ticker, t.devise);
    appliquerCours(t, r);
    notify(`Cours ${t.nom} mis à jour : ${fmt(r.price)} (séance du ${t.coursDate})`);
    renderAll();
  } catch (e) {
    notify(messageErreurCours(e, t.ticker, t.devise), true);
  }
}

// Cours récupéré dans la fenêtre de saisie : sa date et sa source sont reprises à l'enregistrement.
let coursFormRecupere = null;
function resetCoursFormulaire() { coursFormRecupere = null; }
async function fetchPeaTitreCoursForm() {
  const ticker = document.getElementById('ptTicker').value.trim().toUpperCase();
  const devise = document.getElementById('ptDevise').value;
  if (!ticker) { notify('Renseigne un ticker pour utiliser la récupération automatique',true); return; }
  try {
    const r = await fetchStockPrice(ticker, devise);
    coursFormRecupere = {price: r.price, ...coursMeta(r)};
    document.getElementById('ptCours').value = r.price;
    document.getElementById('ptCoursMeta').textContent = `Cours récupéré : ${fmt(r.price)} · séance du ${coursFormRecupere.coursDate} · ${coursFormRecupere.coursSource}`;
    notify('Cours récupéré, pense à Enregistrer');
  } catch (e) {
    notify(messageErreurCours(e, ticker, devise), true);
  }
}
// Date et source à enregistrer avec le cours saisi dans la fenêtre (ancien = position modifiée, sinon null).
function coursMetaFormulaire(cours, ancien) {
  if (cours===null || cours===undefined) return {coursDate:null, coursSource:null};
  if (coursFormRecupere && coursFormRecupere.price===cours) return {coursDate:coursFormRecupere.coursDate, coursSource:coursFormRecupere.coursSource};
  if (ancien && ancien.cours===cours) return {coursDate:ancien.coursDate||null, coursSource:ancien.coursSource||null};
  return {coursDate:new Date().toLocaleString('fr-FR'), coursSource:'Saisie manuelle'};
}

// Pause entre deux appels réels (quota gratuit ~5 req/min => 12 s). Remplaçable dans les tests.
let attendreQuota = ms => new Promise(r=>setTimeout(r, ms));
// Actualise les cours des positions détenues, une par une ; s'arrête dès que le quota est atteint.
async function refreshAllPeaCours() {
  const lignes = state.peaTitres.filter(t=>t.ticker && peaQte(t)>0); // positions soldées : inutile de consommer le quota
  if (!lignes.length) { notify('Aucune position détenue avec ticker renseigné',true); return; }
  if (!state.settings?.apiKeyAlpha) { notify('Configure une clé API (Outils › Clé API des cours) pour actualiser automatiquement',true); return; }
  notify(`Actualisation de ${lignes.length} ligne(s)…`);
  let ok = 0, appelPrecedent = false, quota = false;
  const echecs = [];
  for (let i=0; i<lignes.length; i++) {
    const t = lignes[i];
    if (appelPrecedent && !getCachedPrice(avSymbole(t.ticker, t.devise))) await attendreQuota(12000);
    try {
      const r = await fetchStockPrice(t.ticker, t.devise);
      appliquerCours(t, r);
      ok++;
      appelPrecedent = !r.cached;
    } catch (e) {
      appelPrecedent = true;
      if (e.message==='quota') { quota = true; echecs.push(...lignes.slice(i).map(x=>x.ticker)); break; }
      echecs.push(`${t.ticker} (${e.message==='not_found'?'introuvable':e.message})`);
    }
  }
  renderAll();
  if (!echecs.length) notify(`Actualisation terminée : ${ok} cours mis à jour`);
  else notify(`${ok} cours mis à jour, ${echecs.length} en échec${quota?' (quota Alpha Vantage atteint)':''} : ${echecs.join(', ')}`, true);
  return {ok, echecs};
}
