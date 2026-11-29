// ═══════════════════════════════════════
//  DEVISES — conversion en euros des titres cotés dans une autre devise (USD, GBP…)
//
//  Avant : le cours d'une action Apple en dollars était additionné tel quel au patrimoine en euros.
//  Désormais :
//    - taux courant (valeur du jour) : taux de référence BCE, récupéré via l'API publique Frankfurter
//      (api.frankfurter.dev, gratuite, sans clé, CORS ouvert), au plus une fois par jour ; ou saisi à la main ;
//    - taux figé à l'achat et à la vente (a.change / v.change, en € pour 1 unité de devise) : le prix de
//      revient et la plus-value réalisée en euros intègrent l'effet de change réel. Pour les achats déjà
//      saisis sans taux, le taux courant sert d'approximation (signalé dans l'interface).
//  Stockage : state.settings.fx = {USD:{eur:0.9127, date:'2026-11-27', source:'BCE'|'manuel'}}.
//  Les courtages, dividendes et frais restent saisis en euros (comme sur les relevés des courtiers français).
// ═══════════════════════════════════════
const DEVISES = {EUR:'Euro', USD:'Dollar américain', GBP:'Livre sterling', CHF:'Franc suisse', JPY:'Yen', CAD:'Dollar canadien'};
const FX_API = 'https://api.frankfurter.dev/v1';
const estDeviseConnue = d => Object.prototype.hasOwnProperty.call(DEVISES, d);
const fxSettings = () => (state.settings && state.settings.fx && typeof state.settings.fx==='object') ? state.settings.fx : {};

// € pour 1 unité de devise ; null si inconnu.
function tauxEur(devise) {
  if (!devise || devise==='EUR') return 1;
  const r = fxSettings()[devise];
  return r && r.eur > 0 ? r.eur : null;
}
// Devises étrangères réellement utilisées par les positions.
function devisesUtilisees() {
  return [...new Set((state.peaTitres||[]).map(t=>t.devise).filter(d=>d && d!=='EUR' && estDeviseConnue(d)))];
}
// Montant en devise → euros. Taux inconnu : montant inchangé (la position est signalée « taux manquant »).
function versEur(montant, devise, tauxFige) {
  if (!devise || devise==='EUR') return montant;
  const t = tauxFige>0 ? tauxFige : tauxEur(devise);
  return t ? montant*t : montant;
}
function fmtDevise(v, devise, dec=2) {
  if (!devise || devise==='EUR' || !estDeviseConnue(devise)) return fmt(v, dec);
  if (v===undefined||v===null||isNaN(v)) return '—';
  if (amountsHidden) return MONTANT_MASQUE.replace('€', devise);
  return new Intl.NumberFormat('fr-FR',{style:'currency',currency:devise,minimumFractionDigits:dec,maximumFractionDigits:dec}).format(v);
}

// ── Récupération des taux BCE ──
let fxFetchEnCours = null, fxDernierEssai = 0;
async function majTauxBCE(force=false) {
  const devises = force ? Object.keys(DEVISES).filter(d=>d!=='EUR') : devisesUtilisees();
  if (!devises.length) return false;
  const aujourdHui = today(), fx = fxSettings();
  // Taux à jour (récupéré aujourd'hui) ou saisi à la main : on ne redemande pas, sauf demande explicite.
  const aRafraichir = devises.filter(d=>force || !fx[d] || (fx[d].source!=='manuel' && fx[d].maj!==aujourdHui));
  if (!aRafraichir.length) return false;
  if (fxFetchEnCours) return fxFetchEnCours;
  if (!force && Date.now() - fxDernierEssai < 10*60*1000) return false; // pas de rafale en cas d'échec réseau
  fxDernierEssai = Date.now();
  fxFetchEnCours = (async ()=>{
    try {
      const res = await fetch(`${FX_API}/latest?from=EUR&to=${encodeURIComponent(aRafraichir.join(','))}`);
      if (!res.ok) throw new Error('http_'+res.status);
      const data = await res.json();
      if (!data || !data.rates) throw new Error('format');
      if (!state.settings) state.settings = {};
      const cible = state.settings.fx = {...fxSettings()};
      Object.entries(data.rates).forEach(([d, r])=>{
        if (!(r>0) || !estDeviseConnue(d)) return;
        if (!force && cible[d] && cible[d].source==='manuel') return;
        cible[d] = {eur: Math.round(1/r*1e6)/1e6, date: data.date || aujourdHui, maj: aujourdHui, source:'BCE'};
      });
      return true;
    } catch (e) {
      console.warn('Taux de change BCE indisponibles :', e);
      if (force) notify('Taux BCE indisponibles pour le moment — saisissez le taux à la main', true);
      return false;
    } finally {
      fxFetchEnCours = null;
    }
  })();
  const ok = await fxFetchEnCours;
  if (ok && typeof renderAll==='function' && document.body.classList.contains('authed')) renderAll();
  return ok;
}
// Taux BCE d'une date passée (formulaire d'achat / de vente). Retourne € pour 1 unité, ou null.
async function tauxBCEaDate(devise, date) {
  if (!devise || devise==='EUR') return 1;
  try {
    const res = await fetch(`${FX_API}/${encodeURIComponent(date)}?from=EUR&to=${encodeURIComponent(devise)}`);
    if (!res.ok) return null;
    const data = await res.json();
    const r = data && data.rates && data.rates[devise];
    return r>0 ? Math.round(1/r*1e6)/1e6 : null;
  } catch { return null; }
}
// Appelé à chaque rendu : lance la mise à jour en arrière-plan si un taux manque ou date d'hier.
function planifierMajTaux() {
  if (!devisesUtilisees().length || fxFetchEnCours) return;
  setTimeout(()=>{ majTauxBCE(false); }, 0);
}

// ── Paramètres › Devises ──
function renderDevisesSettings() {
  const wrap = document.getElementById('devisesSettingsList');
  if (!wrap) return;
  const utilisees = devisesUtilisees(), fx = fxSettings();
  const liste = [...new Set([...utilisees, ...Object.keys(fx)])].filter(estDeviseConnue);
  wrap.innerHTML = liste.length ? liste.map(d=>{
    const r = fx[d];
    const nb = (state.peaTitres||[]).filter(t=>t.devise===d).length;
    return `<div class="set-row set-row-static">
      <span class="set-row-icon" style="font-family:var(--font-mono);font-size:11px;font-weight:600">${d}</span>
      <span class="set-row-main"><span class="set-row-title">${esc(DEVISES[d])}</span>
        <span class="set-row-sub">${nb ? `${nb} position${nb>1?'s':''}` : 'Aucune position'} · ${r ? `1 ${d} = ${r.eur.toLocaleString('fr-FR',{maximumFractionDigits:6})} € · ${r.source==='manuel'?'saisi à la main':'BCE du '+fmtDateFr(r.date)}` : '<span style="color:var(--red)">taux manquant : valeurs non converties</span>'}</span></span>
      <span style="display:flex;gap:6px;align-items:center">
        <input type="number" step="0.000001" min="0" style="width:120px;padding:7px 10px;font-size:12px" data-fx-devise="${d}" value="${r?r.eur:''}" placeholder="€ pour 1 ${d}" aria-label="Taux ${d} en euros">
        ${r && r.source==='manuel' ? `<button class="btn btn-ghost" type="button" data-fx-bce="${d}" title="Revenir au taux BCE">BCE</button>` : ''}
      </span>
    </div>`;
  }).join('') : '<p class="form-hint">Aucune position en devise étrangère. Les taux apparaîtront ici dès qu\'une position sera en USD, GBP, CHF…</p>';
}
document.addEventListener('change', e=>{
  const d = e.target.dataset && e.target.dataset.fxDevise;
  if (!d) return;
  const v = parseFloat(e.target.value);
  if (!state.settings) state.settings = {};
  const fx = state.settings.fx = {...fxSettings()};
  if (v>0) fx[d] = {eur:v, date:today(), maj:today(), source:'manuel'};
  else delete fx[d];
  renderAll();
  notify(v>0 ? `Taux ${d} enregistré` : `Taux ${d} retiré`);
});
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-fx-bce]');
  if (!b) return;
  const fx = state.settings.fx = {...fxSettings()};
  delete fx[b.dataset.fxBce];
  majTauxBCE(true);
});
