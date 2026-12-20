// ═══════════════════════════════════════
//  CONTRÔLE DE COHÉRENCE DU PATRIMOINE (page Patrimoine)
//
//  1. Identité comptable : comptes courants + épargne + investissements (titres + espèces) + immobilier
//     + biens − dettes = patrimoine net affiché partout (Synthèse, Patrimoine, bandeau latéral, historique).
//  2. Doublons probables : un même avoir saisi deux fois (livret en compte ET en actif, PEA en actif ET en
//     positions, bien immobilier saisi à la main en plus de la page Immobilier, actifs homonymes).
//  3. « Création d'argent » : un mouvement qui augmente un avoir sans en débiter un autre
//     (épargne programmée sans compte source, crédit amorti automatiquement sans prélèvement de la
//     mensualité, achats de titres sans aucun versement depuis les comptes suivis).
//  Purement factuel : chaque constat donne le montant en jeu et l'endroit où corriger.
// ═══════════════════════════════════════
const normLib = s => String(s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();

function getControlesCoherence() {
  const out = [];
  // ── 1. Identité ──
  const groupes = getSidebarAccountGroups();
  const somme = groupes.reduce((s,g)=>s+g.total, 0), net = getPatrimoineNet();
  const ecart = Math.abs(somme-net);
  out.push({niv: ecart<0.01 ? 'ok' : 'danger', titre:'Somme des avoirs et des dettes',
    txt: ecart<0.01 ? `La somme des groupes (${groupes.map(g=>g.label.toLowerCase()).join(', ')}) est égale au patrimoine net : ${fmt(net)}.`
      : `Écart de ${fmt(ecart)} entre la somme des groupes (${fmt(somme)}) et le patrimoine net (${fmt(net)}).`});

  // ── 1 bis. Comptes rapprochés avec un écart (js/rapprochement.js) ──
  if (typeof controlesRapprochement==='function') out.push(...controlesRapprochement());

  // ── 2. Doublons probables ──
  const actifsSaisis = state.actifs.filter(a=>!a._immoRef);
  const vus = new Map();
  actifsSaisis.forEach(a=>{ const k = normLib(a.label); if (!k) return; vus.set(k, [...(vus.get(k)||[]), a]); });
  vus.forEach(liste=>{ if (liste.length>1) out.push({niv:'warn', titre:'Actifs homonymes',
    txt:`« ${esc(liste[0].label)} » apparaît ${liste.length} fois (${liste.map(a=>fmt(a.valeur||0,0)).join(' + ')}). S'il s'agit du même placement, il est compté plusieurs fois.`}); });
  // Livret saisi comme compte courant ET comme actif
  state.comptes.forEach(c=>{
    const k = typeof enveloppeActif==='function' ? enveloppeActif({category:'liquide', label:c.label}) : null;
    if (!k) return;
    const a = state.actifs.find(x=>enveloppeActif(x)===k);
    if (a) out.push({niv:'warn', titre:'Livret en double',
      txt:`« ${esc(c.label)} » est un compte courant (${fmt(getSoldeCompte(c.id),0)}) et « ${esc(a.label)} » un actif d'épargne (${fmt(a.valeur||0,0)}) : le même ${esc(ENVELOPPES[k].label)} est peut-être compté deux fois.`});
  });
  // PEA / CTO saisi comme actif en plus des positions
  const peaAvecPositions = (state.peaComptes||[]).filter(c=>(state.peaTitres||[]).some(t=>t.compteId===c.id));
  if (peaAvecPositions.length) actifsSaisis.filter(a=>a.category==='semiliquide' || a.category==='liquide').forEach(a=>{
    const k = normLib(a.label);
    const homonyme = peaAvecPositions.find(c=>normLib(c.nom)===k);
    if (homonyme || /\b(pea|cto|compte titres?)\b/.test(k)) out.push({niv:'warn', titre:'Compte-titres en double',
      txt:`L'actif « ${esc(a.label)} » (${fmt(a.valeur||0,0)}) ressemble à un compte-titres dont les positions sont déjà suivies dans Investissements${homonyme?` (« ${esc(homonyme.nom)} »)`:''}.`});
  });
  // Bien immobilier saisi à la main en plus de la page Immobilier
  actifsSaisis.filter(a=>a.category==='immobilier').forEach(a=>{
    const b = state.immoBiens.find(x=>normLib(x.label)===normLib(a.label));
    if (b) out.push({niv:'warn', titre:'Bien immobilier en double',
      txt:`« ${esc(a.label)} » est saisi dans les actifs (${fmt(a.valeur||0,0)}) et dans Immobilier (${fmt(b.valeur||0,0)}).`});
  });

  // ── 3. Argent créé sans contrepartie ──
  epargneCibles().filter(a=>a.mensuel>0 && !compteExiste(a.compteSourceId)).forEach(a=>out.push({niv:'warn', titre:'Épargne sans compte source',
    txt:`« ${esc(a.label)} » reçoit ${fmt(a.mensuel,0)}/mois sans qu'aucun compte ne soit débité : le patrimoine augmente d'autant. Choisissez le compte prélevé dans la fiche de l'actif (ou ignorez si ce compte n'est pas suivi ici).`}));
  const recDep = getRecurrents().filter(r=>r.type==='depense' && r.montant>0);
  state.passifs.filter(p=>p.mensualite>0 && p.crd>0 && !p.compteId).forEach(p=>{
    const paye = recDep.some(r=>Math.abs(r.montant-p.mensualite) <= Math.max(1, p.mensualite*0.05) || normLib(r.label).includes(normLib(p.label)));
    if (!paye) {
      const capital = Math.max(0, creditMensHorsAssurance(p) - p.crd*(p.taux||0)/100/12);
      out.push({niv:'warn', titre:'Mensualité non débitée',
        txt:`Le capital restant dû de « ${esc(p.label)} » baisse chaque mois, mais aucune dépense récurrente de ${fmt(p.mensualite,0)} ne la paie : le patrimoine net monte d'environ ${fmt(capital,0)}/mois sans contrepartie. Activez le prélèvement automatique dans la fiche du crédit (ou ajoutez la mensualité en dépense récurrente).`});
    }
  });
  // Achats de titres des 12 derniers mois vs argent sorti des comptes vers l'épargne (virements sans destination).
  const debut = addDaysIso(today(), -365);
  let achats = 0;
  (state.peaTitres||[]).forEach(t=>peaAchats(t).forEach(a=>{
    if (a.date>=debut && a.date<=today() && !peaOpLiee('_peaAchatId', a.id)) achats += peaAchatCout(t, a).investi;
  }));
  const sorties = state.budget.filter(b=>b.type==='virement' && !b.compteDestId && b.compteId && !b._versementActif && !b._peaAchatId && !b._avMvtId
    && b.date>=debut && b.date<=today()).reduce((s,b)=>s+b.montant, 0);
  const especes = getTotalEspecesPea();
  if (achats - sorties > 100) out.push({niv:'info', titre:'Achats de titres non financés',
    txt:`${fmt(achats,0)} d'achats de titres sur 12 mois pour ${fmt(sorties,0)} virés depuis vos comptes vers l'épargne. Si l'écart (${fmt(achats-sorties,0)}) vient d'un compte suivi ici, indiquez « Payé depuis » dans l'achat ; sinon (apport extérieur, comptes non suivis), rien à corriger.`});
  if (especes>0.5) out.push({niv:'ok', titre:'Espèces des comptes-titres',
    txt:`${fmt(especes)} de ventes et dividendes restés sur les comptes-titres sont comptés dans le patrimoine (sans eux, une vente non rapatriée ferait disparaître son produit).`});
  return out;
}

function renderCoherence() {
  const wrap = document.getElementById('coherenceList');
  if (!wrap) return;
  const ctrl = getControlesCoherence();
  const icone = {danger:ic('alert-circle','ic-danger'), warn:ic('alert','ic-warn'), info:ic('info','ic-info'), ok:ic('check','ic-ok')};
  const aVoir = ctrl.filter(c=>c.niv==='warn' || c.niv==='danger').length;
  document.getElementById('coherenceSub').textContent = aVoir ? `${aVoir} point${aVoir>1?'s':''} à vérifier` : 'Aucune incohérence détectée';
  const groupes = getSidebarAccountGroups();
  wrap.innerHTML = `<div class="coh-somme">${groupes.map(g=>`<div class="pl-row"><span>${esc(g.label)}</span><span style="color:${g.total<0?'var(--red)':'var(--text)'}">${fmt(g.total)}</span></div>`).join('')}
      <div class="pl-row pl-row-total"><span>= Patrimoine net</span><span>${fmt(getPatrimoineNet())}</span></div></div>
    <div class="coh-list">${ctrl.map(c=>`<div class="pl-ctrl">${icone[c.niv]}<span><strong>${esc(c.titre)}</strong> — ${c.txt}</span></div>`).join('')}</div>`;
}
// Pour Synthèse › Points à surveiller : nombre de constats à vérifier.
function nbPointsCoherence() {
  try { return getControlesCoherence().filter(c=>c.niv==='warn' || c.niv==='danger').length; } catch { return 0; }
}
