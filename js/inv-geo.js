// ═══════════════════════════════════════
//  INVESTISSEMENTS — exposition géographique (carte du monde)
//
//  Chaque ligne détenue est répartie entre pays, sans saisie :
//    1. choix manuel éventuel (t.geoChoix : 'idx:<clé>' ou 'pays:<ISO2>'), modifiable dans le tableau sous la carte ;
//    2. ETF / fonds : l'indice suivi est reconnu d'après le ticker (liste des ETF courants) ou le nom
//       (« MSCI World », « S&P 500 », « Stoxx Europe 600 »…), puis réparti selon les poids pays publiés
//       par le fournisseur d'indice (GEO_INDICES, datés) ;
//    3. action : pays de la place de cotation (suffixe du ticker, ex. MC.PAR → France ; AAPL en USD → États-Unis) ;
//    4. ligne non reconnue et clé Alpha Vantage configurée : recherche en ligne du nom et de la place de
//       cotation (SYMBOL_SEARCH), mémorisée sur la ligne (t.geoAuto) puis réanalysée par les règles 2 et 3.
//  Les poids des 5 premiers pays viennent des fiches officielles ; le reste de l'indice est réparti selon le
//  poids habituel de ses autres pays (approximation, indiquée dans l'interface).
//  La carte (chartjs-chart-geo + contours Natural Earth) n'est chargée qu'au premier affichage.
// ═══════════════════════════════════════
const ISO_NUM = {US:840,JP:392,GB:826,CA:124,FR:250,CH:756,DE:276,AU:36,NL:528,SE:752,DK:208,ES:724,IT:380,HK:344,SG:702,
  FI:246,BE:56,IL:376,NO:578,IE:372,NZ:554,AT:40,PT:620,TW:158,KR:410,CN:156,IN:356,BR:76,SA:682,ZA:710,MX:484,ID:360,
  TH:764,MY:458,AE:784,PL:616,QA:634,KW:414,TR:792,PH:608,GR:300,CL:152,PE:604,HU:348,CO:170,CZ:203,EG:818,LU:442};
const NUM_ISO = Object.fromEntries(Object.entries(ISO_NUM).map(([k,v])=>[String(v).padStart(3,'0'), k]));
const GEO_HORS_CARTE = new Set(['HK','SG']); // trop petits pour le fond de carte au 1/110 000 000 : listés seulement

// Régions affichées en résumé (le reste = marchés émergents)
const GEO_REGIONS = [
  {id:'nam', label:'Amérique du Nord', pays:['US','CA']},
  {id:'eur', label:'Europe', pays:['GB','FR','CH','DE','NL','SE','DK','ES','IT','FI','BE','NO','IE','AT','PT','LU']},
  {id:'jp',  label:'Japon', pays:['JP']},
  {id:'pac', label:'Pacifique développé', pays:['AU','HK','SG','NZ','IL']},
];

// Indices : 5 premiers pays d'après la fiche officielle (top) ; reste réparti au prorata de `autres`.
const GEO_INDICES = {
  world:  {label:'MSCI World', source:'Fiche MSCI World au 30/06/2026',
    top:{US:72.45, JP:5.69, GB:3.45, CA:3.34, FR:2.40},
    autres:{CH:2.3, DE:2.3, AU:1.6, NL:1.1, SE:.85, ES:.75, IT:.7, DK:.5, HK:.5, SG:.4, FI:.25, BE:.25, IL:.2, NO:.15, IE:.15, NZ:.05, AT:.05, PT:.04}},
  acwi:   {label:'MSCI ACWI / FTSE All-World', source:'Fiche MSCI ACWI au 30/06/2026',
    top:{US:63.63, JP:5.00, TW:3.33, GB:3.03, CA:2.93},
    autres:{CN:2.6, KR:2.3, FR:2.1, CH:2.0, DE:2.0, IN:1.6, AU:1.4, NL:.95, SE:.75, ES:.65, IT:.6, DK:.45, HK:.45, BR:.4, SG:.35, SA:.35, ZA:.35,
      MX:.2, FI:.2, BE:.2, IL:.2, AE:.15, NO:.12, IE:.12, ID:.1, TH:.1, MY:.1, PL:.1, QA:.07, KW:.07, TR:.05, GR:.05, PH:.04, CL:.04, NZ:.04, AT:.04, PT:.03}},
  em:     {label:'MSCI Emerging Markets', source:'Fiche MSCI Emerging Markets au 31/08/2026',
    top:{TW:27.44, KR:20.84, CN:20.62, IN:11.25, BR:3.94},
    autres:{SA:3.0, ZA:3.0, MX:1.8, AE:1.3, ID:1.1, MY:1.1, TH:1.0, PL:.9, QA:.75, KW:.75, TR:.55, GR:.55, PH:.45, CL:.45, PE:.3, HU:.25, CZ:.15, CO:.1, EG:.07}},
  em_imi: {label:'MSCI Emerging Markets IMI', source:'Fiche MSCI Emerging Markets IMI au 30/10/2026',
    top:{TW:28.72, KR:18.99, CN:18.67, IN:12.91, BR:3.80},
    autres:{SA:3.0, ZA:3.0, MX:1.8, AE:1.3, ID:1.1, MY:1.1, TH:1.0, PL:.9, QA:.75, KW:.75, TR:.55, GR:.55, PH:.45, CL:.45, PE:.3, HU:.25, CZ:.15, CO:.1, EG:.07}},
  europe: {label:'Europe (MSCI Europe, Stoxx Europe 600)', source:'Fiche MSCI Europe au 31/08/2026',
    top:{GB:22.38, FR:14.93, CH:14.29, DE:13.99, NL:8.79},
    autres:{SE:5.3, ES:4.8, IT:4.5, DK:3.3, FI:1.6, BE:1.5, NO:.9, IE:.8, AT:.3, PT:.3}},
  es50:   {label:'Zone euro (Euro Stoxx 50)', source:'Fiche STOXX Euro Stoxx 50 (2025)',
    top:{FR:35.9, DE:30.3, NL:13.3, ES:8.7, IT:8.5, FI:1.7, BE:1.6}, autres:{}},
  us:     {label:'États-Unis (S&P 500, Nasdaq-100, MSCI USA…)', source:'Indice d\'actions américaines', top:{US:100}, autres:{}},
};
// Indices d'un seul pays
[['fr','France (CAC 40, SBF 120…)','FR'],['de','Allemagne (DAX)','DE'],['gb','Royaume-Uni (FTSE 100)','GB'],['jp','Japon (Topix, Nikkei)','JP'],
 ['cn','Chine','CN'],['in','Inde','IN'],['kr','Corée du Sud','KR'],['tw','Taïwan','TW'],['br','Brésil','BR'],['ch','Suisse (SMI)','CH'],
 ['it','Italie (FTSE MIB)','IT'],['es','Espagne (IBEX 35)','ES'],['nl','Pays-Bas (AEX)','NL'],['ca','Canada','CA'],['au','Australie','AU']]
  .forEach(([k, label, iso])=>{ GEO_INDICES[k] = {label, source:'Indice d\'un seul pays', top:{[iso]:100}, autres:{}}; });

// Poids complets (somme 100) d'un indice
const geoPoidsCache = {};
function geoPoidsIndice(cle) {
  if (geoPoidsCache[cle]) return geoPoidsCache[cle];
  const idx = GEO_INDICES[cle];
  if (!idx) return null;
  const poids = {...idx.top};
  const reste = 100 - Object.values(idx.top).reduce((s,v)=>s+v, 0);
  const sommeAutres = Object.values(idx.autres).reduce((s,v)=>s+v, 0);
  if (reste>0.001 && sommeAutres>0) Object.entries(idx.autres).forEach(([p, v])=>{ poids[p] = (poids[p]||0) + reste*v/sommeAutres; });
  return (geoPoidsCache[cle] = poids);
}

// MSCI World ex USA : poids du MSCI World sans les États-Unis, renormalisés
GEO_INDICES.world_exus = {label:'MSCI World ex USA', source:'Fiche MSCI World au 30/06/2026, sans les États-Unis (renormalisé)', top:{},
  autres:Object.fromEntries(Object.entries(geoPoidsIndice('world')).filter(([p])=>p!=='US'))};

// ETF courants (ticker sans place de cotation) → indice
const GEO_TICKERS = {
  world: ['CW8','MWRD','EWLD','WPEA','DCAM','IWDA','SWDA','EUNL','IWRD','XDWD','URTH','SPPW','LCWD'],
  acwi:  ['VWCE','VWRL','VWRA','SSAC','IUSQ','ACWI','VT'],
  us:    ['ESE','PE500','PSP5','PUST','PANX','CSPX','SXR8','VUSA','VUAA','SPY','VOO','IVV','QQQ','EQQQ','CNDX'],
  em:    ['PAEEM','AEEM','EEM','VWO','IEMG'],
  em_imi:['EIMI','EMIM'],
  europe:['MEUD','ETZ','EXSA','IMEU','PCEU'],
  es50:  ['C50','MSE','EXW1','CSX5','SX5S'],
  fr:    ['C40','CAC'],
};
const GEO_TICKER_INDICE = Object.fromEntries(Object.entries(GEO_TICKERS).flatMap(([k, l])=>l.map(t=>[t, k])));

// Place de cotation (suffixe du ticker, formats Alpha Vantage et Yahoo) → pays
const GEO_PLACES = {PAR:'FR',PA:'FR',FRK:'DE',DEX:'DE',DE:'DE',F:'DE',ETR:'DE',XETRA:'DE',AMS:'NL',AS:'NL',MIL:'IT',MI:'IT',
  MC:'ES',MAD:'ES',BME:'ES',BRU:'BE',BR:'BE',LIS:'PT',LS:'PT',LON:'GB',L:'GB',LSE:'GB',SWX:'CH',SW:'CH',VX:'CH',
  STO:'SE',ST:'SE',CPH:'DK',CO:'DK',HEL:'FI',HE:'FI',OSL:'NO',OL:'NO',TRT:'CA',TO:'CA',TSX:'CA',V:'CA',TYO:'JP',T:'JP',
  HKG:'HK',HK:'HK',AX:'AU',ASX:'AU',BSE:'IN',NSE:'IN',BO:'IN',NS:'IN',SHH:'CN',SHZ:'CN',SS:'CN',SZ:'CN',KS:'KR',KQ:'KR',
  TW:'TW',SA:'BR',IR:'IE'};
const GEO_DEVISE_PAYS = {USD:'US', GBP:'GB', CHF:'CH', JPY:'JP', CAD:'CA'};
// Région renvoyée par Alpha Vantage (SYMBOL_SEARCH) → pays
const GEO_REGIONS_AV = [[/united states/i,'US'],[/paris|france/i,'FR'],[/frankfurt|xetra|germany/i,'DE'],[/amsterdam|netherlands/i,'NL'],
  [/united kingdom|london/i,'GB'],[/toronto|canada/i,'CA'],[/india|bombay/i,'IN'],[/brazil|sao pa/i,'BR'],[/shanghai|shenzhen|china/i,'CN'],
  [/tokyo|japan/i,'JP'],[/hong kong/i,'HK'],[/milan|italy/i,'IT'],[/madrid|spain/i,'ES'],[/brussels|belgium/i,'BE'],[/switzerland|swiss/i,'CH'],
  [/sweden|stockholm/i,'SE'],[/australia/i,'AU'],[/korea/i,'KR'],[/taiwan/i,'TW']];

const geoNorm = s => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
const GEO_FONDS = /\b(etf|ucits|tracker|fonds|fund|sicav|fcp|amundi|ishares|lyxor|vanguard|spdr|xtrackers|invesco|bnp paribas easy|ossiam|wisdomtree|hsbc msci|msci|stoxx|s ?& ?p|nasdaq|ftse|topix|nikkei|russell|acwi|cac ?40|dax|indice|index)\b/;
// Ordre important : du plus précis au plus large
const GEO_MOTS = [
  [/world ex[- ]?(usa|us)\b|monde hors etats[- ]unis/, 'world_exus'],
  [/\bacwi\b|all[- ]?world|all country|ftse global all cap/, 'acwi'],
  [/emerg|\bem imi\b|\bmsci em\b|pays emergents/, 'em'],
  [/s ?& ?p ?500|\bsp ?500\b|nasdaq|msci usa|\busa\b|\bus equity|etats[- ]unis|russell|dow jones|amerique du nord/, 'us'],
  [/euro ?stoxx ?50|\bemu\b|zone euro|eurozone/, 'es50'],
  [/\bworld\b|\bmonde\b|\bmondial/, 'world'],
  [/stoxx (europe )?600|msci europe|\beurope\b|europeen/, 'europe'],
  [/cac ?40|sbf ?120|cac (mid|small)|\bfrance\b/, 'fr'],
  [/\bdax\b|allemagne|germany/, 'de'], [/ftse 100|royaume[- ]uni|\buk\b/, 'gb'], [/japan|japon|topix|nikkei/, 'jp'],
  [/china|chine/, 'cn'], [/\bindia\b|\binde\b/, 'in'], [/korea|coree/, 'kr'], [/taiwan/, 'tw'], [/brazil|bresil/, 'br'],
  [/\bsmi\b|suisse|switzerland/, 'ch'], [/ftse mib|italie|italy/, 'it'], [/\bibex\b|espagne|spain/, 'es'], [/\baex\b|pays-bas/, 'nl'],
  [/canada|\btsx\b/, 'ca'], [/australi|\basx\b/, 'au'],
];
function geoIndiceDepuisNom(nom) {
  const n = geoNorm(nom);
  for (const [re, cle] of GEO_MOTS) if (re.test(n)) return cle==='em' && /\bimi\b/.test(n) ? 'em_imi' : cle;
  return null;
}

// Répartition d'une ligne : {poids:{ISO2:%}, label, source, mode:'indice'|'pays'|'manuel'|'inconnu', cle}
function geoRepartition(t) {
  const choix = t.geoChoix || '';
  if (choix.startsWith('idx:') && GEO_INDICES[choix.slice(4)]) {
    const cle = choix.slice(4);
    return {mode:'manuel', cle, poids:geoPoidsIndice(cle), label:GEO_INDICES[cle].label, source:GEO_INDICES[cle].source+' · choisi manuellement'};
  }
  if (choix.startsWith('pays:')) {
    const p = choix.slice(5);
    return {mode:'manuel', poids:{[p]:100}, label:geoNomPays(p), source:'Choisi manuellement'};
  }
  const ticker = String(t.ticker||'').toUpperCase().trim();
  const [base, suffixe] = ticker.includes('.') ? [ticker.slice(0, ticker.lastIndexOf('.')), ticker.slice(ticker.lastIndexOf('.')+1)] : [ticker, ''];
  const auto = t.geoAuto || null;
  const indice = cle => ({mode:'indice', cle, poids:geoPoidsIndice(cle), label:GEO_INDICES[cle].label, source:GEO_INDICES[cle].source});
  // 2. ETF / fonds
  if (GEO_TICKER_INDICE[base]) { const r = indice(GEO_TICKER_INDICE[base]); r.via = `ticker ${base}`; return r; }
  const estFonds = (t.ter||0)>0 || GEO_FONDS.test(geoNorm(t.nom)) || (auto && (/etf|fund/i.test(auto.type||'') || GEO_FONDS.test(geoNorm(auto.nom))));
  if (estFonds) {
    const cle = geoIndiceDepuisNom(t.nom) || (auto ? geoIndiceDepuisNom(auto.nom) : null);
    if (cle) { const r = indice(cle); r.via = geoIndiceDepuisNom(t.nom) ? 'nom de la ligne' : `nom trouvé en ligne : « ${auto.nom} »`; return r; }
    return {mode:'inconnu', fonds:true, poids:null, label:'Fonds non reconnu', source:auto ? `Trouvé en ligne : « ${auto.nom} », indice non reconnu` : 'Indice suivi non reconnu d\'après le nom ou le ticker'};
  }
  // 1bis. code ISIN saisi comme ticker : pays d'immatriculation de la société
  if (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(ticker) && ISO_NUM[ticker.slice(0,2)]) {
    return {mode:'pays', poids:{[ticker.slice(0,2)]:100}, label:geoNomPays(ticker.slice(0,2)), source:'Code ISIN'};
  }
  // 3. action : place de cotation
  if (suffixe && GEO_PLACES[suffixe]) return {mode:'pays', poids:{[GEO_PLACES[suffixe]]:100}, label:geoNomPays(GEO_PLACES[suffixe]), source:`Place de cotation (.${suffixe})`};
  if (auto && auto.region) {
    const m = GEO_REGIONS_AV.find(([re])=>re.test(auto.region));
    if (m) return {mode:'pays', poids:{[m[1]]:100}, label:geoNomPays(m[1]), source:`Trouvé en ligne : cotée ${auto.region}`};
  }
  if (GEO_DEVISE_PAYS[t.devise]) { const p = GEO_DEVISE_PAYS[t.devise]; return {mode:'pays', poids:{[p]:100}, label:geoNomPays(p), source:`Cotée en ${t.devise}`}; }
  if (ticker && (!t.devise || t.devise==='EUR')) return {mode:'pays', poids:{FR:100}, label:geoNomPays('FR'), source:'Ticker sans place : Euronext Paris supposé (comme pour les cours)'};
  return {mode:'inconnu', poids:null, label:'Non reconnue', source:'Ni ticker ni indice reconnu'};
}

let geoNoms = null;
function geoNomPays(iso) {
  try { if (!geoNoms) geoNoms = new Intl.DisplayNames(['fr'], {type:'region'}); return geoNoms.of(iso) || iso; } catch { return iso; }
}

// Exposition du portefeuille : euros par pays, détail par ligne, part non localisée.
function geoExposition(rows) {
  const parPays = {}, inconnues = [];
  let total = 0;
  rows.forEach(r=>{
    if (!(r.valeur>0)) return;
    total += r.valeur;
    const rep = geoRepartition(r.t);
    if (!rep.poids) { inconnues.push({r, rep}); return; }
    Object.entries(rep.poids).forEach(([p, pct])=>{
      const eur = r.valeur*pct/100;
      if (!parPays[p]) parPays[p] = {eur:0, lignes:[]};
      parPays[p].eur += eur;
      parPays[p].lignes.push({nom:r.t.nom, eur});
    });
  });
  const pays = Object.entries(parPays).map(([iso, v])=>({iso, eur:v.eur, pct: total>0 ? v.eur/total*100 : 0, lignes:v.lignes.sort((a,b)=>b.eur-a.eur)}))
    .sort((a,b)=>b.eur-a.eur);
  const inconnu = inconnues.reduce((s,x)=>s+x.r.valeur, 0);
  return {pays, inconnues, inconnu, total};
}

// ── Recherche en ligne (Alpha Vantage SYMBOL_SEARCH), une fois par ligne, résultat mémorisé ──
let geoRechercheEnCours = false;
const geoDejaCherche = new Set(); // dans cette session, même en cas d'échec (quota)
async function geoCompleterEnLigne() {
  const cle = state.settings?.apiKeyAlpha;
  if (!cle || geoRechercheEnCours) return;
  const aChercher = (state.peaTitres||[]).filter(t=>t.ticker && !t.geoAuto && !t.geoChoix && !geoDejaCherche.has(t.id)
    && peaQte(t)>0 && geoRepartition(t).mode==='inconnu').slice(0, 5);
  if (!aChercher.length) return;
  geoRechercheEnCours = true;
  renderInvGeoStatut(`Recherche en ligne de ${aChercher.length} ligne${aChercher.length>1?'s':''} non reconnue${aChercher.length>1?'s':''}…`);
  let trouve = false;
  try {
    for (let i=0; i<aChercher.length; i++) {
      const t = aChercher[i];
      geoDejaCherche.add(t.id);
      const mot = String(t.ticker).toUpperCase().split('.')[0];
      try {
        const res = await fetch(`https://www.alphavantage.co/query?function=SYMBOL_SEARCH&keywords=${encodeURIComponent(mot)}&apikey=${encodeURIComponent(cle)}`);
        const data = await res.json();
        if (data?.Note || data?.Information) break; // quota atteint : on réessaiera à la prochaine session
        const m = (data?.bestMatches||[]).find(x=>String(x['1. symbol']||'').toUpperCase().split('.')[0]===mot) || (data?.bestMatches||[])[0];
        if (m) { t.geoAuto = {nom:m['2. name']||'', type:m['3. type']||'', region:m['4. region']||'', date:today()}; trouve = true; }
      } catch { /* réseau : ligne laissée « non reconnue » */ }
      if (i < aChercher.length-1) await new Promise(r=>setTimeout(r, 12000)); // quota gratuit : ~5 requêtes/min
    }
  } finally {
    geoRechercheEnCours = false;
    if (trouve) scheduleCloudSave();
    renderInvGeo();
  }
}

// ── Chargement différé de la carte ──
let geoLibPromise = null;
function geoChargerLib() {
  if (typeof ChartGeo!=='undefined' && window.WORLD_TOPO) return Promise.resolve(true);
  if (geoLibPromise) return geoLibPromise;
  const charger = src => new Promise((ok, ko)=>{ const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ko; document.head.appendChild(s); });
  geoLibPromise = Promise.all([charger('vendor/chartjs-chart-geo-4.3.6.umd.min.js'), charger('vendor/world-countries-110m.js')])
    .then(()=>{
      if (typeof ChartGeo==='undefined' || !window.WORLD_TOPO) return false;
      Chart.register(ChartGeo.ChoroplethController, ChartGeo.GeoFeature, ChartGeo.ColorScale, ChartGeo.ColorLogarithmicScale, ChartGeo.ProjectionScale);
      return true;
    })
    .catch(()=>{ geoLibPromise = null; return false; });
  return geoLibPromise;
}

// ═══════════════════════════════════════
//  RENDU
// ═══════════════════════════════════════
let chartInvGeo = null, geoPaysSel = null, geoFeatures = null, geoExpoCourante = null;

function renderInvGeoStatut(txt) {
  const el = document.getElementById('invGeoStatut');
  if (el) el.textContent = txt || '';
}
function setGeoChoix(id, v) {
  const t = (state.peaTitres||[]).find(x=>x.id===id);
  if (!t) return;
  if (v) t.geoChoix = v; else delete t.geoChoix;
  scheduleCloudSave();
  renderInvGeo();
}
function selectGeoPays(iso) { geoPaysSel = geoPaysSel===iso ? null : iso; renderInvGeoDetail(); }

function geoCouleur(alpha) {
  const c = cssVar('--gold', '#5b8def').trim();
  let r=91, g=141, b=239;
  const hex = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  const rgb = c.match(/rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)/i);
  if (hex) { const h = hex[1].length===3 ? hex[1].split('').map(x=>x+x).join('') : hex[1]; r = parseInt(h.slice(0,2),16); g = parseInt(h.slice(2,4),16); b = parseInt(h.slice(4,6),16); }
  else if (rgb) { r = +rgb[1]; g = +rgb[2]; b = +rgb[3]; }
  return `rgba(${r},${g},${b},${alpha})`;
}

function renderInvGeo() {
  const wrap = document.getElementById('invGeoContent');
  if (!wrap) return;
  const rows = (state.peaTitres||[]).map(peaPositionRow).filter(r=>r.quantite>0 && r.valeur>0);
  if (!rows.length) {
    if (chartInvGeo) { chartInvGeo.destroy(); chartInvGeo = null; }
    wrap.innerHTML = `<div class="empty-state"><div class="empty-state-icon">${ic('map-pin')}</div><div class="empty-state-title">Aucune position</div><div class="empty-state-text">La carte se remplit d'elle-même à partir de vos lignes : indice suivi par chaque ETF, pays de cotation de chaque action.</div></div>`;
    return;
  }
  const expo = geoExposition(rows);
  geoExpoCourante = expo;
  const regions = GEO_REGIONS.map(g=>({label:g.label, eur:expo.pays.filter(p=>g.pays.includes(p.iso)).reduce((s,p)=>s+p.eur,0)}));
  const connus = new Set(GEO_REGIONS.flatMap(g=>g.pays));
  regions.push({label:'Marchés émergents', eur:expo.pays.filter(p=>!connus.has(p.iso)).reduce((s,p)=>s+p.eur,0)});
  if (expo.inconnu>0) regions.push({label:'Non localisé', eur:expo.inconnu, inconnu:true});
  const pctTot = v => expo.total>0 ? v/expo.total*100 : 0;
  const maxPct = expo.pays.length ? expo.pays[0].pct : 1;
  const listePays = expo.pays.slice(0, 12).map(p=>`
    <button type="button" class="geo-row${geoPaysSel===p.iso?' active':''}" data-onclick="selectGeoPays('${p.iso}')">
      <span class="geo-row-name">${esc(geoNomPays(p.iso))}${GEO_HORS_CARTE.has(p.iso)?' <span style="color:var(--text3);font-size:10px">(hors carte)</span>':''}</span>
      <span class="geo-row-bar"><span style="width:${Math.max(2, p.pct/maxPct*100)}%"></span></span>
      <span class="geo-row-val">${fmtPct(p.pct, 1)}</span>
    </button>`).join('');
  const autres = expo.pays.slice(12);
  const autresPct = autres.reduce((s,p)=>s+p.pct,0);

  // Tableau de transparence : comment chaque ligne est répartie (et choix manuel possible)
  const optionsIndices = Object.entries(GEO_INDICES).map(([k, v])=>`<option value="idx:${k}">${esc(v.label)}</option>`).join('');
  const paysChoix = ['FR','US','DE','NL','GB','CH','IT','ES','BE','JP','CA','CN','IN','KR','TW','BR','DK','SE','FI','NO','IE','AU','PT','AT','LU'];
  const optionsPays = paysChoix.map(p=>({p, n:geoNomPays(p)})).sort((a,b)=>a.n.localeCompare(b.n,'fr')).map(x=>`<option value="pays:${x.p}">${esc(x.n)}</option>`).join('');
  const lignes = rows.sort((a,b)=>b.valeur-a.valeur).map(r=>{
    const rep = geoRepartition(r.t);
    const sel = (r.t.geoChoix||'');
    const select = `<select data-onchange="setGeoChoix('${r.t.id}', this.value)" style="max-width:230px;font-size:12px;padding:4px 6px">
        <option value="">Automatique</option>
        <optgroup label="ETF / fonds : indice suivi">${optionsIndices}</optgroup>
        <optgroup label="Action : pays">${optionsPays}</optgroup>
      </select>`.replace(`value="${sel}"`, `value="${sel}" selected`);
    return `<tr>
      <td class="highlight">${esc(r.t.nom)}<div style="font-family:var(--font-mono);font-size:9px;color:var(--text3)">${r.t.ticker?esc(r.t.ticker)+' · ':''}${fmt(r.valeur,0)} · ${fmtPct(pctTot(r.valeur),1)}</div></td>
      <td>${rep.mode==='inconnu'?`<span class="badge badge-red">${esc(rep.label)}</span>`:esc(rep.label)}</td>
      <td style="font-size:11px;color:var(--text3)">${esc(rep.source)}${rep.via?` · reconnu par ${esc(rep.via)}`:''}</td>
      <td>${select}</td>
    </tr>`;
  }).join('');

  const nbInconnues = expo.inconnues.length;
  const sansCle = !state.settings?.apiKeyAlpha;
  wrap.innerHTML = `
    <div class="geo-regions">${regions.map(g=>`<div class="mini-stat"><div class="mini-stat-label">${esc(g.label)}</div><div class="mini-stat-val"${g.inconnu?' style="color:var(--red)"':''}>${fmtPct(pctTot(g.eur),1)}</div><div class="mini-stat-sub">${fmt(g.eur,0)}</div></div>`).join('')}</div>
    <div class="geo-grid">
      <div class="geo-map-wrap"><canvas id="chartInvGeo"></canvas><div id="invGeoMapMsg" class="geo-map-msg">Chargement de la carte…</div>
        <div class="geo-zoom" id="invGeoZoom" hidden><button type="button" data-onclick="geoZoomBouton(1.6)" title="Zoomer" aria-label="Zoomer">+</button><button type="button" data-onclick="geoZoomBouton(0.625)" title="Dézoomer" aria-label="Dézoomer">−</button><button type="button" data-onclick="geoZoomReset()" title="Vue entière (double-clic)" aria-label="Vue entière">⤢</button></div></div>
      <div>
        <div class="geo-list">${listePays}${autres.length?`<div class="geo-row" style="cursor:default"><span class="geo-row-name" style="color:var(--text3)">${autres.length} autres pays</span><span class="geo-row-bar"></span><span class="geo-row-val">${fmtPct(autresPct,1)}</span></div>`:''}</div>
        <div id="invGeoDetail"></div>
      </div>
    </div>
    <div id="invGeoStatut" class="form-hint" style="margin-top:8px"></div>
    ${nbInconnues?`<p class="form-hint" style="color:var(--red);margin-top:4px">${nbInconnues} ligne${nbInconnues>1?'s':''} non localisée${nbInconnues>1?'s':''} (${fmtPct(pctTot(expo.inconnu),1)} du portefeuille)${sansCle?' : ajoutez une clé Alpha Vantage (⋯ Outils › Clé API des cours) pour une recherche automatique en ligne, ou choisissez l\'indice dans le tableau ci-dessous.':' : choisissez l\'indice ou le pays dans le tableau ci-dessous.'}</p>`:''}
    <details class="geo-details" style="margin-top:10px">
      <summary>Comment chaque ligne est répartie</summary>
      <div class="table-wrap" style="margin-top:8px"><table>
        <thead><tr><th>Ligne</th><th>Répartition utilisée</th><th>Source</th><th>Choix</th></tr></thead>
        <tbody>${lignes}</tbody></table></div>
      <p class="form-hint" style="margin-top:8px">ETF : poids pays de l'indice suivi, d'après la fiche officielle du fournisseur (date indiquée) pour les 5 premiers pays ; le reste de l'indice est réparti selon le poids habituel de ses autres pays (approximation). Action : pays de sa place de cotation principale. Les poids d'un indice bougent avec les marchés : c'est une photographie, pas un relevé exact de vos fonds.</p>
    </details>`;
  renderInvGeoDetail();
  geoDessinerCarte(expo);
  geoCompleterEnLigne();
}

function renderInvGeoDetail() {
  const el = document.getElementById('invGeoDetail');
  const expo = geoExpoCourante;
  if (!el || !expo) return;
  document.querySelectorAll('#invGeoContent .geo-row[data-onclick]').forEach(row=>row.classList.toggle('active', row.getAttribute('data-onclick')===`selectGeoPays('${geoPaysSel}')`));
  const p = geoPaysSel && expo.pays.find(x=>x.iso===geoPaysSel);
  if (!p) { el.innerHTML = '<p class="form-hint" style="margin-top:10px">Cliquez sur un pays (carte ou liste) pour voir les lignes qui vous y exposent.</p>'; return; }
  el.innerHTML = `<div class="geo-detail">
    <div style="display:flex;justify-content:space-between;align-items:baseline"><strong>${esc(geoNomPays(p.iso))}</strong><span style="font-family:var(--font-mono)">${fmt(p.eur)} · ${fmtPct(p.pct,1)}</span></div>
    ${p.lignes.map(l=>`<div class="alloc-row" style="padding:5px 0"><span style="font-size:12px">${esc(l.nom)}</span><span style="font-family:var(--font-mono);font-size:12px">${fmt(l.eur)}</span></div>`).join('')}
  </div>`;
}

function geoDessinerCarte(expo) {
  const canvas = document.getElementById('chartInvGeo');
  const msg = document.getElementById('invGeoMapMsg');
  if (!canvas) return;
  geoChargerLib().then(ok=>{
    // Le DOM a pu être redessiné pendant le chargement : on vérifie que le canvas est toujours là.
    if (!canvas.isConnected) return;
    if (!ok) { if (msg) msg.textContent = 'Carte indisponible (fichiers non chargés). La répartition par pays reste lisible à droite.'; return; }
    if (msg) msg.style.display = 'none';
    if (chartInvGeo) { chartInvGeo.destroy(); chartInvGeo = null; }
    if (!geoFeatures) geoFeatures = ChartGeo.topojson.feature(WORLD_TOPO, WORLD_TOPO.objects.countries).features.filter(f=>f.id!=='010'); // sans l'Antarctique
    const parIso = Object.fromEntries(expo.pays.map(p=>[p.iso, p]));
    const valeurs = geoFeatures.map(f=>{ const iso = NUM_ISO[f.id]; const p = iso && parIso[iso]; return p ? p.pct : null; });
    const cText3 = cssVar('--text3','#8b93a8');
    const mn = Math.min(...valeurs.filter(v=>v>0)), mx = Math.max(...valeurs.filter(v=>v>0));
    chartInvGeo = new Chart(canvas.getContext('2d'), {
      type:'choropleth',
      data:{labels:geoFeatures.map(f=>NUM_ISO[f.id] ? geoNomPays(NUM_ISO[f.id]) : (f.properties?.name||'')),
        datasets:[{label:'Exposition', data:geoFeatures.map((f,i)=>({feature:f, value:valeurs[i]})),
          // Cadrage sur les pays affichés (et non sur le globe entier, Antarctique compris) : carte centrée.
          outline:geoFeatures,
          borderColor:cssVar('--border','rgba(127,127,127,.25)'), borderWidth:0.5,
          hoverBorderColor:cssVar('--text','#fff'), hoverBorderWidth:1.2}]},
      options:{responsive:true, maintainAspectRatio:false, showOutline:false, showGraticule:false,
        plugins:{legend:{display:false}, tooltip:{filter:ctx=>ctx.raw && ctx.raw.value>0, callbacks:{
          title:items=>{ const f = geoFeatures[items[0]?.dataIndex]; if (!f) return ''; const iso = NUM_ISO[f.id]; return iso ? geoNomPays(iso) : (f.properties?.name||''); },
          label:ctx=>{ const iso = NUM_ISO[ctx.raw.feature.id]; const p = parIso[iso]; return p ? ` ${fmtPct(p.pct,1)} · ${fmt(p.eur,0)}` : ''; },
          afterLabel:ctx=>{ const p = parIso[NUM_ISO[ctx.raw.feature.id]]; return p ? p.lignes.slice(0,4).map(l=>`  ${l.nom} : ${fmt(l.eur,0)}`).join('\n') : ''; },
        }}},
        scales:{
          projection:{axis:'x', projection:'equalEarth', projectionScale:1, projectionOffset:[0,0]},
          color:{axis:'x', type: mx/mn>20 ? 'colorLogarithmic' : 'color',
            interpolate:v=>geoCouleur(0.18 + 0.82*v), missing:cssVar('--bg4','rgba(127,127,127,.12)'),
            legend:{position:'bottom-left', align:'right', length:140, width:8, margin:6},
            ticks:{color:cText3, font:{family:'DM Mono', size:9}, callback:v=>fmtPct(+v, v<0.1?2:v<1?1:0), maxTicksLimit:4}},
        },
        onClick:(evt, elems)=>{
          if (geoZoomEtat.aGlisse || !elems.length) return;
          const iso = NUM_ISO[geoFeatures[elems[0].index]?.id];
          if (iso && parIso[iso]) selectGeoPays(iso);
        },
        onHover:(evt, elems)=>{ if (evt.native?.target) evt.native.target.style.cursor = elems.length && valeurs[elems[0].index]>0 ? 'pointer' : 'default'; },
      }
    });
    const zoomUi = document.getElementById('invGeoZoom');
    if (zoomUi) zoomUi.hidden = false;
    geoZoomBrancher(canvas);
  });
}

// ═══════════════════════════════════════
//  ZOOM / DÉPLACEMENT DE LA CARTE
// ═══════════════════════════════════════
// Molette ou boutons pour zoomer, glisser pour se déplacer, double-clic pour revenir à la vue entière.
// On agit sur projectionScale / projectionOffset de l'échelle de projection : pas de dépendance supplémentaire.
const GEO_ZOOM_MAX = 8;
const geoZoomEtat = { aGlisse: false };

function geoZoomOptions() {
  return chartInvGeo && chartInvGeo.options.scales.projection;
}

// Applique un zoom de facteur k centré sur le point (px, py) du canvas (par défaut : centre de la carte).
function geoZoomAppliquer(k, px, py) {
  const o = geoZoomOptions();
  if (!o) return;
  const zActuel = o.projectionScale || 1;
  const zNouveau = Math.min(GEO_ZOOM_MAX, Math.max(1, zActuel * k));
  if (zNouveau === zActuel) return;
  k = zNouveau / zActuel;
  const a = chartInvGeo.chartArea;
  if (px == null) { px = (a.left + a.right) / 2; py = (a.top + a.bottom) / 2; }
  // Le point sous le curseur reste fixe : T' = P - k·(P - T), et seul le décalage change.
  const [tx, ty] = chartInvGeo.scales.projection.projection.translate();
  o.projectionScale = zNouveau;
  o.projectionOffset = zNouveau === 1 ? [0, 0] : [o.projectionOffset[0] + (px - tx) * (1 - k), o.projectionOffset[1] + (py - ty) * (1 - k)];
  geoZoomMettreAJour();
}

function geoZoomBouton(k) { geoZoomAppliquer(k); }

function geoZoomReset() {
  const o = geoZoomOptions();
  if (!o) return;
  o.projectionScale = 1; o.projectionOffset = [0, 0];
  geoZoomMettreAJour();
}

// Redessine, puis empêche la carte de sortir du cadre (elle couvre toujours la zone visible quand elle est plus grande).
function geoZoomMettreAJour() {
  chartInvGeo.update('none');
  const o = geoZoomOptions(), sc = chartInvGeo.scales.projection, a = chartInvGeo.chartArea;
  if (!sc?.geoPath || !geoFeatures) return;
  const [[x0, y0], [x1, y1]] = sc.geoPath.bounds({ type:'FeatureCollection', features:geoFeatures });
  const corr = (min, max, debut, fin) => (max - min) <= (fin - debut)
    ? (debut + fin) / 2 - (min + max) / 2          // plus petite que le cadre : centrée
    : min > debut ? debut - min : max < fin ? fin - max : 0;  // plus grande : pas de bord vide
  const dx = corr(x0, x1, a.left, a.right), dy = corr(y0, y1, a.top, a.bottom);
  if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
    o.projectionOffset = [o.projectionOffset[0] + dx, o.projectionOffset[1] + dy];
    chartInvGeo.update('none');
  }
  const ui = document.getElementById('invGeoZoom');
  if (ui) ui.classList.toggle('zoome', o.projectionScale > 1);
  // Zoomée, la carte capte le glissé au doigt ; sinon le doigt fait défiler la page.
  chartInvGeo.canvas.style.touchAction = o.projectionScale > 1 ? 'none' : '';
}

function geoZoomBrancher(canvas) {
  if (canvas.dataset.zoomBranche) return;
  canvas.dataset.zoomBranche = '1';
  const pos = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener('wheel', e => {
    const o = geoZoomOptions();
    if (!o) return;
    // Vue entière + molette vers le bas : on laisse la page défiler normalement.
    if (e.deltaY > 0 && (o.projectionScale || 1) <= 1) return;
    e.preventDefault();
    const [x, y] = pos(e);
    geoZoomAppliquer(Math.exp(-e.deltaY * 0.0015), x, y);
  }, { passive:false });
  canvas.addEventListener('dblclick', e => { e.preventDefault(); geoZoomReset(); });
  let glisse = null;
  canvas.addEventListener('pointerdown', e => {
    const o = geoZoomOptions();
    if (!o || (o.projectionScale || 1) <= 1 || e.button !== 0) return;
    glisse = { x:e.clientX, y:e.clientY, off:[...o.projectionOffset], id:e.pointerId };
    geoZoomEtat.aGlisse = false;
  });
  canvas.addEventListener('pointermove', e => {
    if (!glisse || e.pointerId !== glisse.id) return;
    const dx = e.clientX - glisse.x, dy = e.clientY - glisse.y;
    if (!geoZoomEtat.aGlisse && Math.hypot(dx, dy) < 4) return; // un simple clic reste un clic
    if (!geoZoomEtat.aGlisse) { geoZoomEtat.aGlisse = true; canvas.setPointerCapture(e.pointerId); canvas.style.cursor = 'grabbing'; }
    geoZoomOptions().projectionOffset = [glisse.off[0] + dx, glisse.off[1] + dy];
    geoZoomMettreAJour();
  });
  const fin = e => {
    if (!glisse || e.pointerId !== glisse.id) return;
    glisse = null; canvas.style.cursor = '';
    // Le clic qui suit un glissement ne doit pas sélectionner de pays.
    setTimeout(() => { geoZoomEtat.aGlisse = false; }, 0);
  };
  canvas.addEventListener('pointerup', fin);
  canvas.addEventListener('pointercancel', fin);
}
