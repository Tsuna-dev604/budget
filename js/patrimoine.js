// ═══════════════════════════════════════
//  Calculs de patrimoine — fonctions centralisées, réutilisées par
//  synthese.js, patrimoine-detail.js et (plus tard) simulations.js.
// ═══════════════════════════════════════
// Compte joint : seule votre part du solde compte (js/joint.js).
function getTotalComptes() {
  return centimes(state.comptes.reduce((s,c)=>s+soldeComptePatrimoine(c),0));
}
// Valeur actuelle du portefeuille PEA/CTO (state.peaTitres), aux derniers cours connus.
// Doit rester cohérente avec le calcul de `valeur` dans peaPositionRow() (js/pea.js).
// Centralisé ici pour que patrimoine net, allocation et liquidités restent une SEULE
// source de vérité — auparavant le portefeuille PEA/CTO n'était compté nulle part
// dans le patrimoine net, une incohérence corrigée en Phase 6.
// Titres aux derniers cours + espèces estimées restées sur les comptes-titres (produits de ventes et
// dividendes non crédités sur un compte courant, js/plafonds.js) : sans elles, une vente non rapatriée
// ferait « disparaître » son produit du patrimoine.
function getTotalPeaPortefeuille() {
  return (state.peaTitres||[]).reduce((s,t)=>s + peaValeurEur(t), 0) + getTotalEspecesPea();
}
// Assurance-vie détaillée (contrats, js/assurance-vie.js) : actif financier semi-liquide, comme le PEA/CTO.
function getTotalActifs() {
  return state.actifs.reduce((s,a)=>s+(a.valeur||0),0) + getTotalPeaPortefeuille() + getTotalAssuranceVie();
}
function getTotalPassifs() {
  return state.passifs.reduce((s,p)=>s+(p.crd||0),0);
}
function getTotalMensualitesPassifs() {
  return state.passifs.reduce((s,p)=>s+(p.mensualite||0),0);
}
// Bascule depuis la liste « livrets comptés » (page Comptes) ou la fiche de l'actif.
function setLivretDispo(id, compte) {
  const a = state.actifs.find(x=>x.id===id && x.category==='liquide');
  if (!a) return;
  if (compte) delete a.horsDispo; else a.horsDispo = true;
  renderAll();
}
// Texte court des exclusions, repris sous les indicateurs concernés.
function texteHorsDispo() {
  const l = livretsHorsDispo();
  return l.length ? `hors ${l.map(a=>a.label).join(', ')} (${fmt(l.reduce((s,a)=>s+(a.valeur||0),0),0)})` : '';
}
function getPatrimoineNet() {
  return getTotalActifs() + getTotalComptes() - getTotalPassifs();
}
// Patrimoine brut : tout ce que l'on possède, sans retirer les dettes (= patrimoine net + dettes).
function getPatrimoineBrut() {
  return getTotalActifs() + getTotalComptes();
}
// Vue choisie pour le chiffre principal (Synthèse, menu latéral) : 'net' (par défaut) ou 'brut', mémorisée sur l'appareil.
function vuePatrimoine() { try { return localStorage.getItem('vuePatrimoine')==='brut' ? 'brut' : 'net'; } catch { return 'net'; } }
function setVuePatrimoine(v) {
  try { localStorage.setItem('vuePatrimoine', v==='brut' ? 'brut' : 'net'); } catch {}
  renderSyntheseKpis();
  renderSidebarAccounts();
}
enregistrerActions({ vuePatrimoine: el => setVuePatrimoine(el.dataset.v) });

// Épargne du mois calendaire en cours (revenus − dépenses à ce jour).
// (Ne pas confondre avec l'épargne cumulée depuis toujours.)
function getEpargneMoisCourant() {
  const now = today();
  const ym = now.slice(0,7);
  // Seules les opérations DÉJÀ survenues (date ≤ aujourd'hui) comptent : un salaire prévu le 25
  // n'apparaît pas le 3. Les virements vers un actif d'épargne (type « virement ») ne sont ni des
  // dépenses ni des revenus : ils restent hors de ce calcul.
  const items = getBudgetOps().filter(b=>b.date.startsWith(ym) && b.date<=now);
  const rev = items.filter(b=>b.type==='revenu').reduce((s,b)=>s+b.montant,0);
  const dep = items.filter(b=>b.type==='depense').reduce((s,b)=>s+b.montant,0);
  return {rev,dep,solde:rev-dep};
}
// Épargne mensuelle moyenne (revenus − dépenses) sur les N derniers mois COMPLETS ayant des opérations.
// Repli sur le mois en cours s'il n'y a encore aucun historique.
function getEpargneMoyenneMensuelle(nbMois) {
  const ops = getBudgetOps();
  let ym = today().slice(0,7), total = 0, count = 0;
  for (let i=0; i<nbMois; i++) {
    ym = prevYm(ym);
    const items = ops.filter(b=>b.date.startsWith(ym));
    if (!items.length) continue;
    total += items.reduce((s,b)=>s + (b.type==='revenu' ? b.montant : b.type==='depense' ? -b.montant : 0), 0);
    count++;
  }
  return count ? total/count : getEpargneMoisCourant().solde;
}
// Épargne cumulée depuis le début (toutes opérations confondues).
function getEpargne() {
  const rev = getBudgetOps().filter(b=>b.type==='revenu').reduce((s,b)=>s+b.montant,0);
  const dep = getBudgetOps().filter(b=>b.type==='depense').reduce((s,b)=>s+b.montant,0);
  return {rev,dep,solde:rev-dep};
}
function getDepensesMensuelles() {
  return getBudgetOps().filter(b=>b.type==='depense').reduce((s,b)=>s+b.montant,0);
}
function getRdmtMoyen() {
  const finActifs = state.actifs.filter(a=>a.category!=='physique');
  const totalA = finActifs.reduce((s,a)=>s+(a.valeur||0),0);
  if (!totalA) return 0;
  return finActifs.reduce((s,a)=>s+(taxNet(a.taux||0,a.fiscal||'exonere')*(a.valeur||0)/totalA),0);
}
// Argent disponible : comptes + livrets, sauf les livrets marqués « hors argent disponible » (a.horsDispo :
// épargne de précaution qu'on s'interdit de toucher, livret réservé à un projet…). Ils restent dans le patrimoine
// et dans l'allocation ; seuls l'argent disponible et les mois de dépenses couverts les ignorent.
const livretsHorsDispo = () => state.actifs.filter(a=>a.category==='liquide' && a.horsDispo);
function getLiquidity() {
  const liquid    = state.actifs.filter(a=>a.category==='liquide' && !a.horsDispo).reduce((s,a)=>s+(a.valeur||0),0) + getTotalComptes();
  const exclu     = livretsHorsDispo().reduce((s,a)=>s+(a.valeur||0),0);
  const semi      = state.actifs.filter(a=>a.category==='semiliquide').reduce((s,a)=>s+(a.valeur||0),0) + getTotalPeaPortefeuille() + getTotalAssuranceVie();
  const illiquid  = state.actifs.filter(a=>['immobilier','physique'].includes(a.category)).reduce((s,a)=>s+(a.valeur||0),0);
  const loyers    = state.actifs.filter(a=>a.category==='immobilier').reduce((s,a)=>s+(a.loyer||0),0);
  return {liquid,semi,illiquid,loyers,exclu};
}

// Répartition factuelle par classe d'actif (en %, sans score arbitraire) — §14
function getAllocationClasses() {
  const groups = {liquide:0,semiliquide:0,immobilier:0,physique:0};
  state.actifs.forEach(a=>groups[a.category||'liquide']+=(a.valeur||0));
  groups.liquide += getTotalComptes();
  groups.semiliquide += getTotalPeaPortefeuille() + getTotalAssuranceVie(); // PEA/CTO, assurance-vie : semi-liquides
  const total = Object.values(groups).reduce((a,v)=>a+v,0);
  return {groups, total};
}

// Répartit l'épargne du mois entre « cash conservé » sur les comptes et « viré vers l'épargne »,
// d'après les virements réellement effectués ce mois-ci (type « virement » du Budget, voir epargne.js).
// Ne fabrique aucune donnée : un virement programmé pas encore échu n'est pas compté.
function getCashInvestiSplit(soldeMontant) {
  const investi = Math.max(0, Math.min(soldeMontant, getVirementsEpargneMois()));
  const cash = soldeMontant - investi;
  return {cash, investi};
}

// Répartition factuelle par enveloppe fiscale (en %, sans score arbitraire) — §14
function getAllocationFiscale() {
  const totalComptesFisc = getTotalComptes();
  const map = {exonere:0, ps:0, flat:0, immobilier:0};
  map.exonere += totalComptesFisc; // comptes courants : pas de fiscalité de détention
  state.actifs.forEach(a=>{
    const v = a.valeur||0;
    if (a.category==='physique') return; // fiscalité plus-value au cas par cas, non modélisée ici
    if (a.category==='immobilier') { map.immobilier += v; return; }
    map[fiscalInfo(a.fiscal)?.kind || 'exonere'] += v;
  });
  // Portefeuille PEA/CTO : fiscalité réelle du compte (PS seuls si PEA > 5 ans, flat tax sinon)
  (state.peaTitres||[]).forEach(t=>{
    const compte = (state.peaComptes||[]).find(c=>c.id===t.compteId);
    const v = peaValeurEur(t);
    map[getCompteFiscalInfo(compte).kind] += v;
  });
  (state.peaComptes||[]).forEach(c=>{ map[getCompteFiscalInfo(c).kind] += peaEspeces(c.id); });
  // Assurance-vie : après 8 ans, abattement et 7,5 % (régime « PS ») ; avant, 12,8 % + PS (régime forfaitaire)
  (state.assurancesVie||[]).forEach(c=>{ const sy = assvSynthese(c); map[sy.huitAns?.atteint ? 'ps' : 'flat'] += sy.valeur; });
  const total = Object.values(map).reduce((a,v)=>a+v,0);
  return {map, total};
}

// Signale les concentrations importantes avec une formulation neutre, factuelle — §14.
// Pas de score, pas de jugement de valeur : un simple constat chiffré.
function getConcentrationNotes() {
  const {groups, total} = getAllocationClasses();
  if (!total) return [];
  const CAT_LABELS = {liquide:'Les liquidités représentent',semiliquide:'Les actifs financiers (PEA, CTO, assurance-vie…) représentent',immobilier:'L\'immobilier représente',physique:'Les biens physiques représentent'};
  const notes = [];
  Object.entries(groups).forEach(([k,v])=>{
    const pct = v/total*100;
    if (pct >= 60) notes.push(`${CAT_LABELS[k]} ${fmtPct(pct,0)} du patrimoine total.`);
  });
  return notes;
}

// ═══════════════════════════════════════
//  HISTORIQUE DU PATRIMOINE (base réelle, §15)
//  Un point = un instantané réel du jour, enregistré à chaque rendu.
//  On ne reconstruit jamais de données passées fictives : l'historique
//  se construit uniquement à partir d'aujourd'hui. Chaque point conserve
//  aussi les sous-totaux par classe d'actif, utilisés par la décomposition
//  de la variation du patrimoine (§6).
// ═══════════════════════════════════════
function recordPatrimoineSnapshot() {
  if (!state.patrimoineHistory) state.patrimoineHistory = [];
  const date = today();
  const comptes = getTotalComptes();
  const {groups} = getAllocationClasses(); // {liquide (hors comptes), semiliquide, immobilier, physique}
  const actifs = getTotalActifs() + comptes;
  const passifs = getTotalPassifs();
  const net = actifs - passifs;
  const point = {
    date, actifs, passifs, net,
    liquide: groups.liquide, // inclut déjà les comptes (getAllocationClasses les additionne)
    semiliquide: groups.semiliquide,
    immobilier: groups.immobilier,
    physique: groups.physique,
  };
  // Foyer (js/foyer.js) : patrimoine net de chaque personne ce jour-là, pour l'historique de la page Famille.
  if (typeof foyerActif==='function' && foyerActif()) {
    const b = foyerBilan();
    point.parTitulaire = Object.fromEntries(Object.entries(b.lignes).map(([t,l])=>[t, Math.round(l.net*100)/100]));
  }
  const existing = state.patrimoineHistory.find(p=>p.date===date);
  if (existing) {
    // Un seul point par jour : on met à jour la valeur du jour (dernier état connu)
    Object.assign(existing, point);
  } else {
    state.patrimoineHistory.push(point);
    state.patrimoineHistory.sort((a,b)=>a.date.localeCompare(b.date));
  }
}

// Valeur nette à une date donnée ou avant (dernier point connu ≤ date) — utilisé pour les variations
function getPatrimoineNetAt(dateStr) {
  if (!state.patrimoineHistory || !state.patrimoineHistory.length) return null;
  const candidats = state.patrimoineHistory.filter(p=>p.date<=dateStr);
  if (!candidats.length) return null;
  return candidats[candidats.length-1].net;
}
// Sous-total (liquide/semiliquide/immobilier/physique/actifs/passifs) à une date donnée ou avant.
// Retourne null si aucun point disponible, ou si le point trouvé ne contient pas encore ce champ
// (anciens instantanés enregistrés avant l'ajout des sous-totaux) — on n'invente jamais de valeur.
function getSubtotalAt(field, dateStr) {
  if (!state.patrimoineHistory || !state.patrimoineHistory.length) return null;
  const candidats = state.patrimoineHistory.filter(p=>p.date<=dateStr);
  if (!candidats.length) return null;
  const point = candidats[candidats.length-1];
  return (point[field]===undefined) ? null : point[field];
}
function addMonths(dateStr, n) {
  // Calcul en heure locale (l'ancienne version passait par toISOString → décalage d'un jour)
  // et jour ramené au dernier jour du mois cible (31 janvier + 1 mois = 28/29 février).
  const [y,m,d] = dateStr.slice(0,10).split('-').map(Number);
  const dt = new Date(y, m-1+n, 1);
  dt.setDate(Math.min(d, new Date(dt.getFullYear(), dt.getMonth()+1, 0).getDate()));
  return toLocalISO(dt);
}
// Variation du patrimoine net sur N mois, basée sur l'historique réel disponible.
// Retourne null si pas assez d'historique (on n'invente jamais de valeur).
function getVariationPatrimoine(nbMois) {
  if (!state.patrimoineHistory || state.patrimoineHistory.length<2) return null;
  const netActuel = getPatrimoineNet();
  const dateRef = addMonths(today(), -nbMois);
  const premierPoint = state.patrimoineHistory[0];
  if (premierPoint.date > dateRef) return null; // historique pas assez profond
  const netRef = getPatrimoineNetAt(dateRef);
  if (netRef===null) return null;
  return {delta: netActuel-netRef, pct: netRef!==0 ? (netActuel-netRef)/Math.abs(netRef)*100 : null};
}

// Argent net versé sur les actifs financiers (PEL, crypto…, PEA / CTO, assurance-vie) entre deux dates incluses.
// Versement +, retrait −. Un versement change l'argent de poche : ce n'est pas de la performance.
function getFluxNetsFinanciers(debut, fin) {
  const dans = d => !!d && d>=debut && d<=fin;
  const financier = new Set(state.actifs.filter(a=>a.category==='semiliquide').map(a=>a.id));
  let total = 0;
  state.budget.forEach(b=>{
    if (b.type!=='virement' || !dans(b.date)) return;
    if (financier.has(b._versementActif)) total += b.montant;          // épargne automatique débitée d'un compte
    if (b._actifFait && financier.has(b.actifDestId)) total += b.montant; // virement saisi (js/transferts.js)
    if (b._actifFait && financier.has(b.actifSrcId)) total -= b.montant;
    if (b._peaVenteId && b.compteDestId) total -= b.montant;           // vente créditée sur un compte courant
  });
  // Épargne automatique « hors comptes suivis » : aucune opération, seul l'actif garde la date du versement.
  state.actifs.forEach(a=>{
    if (financier.has(a.id) && a.mensuel>0 && !compteExiste(a.compteSourceId) && dans(a.dernierVersementDate)) total += a.mensuel;
  });
  (state.peaComptes||[]).forEach(c=>peaCaisse(c.id).flux.forEach(f=>{ if (dans(f.date)) total += f.m; }));
  (state.assurancesVie||[]).forEach(c=>assvMouvements(c).forEach(m=>{
    if (!dans(m.date)) return;
    if (m.type==='versement') total += m.brut||0;
    else if (m.type==='rachat') total -= (m.lignes||[]).reduce((s,l)=>s+(l.montant||0), 0);
  }));
  return centimes(total);
}

// ═══════════════════════════════════════
//  DÉCOMPOSITION DE LA VARIATION DU PATRIMOINE (§6)
//  Explique la variation du mois en cours à partir de données réelles :
//  épargne (budget), remboursement de capital (passifs), variation immobilière
//  et performance des investissements (sous-totaux d'historique). Le résidu
//  ("autres variations") absorbe ce qui n'est pas décomposable avec certitude —
//  jamais de valeur inventée pour "faire tomber juste".
// ═══════════════════════════════════════
function getDecompositionMoisCourant() {
  const now = new Date();
  const debutMois = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-01`;
  const dateRef = toLocalISO(new Date(now.getFullYear(), now.getMonth(), 0)); // dernier jour du mois précédent
  const netDebut = getPatrimoineNetAt(dateRef);
  const finDebutFinancier = getSubtotalAt('semiliquide', dateRef);
  const finDebutImmo = getSubtotalAt('immobilier', dateRef);
  const finDebutPassifs = (function(){
    if (!state.patrimoineHistory) return null;
    const c = state.patrimoineHistory.filter(p=>p.date<=dateRef);
    return c.length ? c[c.length-1].passifs : null;
  })();

  if (netDebut===null || finDebutFinancier===null || finDebutImmo===null || finDebutPassifs===null) {
    return null; // historique pas encore assez profond/détaillé pour ce mois — on ne fabrique rien
  }

  const netFin = getPatrimoineNet();
  const financierFin = getAllocationClasses().groups.semiliquide; // même périmètre que l'instantané (inclut PEA/CTO)
  const immoFin = getAllocationClasses().groups.immobilier;
  const passifsFin = getTotalPassifs();

  const variationTotale = netFin - netDebut;
  const epargne = getEpargneMoisCourant().solde;
  const remboursementCredit = finDebutPassifs - passifsFin; // dette qui diminue = capital remboursé
  const variationImmobiliere = immoFin - finDebutImmo;

  // Performance investissements = variation des actifs financiers − argent net versé dessus ce mois-ci.
  // Estimation : une valeur modifiée à la main (sans virement) reste comptée comme de la performance.
  const performanceInvest = centimes((financierFin - finDebutFinancier) - getFluxNetsFinanciers(debutMois, today()));

  const autres = variationTotale - epargne - remboursementCredit - variationImmobiliere - performanceInvest;

  return {debutMois, netDebut, netFin, variationTotale, epargne, performanceInvest, remboursementCredit, variationImmobiliere, autres};
}

enregistrerActions({ livretDispo: el => setLivretDispo(el.dataset.id, el.checked) });
