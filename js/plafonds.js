// ═══════════════════════════════════════
//  PLAFONDS DES ENVELOPPES RÉGLEMENTÉES (montants en vigueur en 2026)
//
//  Livrets et plans logement : le plafond porte sur les VERSEMENTS ; les intérêts capitalisés peuvent le
//  dépasser. Faute d'historique des versements, la comparaison se fait sur le solde (approximation prudente).
//  PEA / PEA-PME : plafond sur les versements en numéraire (150 000 € / 225 000 €, cumul des deux limité à
//  225 000 €) ; plus-values et dividendes réinvestis n'en consomment pas. Les versements sont reconstitués
//  à partir des achats : un achat payé avec le produit d'une vente ou un dividende resté dans le plan
//  n'est pas un nouveau versement ; un produit de vente crédité sur un compte courant est un retrait
//  (il ne libère pas de plafond dans ce calcul, par prudence).
// ═══════════════════════════════════════
const ENVELOPPES = {
  // Plafonds de versement vérifiés le 9 décembre 2026 (inchangés : LEP 10 000 € depuis le 1er octobre 2023).
  livretA:     {label:'Livret A',     plafond:22950, re:/livret\s*a\b/i},
  ldds:        {label:'LDDS',         plafond:12000, re:/\bldds?\b|d[ée]veloppement\s+durable/i},
  lep:         {label:'LEP',          plafond:10000, re:/\blep\b|[ée]pargne\s+populaire/i},
  livretJeune: {label:'Livret Jeune', plafond:1600,  re:/livret\s*jeune/i},
  pel:         {label:'PEL',          plafond:61200, re:/\bpel\b|plan\s+d.?[ée]pargne[\s-]+logement/i},
  cel:         {label:'CEL',          plafond:15300, re:/\bcel\b|compte\s+d.?[ée]pargne[\s-]+logement/i},
};
const PLAFOND_PEA = 150000, PLAFOND_PEA_PME = 225000, PLAFOND_PEA_CUMUL = 225000;

// Enveloppe d'un actif : choix explicite, sinon détection d'après le libellé (Livret Jeune avant Livret A).
function enveloppeActif(a) {
  if (!a || (a.category!=='liquide' && a.category!=='semiliquide') || a.enveloppe==='aucune') return null;
  if (a.enveloppe && ENVELOPPES[a.enveloppe]) return a.enveloppe;
  const ordre = ['livretJeune','livretA','ldds','lep','pel','cel'];
  return ordre.find(k=>ENVELOPPES[k].re.test(a.label||'')) || null;
}

// Versements cumulés sur un PEA / CTO et espèces restées sur le compte-titres, reconstitués à partir
// des mouvements : un achat est d'abord payé avec les espèces disponibles (ventes et dividendes non
// crédités sur un compte courant), le reste est un nouveau versement. Un achat « payé depuis » un compte
// courant est un versement direct. Résultat mémorisé le temps d'un rendu (vidé par renderAllInner).
let peaCaisseMemo = {res:{}};
const viderCaissePea = () => { peaCaisseMemo = {res:{}}; };
function peaCaisse(compteId) {
  if (peaCaisseMemo.res[compteId]) return peaCaisseMemo.res[compteId];
  const ev = [];
  (state.peaTitres||[]).filter(t=>t.compteId===compteId).forEach(t=>{
    peaAchats(t).forEach(a=>{ const op = peaOpLiee('_peaAchatId', a.id); ev.push({date:a.date||'', k:1, m:peaAchatCout(t, a).investi, direct: !!(op && op.compteId)}); });
    // Produit resté dans le plan (non crédité sur un compte courant) : réutilisable sans nouveau versement.
    peaVentes(t).forEach(v=>{ const op = peaOpLiee('_peaVenteId', v.id); if (!(op && op.compteDestId)) ev.push({date:v.date||'', k:0, m:peaVenteProduit(t, v)}); });
    peaDividendes(t).forEach(d=>{ const op = peaOpLiee('_peaDivId', d.id); if (!(op && op.compteId)) ev.push({date:d.date||'', k:0, m:d.montant||0}); });
  });
  // Virements d'espèces (js/transferts.js) : un apport depuis un compte ou un livret est un versement ;
  // un retrait diminue les espèces. Seuls les virements déjà passés comptent.
  const now = today();
  (state.budget||[]).forEach(b=>{
    if (b.type!=='virement' || !b.date || b.date>now) return;
    if (b.peaDestId===compteId) ev.push({date:b.date, k:0, m:b.montant, apport:true});
    if (b.peaSrcId===compteId) ev.push({date:b.date, k:2, m:b.montant});
  });
  ev.sort((a,b)=>a.date.localeCompare(b.date) || a.k-b.k); // à date égale, les rentrées avant les achats
  let especes = 0, verse = 0;
  const flux = []; // argent entré (+) ou retiré (−) du compte-titres, daté : sert à isoler la performance du mois
  ev.forEach(e=>{
    if (e.k===0) { especes += e.m; if (e.apport) { verse += e.m; flux.push({date:e.date, m:e.m}); } return; }
    if (e.k===2) { especes -= e.m; flux.push({date:e.date, m:-e.m}); return; }
    const pris = e.direct ? 0 : Math.max(0, Math.min(especes, e.m));
    especes -= pris; verse += e.m - pris;
    flux.push({date:e.date, m:e.m - pris});
  });
  return (peaCaisseMemo.res[compteId] = {verse, flux, especes: Math.max(0, Math.round(especes*100)/100)});
}
const peaVersements = compteId => peaCaisse(compteId).verse;
// Espèces estimées sur un compte-titres : produits de ventes et dividendes restés sur le compte, non réinvestis.
const peaEspeces = compteId => peaCaisse(compteId).especes;
const getTotalEspecesPea = () => (state.peaComptes||[]).reduce((s,c)=>s+peaEspeces(c.id), 0);
const plafondPeaCompte = c => c.plafond>0 ? c.plafond : (c.type==='PEA-PME' ? PLAFOND_PEA_PME : PLAFOND_PEA);

// Toutes les lignes : {nom, sous, plafond, utilise, reste, mensuel, note, alerte}
function getPlafondsEnveloppes() {
  const lignes = [];
  (state.actifs||[]).forEach(a=>{
    const k = enveloppeActif(a);
    if (!k) return;
    const e = ENVELOPPES[k], utilise = a.valeur||0, reste = Math.max(0, e.plafond-utilise);
    const mensuel = a.mensuel||0;
    let note = '', alerte = null;
    if (reste<=0) {
      note = utilise>e.plafond ? 'Au-delà du plafond grâce aux intérêts : plus de versement possible' : 'Plafond atteint : plus de versement possible';
      if (mensuel>0) alerte = `${a.label} a atteint son plafond (${fmt(e.plafond,0)}) mais un versement de ${fmt(mensuel,0)}/mois est programmé.`;
    } else if (mensuel>0) {
      const mois = Math.ceil(reste/mensuel);
      const delai = mois<=24 ? `${mois} mois` : mois<=120 ? `${Math.round(mois/12)} ans` : null;
      note = delai ? `Plafond atteint dans environ ${delai} au rythme de ${fmt(mensuel,0)}/mois` : `${fmt(mensuel,0)}/mois programmés`;
      if (mois<=3) alerte = `${a.label} atteindra son plafond d'ici ${mois} mois : prévoir une autre destination pour l'épargne programmée.`;
    }
    lignes.push({nom:a.label, sous:e.label+(a.enveloppe?'':' · détecté'), plafond:e.plafond, utilise, reste, note, alerte, base:'solde'});
  });
  const peas = (state.peaComptes||[]).filter(c=>c.type==='PEA' || c.type==='PEA-PME');
  const versParCompte = Object.fromEntries(peas.map(c=>[c.id, peaVersements(c.id)]));
  const totalPea = peas.filter(c=>c.type==='PEA').reduce((s,c)=>s+versParCompte[c.id], 0);
  const totalPme = peas.filter(c=>c.type==='PEA-PME').reduce((s,c)=>s+versParCompte[c.id], 0);
  peas.forEach(c=>{
    const verse = versParCompte[c.id], plafond = plafondPeaCompte(c);
    let reste = Math.max(0, plafond-verse), note = '';
    if (c.type==='PEA-PME') {
      // Le cumul PEA + PEA-PME ne peut dépasser 225 000 € : les versements sur le PEA réduisent la marge du PEA-PME.
      const resteCumul = Math.max(0, PLAFOND_PEA_CUMUL - totalPea - totalPme);
      if (resteCumul < reste) { reste = resteCumul; note = `Limité par le cumul PEA + PEA-PME (${fmt(PLAFOND_PEA_CUMUL,0)})`; }
    }
    lignes.push({nom:c.nom, sous:compteTypeLabel(c.type)+' · versements estimés', plafond, utilise:verse, reste,
      note: note || (reste<=0 ? 'Plafond de versements atteint' : 'Plus-values et dividendes réinvestis ne comptent pas'), alerte:null, base:'versements'});
  });
  return lignes;
}

function renderPlafonds() {
  const wrap = document.getElementById('plafondsList');
  if (!wrap) return;
  const lignes = getPlafondsEnveloppes();
  if (!lignes.length) {
    wrap.innerHTML = '<p class="form-hint">Aucune enveloppe plafonnée détectée. Les livrets réglementés (Livret A, LDDS, LEP…), plans logement et PEA apparaîtront ici ; l\'enveloppe se choisit dans la fiche de l\'actif si le libellé ne suffit pas.</p>';
    return;
  }
  wrap.innerHTML = lignes.map(l=>{
    const pct = l.plafond>0 ? l.utilise/l.plafond*100 : 0;
    const cls = pct>100.05 ? 'over' : pct>=99.95 ? 'full' : '';
    return `<div class="plafond-row">
      <div class="plafond-name">${esc(l.nom)}<small>${esc(l.sous)}</small></div>
      <div>
        <div class="plafond-bar"><span class="${cls}" style="width:${Math.min(100,pct)}%"></span></div>
        <div class="plafond-meta">${fmt(l.utilise,0)} / ${fmt(l.plafond,0)} · ${fmtPct(pct,0)}${l.note?' · '+esc(l.note):''}</div>
      </div>
      <div class="plafond-reste" style="color:${l.reste>0?'var(--text)':'var(--text3)'}">${l.reste>0?fmt(l.reste,0):'—'}<small>${l.reste>0?'encore versable':'plafond atteint'}</small></div>
    </div>`;
  }).join('') + '<p class="form-hint" style="margin-top:10px">Livrets et plans logement : comparaison sur le solde, intérêts compris (le plafond légal porte sur les seuls versements). PEA : versements reconstitués à partir des achats.</p>';
}
