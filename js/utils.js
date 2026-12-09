// ═══════════════════════════════════════
//  Fonctions utilitaires génériques (format, dates, calculs financiers, notifications)
// ═══════════════════════════════════════
const uid = () => Math.random().toString(36).slice(2,9);
// Icône d'interface du sprite SVG de index.html (style Lucide). cls : classes CSS supplémentaires.
const ic = (name, cls='') => `<svg class="ic${cls?' '+cls:''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
// Échappement HTML : à utiliser pour tout texte saisi ou importé injecté dans un template (protection XSS)
const esc = s => String(s==null?'':s).replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad2 = n => String(n).padStart(2,'0');
// Arrondi au centime. Les montants sont des nombres à virgule : 0,1 + 0,2 vaut 0,30000000000000004, et ces
// écarts s'accumulent sur des milliers d'opérations. On arrondit donc les saisies et chaque résultat qui sert
// à une comparaison (solde < 0, disponible, écart de rapprochement). Le 1e-7 corrige 1,005 × 100 = 100,4999…
const centimes = v => { const n = +v; return isFinite(n) ? Math.round(n*100 + Math.sign(n)*1e-7)/100 : 0; };
// Date LOCALE AAAA-MM-JJ (toISOString() renvoie la date UTC, décalée d'un jour en France)
const toLocalISO = d => `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`;
const today = () => toLocalISO(new Date());
const MOIS_LONG = ['','Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
// Libellé « mois – mois » d'une période (AAAA-MM → AAAA-MM). L'année n'est répétée que si elle change.
function formatPeriodeMois(debutYm, finYm) {
  const [y1,m1] = debutYm.split('-').map(Number), [y2,m2] = finYm.split('-').map(Number);
  if (debutYm===finYm) return `${MOIS_LONG[m1]} ${y1}`;
  return y1===y2 ? `${MOIS_LONG[m1]} – ${MOIS_LONG[m2]} ${y2}` : `${MOIS_LONG[m1]} ${y1} – ${MOIS_LONG[m2]} ${y2}`;
}
function nextYm(ym) { const [y,m]=ym.split('-').map(Number); return m===12?`${y+1}-01`:`${y}-${pad2(m+1)}`; }
function prevYm(ym) { const [y,m]=ym.split('-').map(Number); return m===1?`${y-1}-12`:`${y}-${pad2(m-1)}`; }
function daysInMonth(ym) { const [y,m]=ym.split('-').map(Number); return new Date(y,m,0).getDate(); }
const currentYear = () => new Date().getFullYear();
// Jour de mois saisi par l'utilisateur, borné à 1-31.
const clampJourMois = j => Math.min(31, Math.max(1, parseInt(j)||1));
// Date d'échéance d'un jour de mois dans le mois AAAA-MM. Les jours 29 à 31 sont ramenés au
// dernier jour des mois plus courts (un salaire « le 31 » tombe le 30 avril, le 28 février…).
function dateEcheance(ym, jour) { return `${ym}-${pad2(Math.min(clampJourMois(jour), daysInMonth(ym)))}`; }
const fmtDateFr = iso => new Date(iso+'T00:00:00').toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'numeric'});

// Filtres temporels standard, réutilisés par tout graphique historique (Synthèse, Liquidités…)
const PERIODES = [
  {key:'1m', label:'1 mois',  mois:1},
  {key:'3m', label:'3 mois',  mois:3},
  {key:'6m', label:'6 mois',  mois:6},
  {key:'1a', label:'1 an',    mois:12},
  {key:'3a', label:'3 ans',   mois:36},
  {key:'5a', label:'5 ans',   mois:60},
  {key:'tout', label:'Tout',  mois:null},
];

// Mode discret (bouton œil en bas de la barre latérale) : tous les montants formatés par fmt() sont masqués.
// Préférence propre à l'appareil (localStorage), jamais synchronisée : on masque ses montants devant quelqu'un.
let amountsHidden = (()=>{ try { return localStorage.getItem('hideAmounts')==='1'; } catch { return false; } })();
const MONTANT_MASQUE = '•••• €';
function fmt(v, dec=2) {
  if (v===undefined||v===null||isNaN(v)) return '—';
  if (amountsHidden) return MONTANT_MASQUE;
  return new Intl.NumberFormat('fr-FR',{style:'currency',currency:'EUR',minimumFractionDigits:dec,maximumFractionDigits:dec}).format(v);
}
function fmtPct(v, dec=2) {
  if (v===undefined||v===null||isNaN(v)) return '—';
  return v.toLocaleString('fr-FR',{minimumFractionDigits:dec, maximumFractionDigits:dec})+' %';
}
// Régimes fiscaux des placements — taux en vigueur depuis le 1er janvier 2026 (LFSS 2026 : CSG +1,4 pt),
// vérifiés le 9 décembre 2026. Restent à 17,2 % : assurance-vie, PEL/CEL, PEP, revenus fonciers (location nue),
// plus-values immobilières. Passent à 18,6 % : livrets bancaires, PEA, CTO, PER, revenus BIC dont LMNP.
// Prélèvements sociaux 18,6 % et PFU 31,4 % pour PEA, CTO, livrets fiscalisés, comptes à terme ;
// l'assurance-vie et l'épargne logement (PEL/CEL) restent à 17,2 % / 30 %.
// Les clés historiques 'ps' et 'flat' gardent leur taux (17,2 % / 30 %) : les données existantes ne changent pas.
// `kind` regroupe les régimes pour la répartition par enveloppe fiscale.
const FISCALITE = {
  exonere: {rate:0,     kind:'exonere', badge:'badge-green', court:'Exonéré'},
  ps:      {rate:0.172, kind:'ps',      badge:'badge-blue',  court:'PS 17,2 %'},
  ps186:   {rate:0.186, kind:'ps',      badge:'badge-blue',  court:'PS 18,6 %'},
  flat:    {rate:0.30,  kind:'flat',    badge:'badge-gold',  court:'PFU 30 %'},
  flat314: {rate:0.314, kind:'flat',    badge:'badge-gold',  court:'PFU 31,4 %'},
};
const fiscalInfo = f => Object.prototype.hasOwnProperty.call(FISCALITE, f) ? FISCALITE[f] : null;
function taxNet(brut, fiscal) {
  const f = fiscalInfo(fiscal);
  return f ? brut*(1-f.rate) : brut;
}
function compoundWithContrib(vi, rAnnuel, nAnnees, mensuel) {
  const rMois = rAnnuel/100/12, n = nAnnees*12;
  if (rMois===0) return vi + mensuel*n;
  return vi*Math.pow(1+rMois,n) + mensuel*((Math.pow(1+rMois,n)-1)/rMois);
}
function compound(vi, r, n) { return vi*Math.pow(1+r/100,n); }

// Mensualité d'un crédit (capital, taux annuel %, durée en mois) — formule d'annuité standard.
// Centralisé pour être réutilisé par le simulateur immobilier (Simulations) et, plus tard,
// tout autre écran ayant besoin de simuler un emprunt.
function getMensualiteCredit(capital, tauxAnnuelPct, dureeMois) {
  const r = (tauxAnnuelPct||0)/100/12;
  if (!dureeMois || dureeMois<=0) return 0;
  if (r<=0) return capital/dureeMois;
  return capital*r/(1-Math.pow(1+r,-dureeMois));
}

// Crédit immobilier : split capital / intérêts du mois courant, et durée restante estimée
// (formule d'amortissement standard à mensualité fixe). Centralisé ici pour rester
// cohérent partout où un crédit est affiché (Immobilier, Simulations).
function getCreditInfo(crd, tauxAnnuelPct, mensualite) {
  const r = (tauxAnnuelPct||0)/100/12; // taux mensuel
  const interetMensuel = crd*r;
  const capitalMensuel = mensualite - interetMensuel;
  if (!mensualite || capitalMensuel<=0) {
    // La mensualité ne couvre même pas les intérêts : le crédit ne s'amortit pas
    return {interetMensuel, capitalMensuel: Math.max(capitalMensuel,0), moisRestants:null, coutTotalRestant:null};
  }
  const moisRestants = r>0
    ? Math.ceil(-Math.log(1-(r*crd)/mensualite)/Math.log(1+r))
    : Math.ceil(crd/mensualite);
  const coutTotalRestant = moisRestants*mensualite;
  return {interetMensuel, capitalMensuel, moisRestants, coutTotalRestant};
}

function recordPrice(actifId, valeur, date) {
  if (!state.priceHistory) state.priceHistory = [];
  // Évite les doublons à la même date pour le même actif
  state.priceHistory = state.priceHistory.filter(p=>!(p.id===actifId && p.date===date));
  state.priceHistory.push({id: actifId, date, valeur});
}
function fiscalLabel(f) {
  const i = fiscalInfo(f);
  return i ? `<span class="badge ${i.badge}">${i.court}</span>` : '';
}
// ── Délégation d'événements ──
// Les éléments générés portent data-action="nom" (+ data-id, data-…) au lieu d'un data-onclick="f('id')" (js/actions.js) :
// aucun identifiant n'est réinjecté dans du code, et un seul écouteur sert tout le document. Seules les
// actions enregistrées ici sont appelables. Migration progressive : le tableau des opérations d'abord.
const ACTIONS = Object.create(null);
function enregistrerActions(obj) { Object.assign(ACTIONS, obj); }
['click','change'].forEach(type=>document.addEventListener(type, e=>{
  const el = e.target.closest && e.target.closest('[data-action]');
  if (!el) return;
  const evt = el.dataset.actionEvent || (el.matches('input,select') ? 'change' : 'click');
  if (evt!==type) return;
  const fn = ACTIONS[el.dataset.action];
  if (fn) fn(el, e); else console.warn('Action inconnue :', el.dataset.action);
}));

function notify(msg, err=false) {
  const n = document.getElementById('notif');
  n.textContent = msg;
  n.className = 'notif show'+(err?' error':'');
  setTimeout(()=>n.className='notif', 2800);
}

// Génère les barres "Catégorie — montant (%)" à partir d'une liste d'opérations budget déjà filtrée.
// Utilisé par le récapitulatif de la page Budget ET par le widget "Où va mon argent ?" de la Synthèse.
function categBarListHtml(items, type) {
  const map = Object.create(null); // sans prototype : une catégorie libre « constructor » reste une clé ordinaire
  items.map(vueAnalyse).filter(b=>b.type===type).forEach(b=>{
    const c = b.categ||'Autre';
    map[c] = (map[c]||0)+b.montant;
  });
  Object.keys(map).forEach(c=>{ if (!(map[c]>0.004)) delete map[c]; }); // catégorie remboursée en totalité (net ≤ 0)
  const total = Object.values(map).reduce((a,v)=>a+v,0)||1;
  return Object.entries(map).sort((a,b)=>b[1]-a[1]).map(([c,v])=>`
    <div style="margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;font-size:12px;align-items:center">
        <span style="color:${categColor(c)||'var(--text3)'}">● ${esc(c)}</span>
        <span style="font-family:var(--font-mono);white-space:nowrap">${fmt(v)} <span style="color:var(--text3)">(${fmtPct(v/total*100,0)})</span></span>
      </div>
      <div class="categ-bar-wrap"><div class="categ-bar" style="width:${v/total*100}%;background:${categColor(c)||'var(--text3)'}"></div></div>
    </div>`).join('') || '<div style="color:var(--text3);font-size:12px">Aucune donnée pour cette période</div>';
}
