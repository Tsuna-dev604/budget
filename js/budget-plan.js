// ═══════════════════════════════════════
//  BUDGET (page « Budget ») — plan mensuel par lignes, regroupées en groupes
//
//  Modèle (state.budgetPlan) :
//    groupes : [{id, nom, lignes:[{id, nom, categs:[catégories de dépense], report}]}]
//    alloc   : {'AAAA-MM': {ligneId: montant}} — un mois sans saisie reprend le dernier mois saisi
//              avant lui : un budget se reconduit tout seul, une modification vaut pour la suite.
//    revenus : {'AAAA-MM': montant} — revenus attendus saisis (sinon estimés, voir revenusAttendus)
//    notes   : {'AAAA-MM': texte}
//  Une catégorie de dépense appartient à une seule ligne par personne. Activité d'une ligne = dépenses du mois
//  dans ses catégories (comptes inclus dans le budget, comme partout ailleurs). Disponible = report + alloué − activité.
//  Budget par personne (js/foyer.js) : une ligne peut porter `personne` (moi, id d'un membre, 'commun') et ne
//  compte alors que les dépenses des comptes de cette personne. Une ligne « tout le foyer » (sans personne)
//  compte les dépenses de ses catégories qui ne sont pas déjà suivies par une ligne personnelle : chaque
//  dépense est comptée dans une seule ligne. Personne d'une dépense = titulaire de son compte (sans compte : moi).
//  Report d'un mois sur l'autre, au choix par ligne :
//    'aucun'   : chaque mois repart de zéro ;
//    'surplus' : l'excédent est reporté, un dépassement est oublié ;
//    'tout'    : excédent et dépassement sont reportés (enveloppe qui s'accumule, ex. vacances, entretien).
// ═══════════════════════════════════════
const REPORTS = {aucun:'Repart de zéro', surplus:'Reporte l\'excédent', tout:'Reporte excédent et dépassement'};
const REPORT_COURT = {aucun:'', surplus:'reporte l\'excédent', tout:'reporte tout'};
let planYm = null;                 // mois affiché (défaut : mois en cours)
const planGroupesReplies = new Set();
let planMemo = new Map();          // disponibles calculés pendant un rendu

const getPlan = () => state.budgetPlan && Array.isArray(state.budgetPlan.groupes) ? state.budgetPlan : null;
const planLignes = () => (getPlan()?.groupes||[]).flatMap(g=>g.lignes.map(l=>({...l, groupe:g})));
const planMois = () => planYm || today().slice(0,7);
const arrondi10 = v => Math.round(v/10)*10;

// Alloué du mois : saisie du mois, sinon dernier mois saisi avant lui.
function planAllocMois(ym) {
  const p = getPlan(); if (!p || !p.alloc) return {};
  const cles = Object.keys(p.alloc).filter(k=>k<=ym).sort();
  return cles.length ? p.alloc[cles[cles.length-1]] : {};
}
const planAlloc = (ym, id) => +(planAllocMois(ym)[id]||0);
function planDebut() {
  const p = getPlan(); if (!p || !p.alloc) return null;
  const cles = Object.keys(p.alloc).sort();
  return cles[0] || null;
}
// Dépenses du mois par catégorie (comptes du budget), calculées une fois par mois et par rendu.
function planDepensesMois(ym) {
  const k = 'dep|'+ym;
  if (!planMemo.has(k)) {
    const m = Object.create(null);
    getBudgetOps().forEach(b=>{ if (b.type==='depense' && b.date && b.date.startsWith(ym)) { const c = b.categ||CATEG_REPLI; m[c] = (m[c]||0)+b.montant; } });
    planMemo.set(k, m);
  }
  return planMemo.get(k);
}
// Même chose, par catégorie ET personne : {'catégorie|personne': montant}.
const personneDepense = b => b.compteId ? titulaireDe(state.comptes.find(c=>c.id===b.compteId)) : 'moi';
function planDepensesPersonneMois(ym) {
  const k = 'depp|'+ym;
  if (!planMemo.has(k)) {
    const m = Object.create(null);
    getBudgetOps().forEach(b=>{ if (b.type==='depense' && b.date && b.date.startsWith(ym)) { const kk = (b.categ||CATEG_REPLI)+'|'+personneDepense(b); m[kk] = (m[kk]||0)+b.montant; } });
    planMemo.set(k, m);
  }
  return planMemo.get(k);
}
// Personnes suivies par une ligne personnelle pour une catégorie.
const personnesSuivies = c => new Set(planLignes().filter(x=>x.personne && (x.categs||[]).includes(c)).map(x=>x.personne));
function planActivite(ym, l) {
  const parP = planDepensesPersonneMois(ym);
  return (l.categs||[]).reduce((s,c)=>{
    if (l.personne) return s + (parP[c+'|'+l.personne]||0);
    // Ligne du foyer : tout, sauf ce que suivent les lignes personnelles de cette catégorie.
    let v = planDepensesMois(ym)[c]||0;
    personnesSuivies(c).forEach(p=>{ v -= parP[c+'|'+p]||0; });
    return s + v;
  }, 0);
}
// Report entrant et disponible d'une ligne pour un mois.
function planReport(ym, l) {
  const debut = planDebut();
  if (!debut || ym<=debut || (l.report||'aucun')==='aucun') return 0;
  const prec = planDispo(prevYm(ym), l);
  return l.report==='tout' ? prec : Math.max(0, prec);
}
function planDispo(ym, l) {
  const k = l.id+'|'+ym;
  if (planMemo.has(k)) return planMemo.get(k);
  const debut = planDebut();
  const v = (!debut || ym<debut) ? 0 : centimes(planReport(ym, l) + planAlloc(ym, l.id) - planActivite(ym, l));
  planMemo.set(k, v);
  return v;
}

// Revenus attendus : saisie du mois, sinon revenus récurrents actifs ce mois-là, sinon moyenne des 3 derniers mois.
function revenusRecurrentsMois(ym) {
  return getRecurrents().filter(r=>(r.type||'revenu')==='revenu' && r.montant>0 && r.fromYear && r.fromMonth
    && `${r.fromYear}-${pad2(r.fromMonth)}`<=ym && !(r.toYear && r.toMonth && `${r.toYear}-${pad2(r.toMonth)}`<ym)
    && compteDansBudget(r.compteId)).reduce((s,r)=>s+r.montant, 0);
}
function revenusMoyens3Mois(ym) {
  let m = ym, total = 0, n = 0;
  for (let i=0; i<3; i++) {
    m = prevYm(m);
    const v = getBudgetOps().filter(b=>b.type==='revenu' && b.date && b.date.startsWith(m)).reduce((s,b)=>s+b.montant, 0);
    if (v>0) { total += v; n++; }
  }
  return n ? total/n : 0;
}
function revenusAttendus(ym) {
  const p = getPlan();
  if (p && p.revenus && p.revenus[ym]>0) return {montant:p.revenus[ym], source:'saisi'};
  const rec = revenusRecurrentsMois(ym);
  if (rec>0) return {montant:rec, source:'récurrents'};
  return {montant:revenusMoyens3Mois(ym), source:'moyenne 3 mois'};
}
// Épargne programmée (compte du budget → livret) : à réserver avant d'allouer.
// Versements programmés sur une assurance-vie depuis un compte du budget : réservés de la même façon.
const epargneProgrammeeMois = () => epargneCibles().filter(a=>a.mensuel>0 && compteExiste(a.compteSourceId) && compteDansBudget(a.compteSourceId))
  .reduce((s,a)=>s+a.mensuel, 0)
  + (state.assurancesVie||[]).filter(c=>assvProgrammeValide(c) && c.programme.compteId && compteExiste(c.programme.compteId) && compteDansBudget(c.programme.compteId))
    .reduce((s,c)=>s+c.programme.montant, 0);

// ── Synthèse du mois et contrôles de cohérence ──
function planSynthese(ym) {
  const lignes = planLignes().map(l=>{
    const alloue = planAlloc(ym, l.id), activite = planActivite(ym, l), report = planReport(ym, l);
    return {l, alloue, activite, report, dispo: report + alloue - activite};
  });
  const sum = k => lignes.reduce((s,x)=>s+x[k], 0);
  // Dépense hors budget : ni une ligne du foyer, ni une ligne de sa personne ne suit sa catégorie.
  const foyer = new Set(planLignes().filter(l=>!l.personne).flatMap(l=>l.categs||[]));
  const hors = Object.create(null);
  Object.entries(planDepensesPersonneMois(ym)).forEach(([k,v])=>{
    const i = k.lastIndexOf('|'), c = k.slice(0,i), p = k.slice(i+1);
    if (v>0 && !foyer.has(c) && !personnesSuivies(c).has(p)) hors[c] = (hors[c]||0) + v;
  });
  const nonBudgete = Object.entries(hors).sort((a,b)=>b[1]-a[1]);
  const rev = revenusAttendus(ym), epargne = epargneProgrammeeMois();
  const alloue = sum('alloue');
  return {lignes, alloue, activite:sum('activite'), report:sum('report'), dispo:sum('dispo'),
    depassements: lignes.filter(x=>x.dispo<-0.005), nonBudgete, rev, epargne, reste: rev.montant - alloue - epargne,
    revReels: getBudgetOps().filter(b=>b.type==='revenu' && b.date && b.date.startsWith(ym)).reduce((s,b)=>s+b.montant, 0)};
}
function planControles(ym, s) {
  const out = [];
  // Foyer : les comptes d'autres membres sont suivis, mais un compte joint ne compte que pour votre part.
  if (foyerActif() && state.comptes.some(c=>!['moi','commun'].includes(titulaireDe(c))) && comptesJoints().some(c=>!jointFoyer(c)))
    out.push({niv:'warn', txt:`Le compte joint ne compte que pour votre part, alors que les comptes d'autres membres du foyer sont suivis : ses dépenses sont sous-estimées. Mettez son titulaire sur « Commun » (page Famille).`});
  if (s.reste < -0.5) out.push({niv:'danger', txt:`Le budget dépasse les revenus attendus de <strong>${fmt(-s.reste,0)}</strong> (alloué ${fmt(s.alloue,0)} + épargne programmée ${fmt(s.epargne,0)} pour ${fmt(s.rev.montant,0)} de revenus).`});
  else if (s.reste > 0.5 && s.rev.montant>0) out.push({niv:'info', txt:`<strong>${fmt(s.reste,0)}</strong> de revenus attendus ne sont pas encore attribués : à allouer à une ligne ou à laisser en épargne.`});
  // Prélèvements fixes (récurrents, mensualités de crédit prélevées automatiquement) : chaque dépense fixe
  // doit tomber dans une ligne qui la couvre.
  const parLigne = new Map(), orphelins = [];
  getRecurrents().filter(r=>r.type==='depense' && r.montant>0 && r.fromYear && r.fromMonth
    && `${r.fromYear}-${pad2(r.fromMonth)}`<=ym && !(r.toYear && r.toMonth && `${r.toYear}-${pad2(r.toMonth)}`<ym) && compteDansBudget(r.compteId))
    .concat((state.passifs||[]).filter(p=>p.compteId && p.mensualite>0 && p.crd>0 && compteDansBudget(p.compteId))
      .map(p=>({label:`Échéance ${p.label}`, montant:p.mensualite, categ:p.categPrelev||'Banque', compteId:p.compteId})))
    .forEach(r=>{
      const pers = r.compteId ? titulaireDe(state.comptes.find(c=>c.id===r.compteId)) : 'moi';
      const avecCateg = planLignes().filter(x=>(x.categs||[]).includes(r.categ||CATEG_REPLI));
      const l = avecCateg.find(x=>x.personne===pers) || avecCateg.find(x=>!x.personne);
      if (!l) { orphelins.push(r); return; }
      parLigne.set(l.id, {l, total:(parLigne.get(l.id)?.total||0)+r.montant});
    });
  orphelins.forEach(r=>out.push({niv:'warn', txt:`Dépense fixe « ${esc(r.label)} » (${fmt(r.montant,0)}/mois, ${esc(r.categ||CATEG_REPLI)}) rattachée à aucune ligne.`}));
  parLigne.forEach(({l, total})=>{
    const a = planAlloc(ym, l.id);
    if (a + 0.5 < total) out.push({niv:'warn', txt:`<strong>${esc(l.nom)}</strong> : ${fmt(total,0)} de prélèvements fixes pour ${fmt(a,0)} alloués.`});
  });
  if (s.nonBudgete.length) {
    const tot = s.nonBudgete.reduce((t,[,v])=>t+v, 0);
    out.push({niv:'warn', txt:`${fmt(tot,0)} de dépenses hors de toute ligne : ${s.nonBudgete.slice(0,4).map(([c,v])=>`${esc(c)} ${fmt(v,0)}`).join(', ')}${s.nonBudgete.length>4?'…':''}.`});
  }
  s.depassements.slice(0,3).forEach(x=>out.push({niv:'danger', txt:`<strong>${esc(x.l.nom)}</strong> dépassée de ${fmt(-x.dispo,0)}.`}));
  return out;
}

// ═══════════════════════════════════════
//  Création du plan
// ═══════════════════════════════════════
const PLAN_GROUPES_DEFAUT = [
  {nom:'Charges fixes', categs:['Loyer / Logement','Assurance','Abonnement','Banque','Santé']},
  {nom:'Vie courante', categs:['Alimentation','Transport','Carburant','Pressing']},
  {nom:'Loisirs & envies', categs:['Restaurant','Bar / Café','Loisirs','Shopping','Voyage']},
  {nom:'Divers', categs:[]},
];
// Moyenne mensuelle des 3 derniers mois complets, par catégorie.
function moyenne3MoisCateg(ym) {
  const m = Object.create(null);
  let mois = ym;
  for (let i=0; i<3; i++) { mois = prevYm(mois); Object.entries(planDepensesMois(mois)).forEach(([c,v])=>{ m[c] = (m[c]||0)+v/3; }); }
  return m;
}
// Montant de départ d'une catégorie : moyenne des 3 derniers mois complets, sinon moyenne mensuelle sur 12 mois.
function suggestionCateg(ym) {
  const m3 = moyenne3MoisCateg(ym), m12 = Object.create(null);
  let mois = ym;
  for (let i=0; i<12; i++) { mois = prevYm(mois); Object.entries(planDepensesMois(mois)).forEach(([c,v])=>{ m12[c] = (m12[c]||0)+v/12; }); }
  const out = Object.create(null);
  new Set([...Object.keys(m3), ...Object.keys(m12)]).forEach(c=>{ out[c] = m3[c]>0 ? m3[c] : m12[c]; });
  return out;
}
function creerPlanBudget(depuisHistorique) {
  planMemo = new Map();
  const ym = planMois();
  const moy = suggestionCateg(ym), prev = state.budgetPrevisionnel||{};
  const pris = new Set(), groupes = [], alloc = {};
  // Une ligne par catégorie utilisée sur 12 mois (ou prévue) ; Virement et Épargne ne sont pas des dépenses
  // de consommation. Sans aucun historique, toutes les catégories sont proposées à 0.
  const historique = Object.values(moy).some(v=>v>0) || Object.values(prev).some(v=>v>0);
  const utile = c => !['Virement','Épargne'].includes(c) && (!depuisHistorique || !historique || moy[c]>0 || prev[c]>0);
  PLAN_GROUPES_DEFAUT.forEach(gd=>{
    const categs = gd.nom==='Divers' ? CATEG_DEPENSE.filter(c=>!pris.has(c) && !PLAN_GROUPES_DEFAUT.some(x=>x.categs.includes(c))) : gd.categs.filter(c=>CATEG_DEPENSE.includes(c));
    const lignes = categs.filter(utile).map(c=>{
      pris.add(c);
      const l = {id:uid(), nom:c, categs:[c], report: gd.nom==='Charges fixes' ? 'aucun' : 'surplus'};
      const v = prev[c]>0 ? prev[c] : (depuisHistorique ? arrondi10(moy[c]||0) : 0);
      if (v>0) alloc[l.id] = v;
      return l;
    });
    if (lignes.length || gd.nom!=='Divers') groupes.push({id:uid(), nom:gd.nom, lignes});
  });
  state.budgetPlan = {groupes, alloc:{[ym]:alloc}, revenus:{}, notes:{}};
  notify(depuisHistorique ? 'Budget créé à partir de vos dépenses des 3 derniers mois' : 'Budget créé');
  renderAll();
}

// ═══════════════════════════════════════
//  Modifications
// ═══════════════════════════════════════
// Écrire l'alloué d'un mois fige d'abord les montants hérités : le mois devient autonome et les mois
// suivants sans saisie le reprennent.
function setPlanAlloc(id, valeur) {
  const p = getPlan(); if (!p) return;
  const ym = planMois(), v = Math.max(0, Math.round((parseFloat(valeur)||0)*100)/100);
  if (!p.alloc) p.alloc = {};
  const mois = {...planAllocMois(ym)};
  if (v>0) mois[id] = v; else delete mois[id];
  p.alloc[ym] = mois;
  renderAll();
}
function setPlanRevenus(valeur) {
  const p = getPlan(); if (!p) return;
  if (!p.revenus) p.revenus = {};
  const v = parseFloat(valeur);
  if (v>0) p.revenus[planMois()] = Math.round(v*100)/100; else delete p.revenus[planMois()];
  renderAll();
}
function setPlanNote(txt) {
  const p = getPlan(); if (!p) return;
  if (!p.notes) p.notes = {};
  const t = String(txt||'').slice(0,1000);
  if (t.trim()) p.notes[planMois()] = t; else delete p.notes[planMois()];
  scheduleCloudSave();
}
function planCopierMoisPrecedent() {
  const p = getPlan(); if (!p) return;
  const ym = planMois();
  p.alloc[ym] = {...planAllocMois(prevYm(ym))};
  notify('Montants du mois précédent repris'); renderAll();
}
function planPreRemplirMoyenne() {
  const p = getPlan(); if (!p) return;
  const ym = planMois();
  if (!confirm('Remplacer l\'alloué de chaque ligne par la moyenne de ses dépenses des 3 derniers mois (à défaut, des 12 derniers mois), arrondie à 10 € ?')) return;
  planMemo = new Map();
  const moy = suggestionCateg(ym), mois = {};
  planLignes().forEach(l=>{ const v = arrondi10((l.categs||[]).reduce((s,c)=>s+(moy[c]||0), 0)); if (v>0) mois[l.id] = v; });
  p.alloc[ym] = mois;
  renderAll();
}
function planChangerMois(delta) {
  let ym = planMois();
  ym = delta>0 ? nextYm(ym) : prevYm(ym);
  planYm = ym; renderPlanBudget();
}
function planMoisCourant() { planYm = null; renderPlanBudget(); }
function togglePlanGroupe(id) { if (planGroupesReplies.has(id)) planGroupesReplies.delete(id); else planGroupesReplies.add(id); renderPlanBudget(); }

// ── Modale ligne ──
function openPlanLigne(ligneId, groupeId) {
  const p = getPlan(); if (!p) return;
  const l = planLignes().find(x=>x.id===ligneId);
  document.getElementById('plTitle').textContent = l ? 'Modifier la ligne' : 'Nouvelle ligne';
  document.getElementById('plId').value = l ? l.id : '';
  document.getElementById('plNom').value = l ? l.nom : '';
  document.getElementById('plGroupe').innerHTML = p.groupes.map(g=>`<option value="${esc(g.id)}"${(l?l.groupe.id:groupeId)===g.id?' selected':''}>${esc(g.nom)}</option>`).join('');
  document.getElementById('plReport').value = l ? (l.report||'aucun') : 'surplus';
  // Personne (foyer) : la liste des catégories indique les lignes de la même personne.
  const selP = document.getElementById('plPersonne');
  selP.innerHTML = '<option value="">Tout le foyer</option>' + [...foyerMembres().map(m=>[m.id, m.prenom]), ['commun','Commun']]
    .map(([v,n])=>`<option value="${esc(v)}">${esc(n)}</option>`).join('');
  selP.value = l?.personne || '';
  selP.closest('.form-group').style.display = foyerActif() || l?.personne ? '' : 'none';
  planLigneCategs(l);
  document.getElementById('plDeleteBtn').style.display = l ? '' : 'none';
  openModal('modalPlanLigne');
}
function planLigneCategs(l) {
  if (l===undefined) { const id = document.getElementById('plId').value; l = planLignes().find(x=>x.id===id) || null; }
  const pers = document.getElementById('plPersonne').value || '';
  const coches = new Set([...document.querySelectorAll('#plCategs input:checked')].map(i=>i.value));
  const proprio = Object.create(null);
  planLignes().filter(x=>(x.personne||'')===pers).forEach(x=>(x.categs||[]).forEach(c=>{ proprio[c] = x; }));
  const premiere = !document.querySelector('#plCategs input');
  document.getElementById('plCategs').innerHTML = CATEG_DEPENSE.map(c=>{
    const o = proprio[c], mien = l && o && o.id===l.id;
    const coche = premiere ? mien : coches.has(c);
    return `<label class="pl-categ"><input type="checkbox" value="${esc(c)}" ${coche?'checked':''}>
      <span class="set-dot" style="background:${categColor(c)||'#95a5a6'}"></span>${esc(c)}${o && !mien ? `<small>${esc(o.nom)}</small>` : ''}</label>`;
  }).join('');
}
function savePlanLigne() {
  const p = getPlan(); if (!p) return;
  const id = document.getElementById('plId').value;
  const nom = document.getElementById('plNom').value.trim().slice(0,60);
  const categs = [...document.querySelectorAll('#plCategs input:checked')].map(i=>i.value);
  const groupe = p.groupes.find(g=>g.id===document.getElementById('plGroupe').value);
  if (!nom) { notify('Nom requis', true); return; }
  if (!groupe) { notify('Groupe requis', true); return; }
  const ligne = {id: id||uid(), nom, categs, report: document.getElementById('plReport').value in REPORTS ? document.getElementById('plReport').value : 'aucun'};
  const personne = document.getElementById('plPersonne').value;
  if (personne && (personne==='commun' || foyerMembre(personne))) ligne.personne = personne;
  // Une catégorie n'appartient qu'à une ligne de la même personne : on la retire des autres.
  p.groupes.forEach(g=>{
    g.lignes = g.lignes.filter(x=>x.id!==ligne.id);
    g.lignes.forEach(x=>{ if ((x.personne||'')===(ligne.personne||'')) x.categs = (x.categs||[]).filter(c=>!categs.includes(c)); });
  });
  // Modification dans le même groupe : la ligne garde sa place ; sinon elle va en fin de groupe.
  const avant = id ? planOrdreAvantEdition : null;
  if (avant && avant.groupeId===groupe.id) groupe.lignes.splice(Math.min(avant.index, groupe.lignes.length), 0, ligne);
  else groupe.lignes.push(ligne);
  closeModal('modalPlanLigne');
  renderAll();
}
let planOrdreAvantEdition = null;
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-pl-edit]');
  if (!b) return;
  const p = getPlan(); if (!p) return;
  const id = b.dataset.plEdit;
  p.groupes.forEach(g=>{ const i = g.lignes.findIndex(x=>x.id===id); if (i>=0) planOrdreAvantEdition = {groupeId:g.id, index:i}; });
  openPlanLigne(id);
});
function deletePlanLigne() {
  const p = getPlan(); const id = document.getElementById('plId').value;
  if (!p || !id || !confirm('Supprimer cette ligne ? Ses catégories ne seront plus budgétées (les opérations ne changent pas).')) return;
  p.groupes.forEach(g=>{ g.lignes = g.lignes.filter(x=>x.id!==id); });
  Object.values(p.alloc||{}).forEach(m=>{ delete m[id]; });
  closeModal('modalPlanLigne'); renderAll();
}
// ── Groupes ──
function openPlanGroupe(id) {
  const g = getPlan()?.groupes.find(x=>x.id===id);
  document.getElementById('pgTitle').textContent = g ? 'Modifier le groupe' : 'Nouveau groupe';
  document.getElementById('pgId').value = g ? g.id : '';
  document.getElementById('pgNom').value = g ? g.nom : '';
  document.getElementById('pgDeleteBtn').style.display = g ? '' : 'none';
  openModal('modalPlanGroupe');
}
function savePlanGroupe() {
  const p = getPlan(); if (!p) return;
  const id = document.getElementById('pgId').value, nom = document.getElementById('pgNom').value.trim().slice(0,40);
  if (!nom) { notify('Nom requis', true); return; }
  const g = p.groupes.find(x=>x.id===id);
  if (g) g.nom = nom; else p.groupes.push({id:uid(), nom, lignes:[]});
  closeModal('modalPlanGroupe'); renderAll();
}
function deletePlanGroupe() {
  const p = getPlan(); const id = document.getElementById('pgId').value;
  const g = p && p.groupes.find(x=>x.id===id);
  if (!g) return;
  if (!confirm(g.lignes.length ? `Supprimer le groupe et ses ${g.lignes.length} ligne(s) ?` : 'Supprimer ce groupe ?')) return;
  const ids = new Set(g.lignes.map(l=>l.id));
  p.groupes = p.groupes.filter(x=>x.id!==id);
  Object.values(p.alloc||{}).forEach(m=>Object.keys(m).forEach(k=>{ if (ids.has(k)) delete m[k]; }));
  closeModal('modalPlanGroupe'); renderAll();
}
function deplacerPlanGroupe(id, dir) {
  const p = getPlan(); if (!p) return;
  const i = p.groupes.findIndex(g=>g.id===id), j = i+dir;
  if (i<0 || j<0 || j>=p.groupes.length) return;
  [p.groupes[i], p.groupes[j]] = [p.groupes[j], p.groupes[i]];
  renderAll();
}
function reinitialiserPlanBudget() {
  if (!confirm('Supprimer tout le budget (groupes, lignes, montants alloués) ? Les opérations ne sont pas touchées.')) return;
  state.budgetPlan = null; renderAll();
}

// ═══════════════════════════════════════
//  Rendu
// ═══════════════════════════════════════
let chartPlanHisto = null;
const libMois = ym => `${MOIS_LONG[+ym.slice(5,7)]} ${ym.slice(0,4)}`;
function pillDispo(v) {
  const cls = v < -0.005 ? 'neg' : v > 0.005 ? 'pos' : 'zero';
  return `<span class="pl-pill ${cls}">${v<-0.005?'−':''}${fmt(Math.abs(v))}</span>`;
}
function renderPlanBudget() {
  const root = document.getElementById('plan');
  if (!root) return;
  planMemo = new Map();
  const ym = planMois(), courant = today().slice(0,7);
  document.getElementById('planMoisLabel').textContent = libMois(ym);
  document.getElementById('planMoisBadge').style.display = ym===courant ? '' : 'none';
  const jours = daysInMonth(ym), info = document.getElementById('planMoisInfo');
  info.textContent = ym===courant ? `Jour ${+today().slice(8,10)} sur ${jours} · ${jours-+today().slice(8,10)} j restant${jours-+today().slice(8,10)>1?'s':''}`
    : ym<courant ? 'Mois terminé' : 'Mois à venir';
  document.getElementById('planRetourBtn').style.display = ym===courant ? 'none' : '';
  const p = getPlan();
  const vide = document.getElementById('planVide'), contenu = document.getElementById('planContenu');
  vide.style.display = p ? 'none' : '';
  contenu.style.display = p ? '' : 'none';
  document.getElementById('planOutils').style.display = p ? '' : 'none';
  if (!p) {
    const nbMois = new Set(getBudgetOps().filter(b=>b.type==='depense').map(b=>b.date.slice(0,7))).size;
    document.getElementById('planVideHint').textContent = nbMois
      ? `Une ligne par catégorie de dépense utilisée, montants pré-remplis avec la moyenne de vos 3 derniers mois. Tout reste modifiable.`
      : `Ajoutez d'abord quelques opérations, ou partez d'un budget vide.`;
    return;
  }
  const s = planSynthese(ym);
  const byId = new Map(s.lignes.map(x=>[x.l.id, x]));
  // KPI
  document.getElementById('plKpiAlloue').textContent = fmt(s.alloue);
  document.getElementById('plKpiActivite').textContent = fmt(s.activite);
  const kd = document.getElementById('plKpiDispo'); kd.textContent = fmt(s.dispo); kd.className = 'card-value '+(s.dispo>=0?'green':'red');
  const depTot = s.depassements.reduce((t,x)=>t-x.dispo, 0);
  const kx = document.getElementById('plKpiDepassement'); kx.textContent = depTot>0 ? '−'+fmt(depTot) : fmt(0); kx.className = 'card-value '+(depTot>0?'red':'');
  document.getElementById('plKpiDepassementSub').textContent = s.depassements.length ? `${s.depassements.length} ligne${s.depassements.length>1?'s':''} dépassée${s.depassements.length>1?'s':''}` : 'Aucune ligne dépassée';
  const kr = document.getElementById('plKpiReste'); kr.textContent = fmt(s.reste); kr.className = 'card-value '+(s.reste<-0.5?'red':'');
  document.getElementById('plKpiResteSub').textContent = `Revenus attendus ${fmt(s.rev.montant,0)} (${s.rev.source})`;

  // Tableau
  const passe = ym<courant, enCours = ym===courant;
  const lignesHtml = p.groupes.map((g, gi)=>{
    const xs = g.lignes.map(l=>byId.get(l.id)).filter(Boolean);
    const tot = k => xs.reduce((t,x)=>t+x[k], 0);
    const replie = planGroupesReplies.has(g.id);
    const head = `<tr class="pl-group">
      <td><button type="button" class="pl-chev" data-onclick="togglePlanGroupe('${g.id}')" aria-label="Replier">${ic(replie?'chevron-right':'chevron-down')}</button>
        <span class="pl-group-name">${esc(g.nom)}</span>
        <button type="button" class="icon-btn pl-mini" data-onclick="openPlanLigne(null,'${g.id}')" title="Ajouter une ligne">${ic('plus')}</button></td>
      <td class="pl-num">${fmt(tot('alloue'),0)}</td><td class="pl-num pl-muted">${tot('activite')>0?'−':''}${fmt(tot('activite'),0)}</td>
      <td class="pl-num" style="color:${tot('dispo')<-0.005?'var(--red)':'var(--green)'}">${fmt(tot('dispo'),0)}</td>
      <td class="pl-actions"><button type="button" class="icon-btn pl-mini" data-onclick="deplacerPlanGroupe('${g.id}',-1)" ${gi===0?'disabled':''} title="Monter">${ic('chevron-up')}</button><button type="button" class="icon-btn pl-mini" data-onclick="openPlanGroupe('${g.id}')" title="Modifier le groupe">${ic('pencil')}</button></td>
    </tr>`;
    if (replie) return head;
    const rows = xs.map(x=>{
      const base = Math.max(0, x.report) + x.alloue, pct = base>0 ? x.activite/base*100 : (x.activite>0?100:0);
      let etat;
      if (x.dispo < -0.005) etat = `<span style="color:var(--red)">Dépassé de ${fmt(-x.dispo)}</span> · ${fmt(x.activite)} sur ${fmt(base)}`;
      else if (base<=0 && x.activite<=0) etat = '<span class="pl-muted">Non financé</span>';
      else if (x.activite<=0) etat = `<span style="color:var(--green)">${ic('check')} Financé</span>`;
      else etat = `${fmtPct(Math.min(pct,100),0)} utilisés · ${fmt(x.activite)} sur ${fmt(base)}`;
      // Repère du rythme : part du mois écoulée (mois en cours seulement).
      const rythme = enCours ? Math.min(100, (+today().slice(8,10))/jours*100) : null;
      return `<tr class="pl-line">
        <td><div class="pl-line-head"><span class="pl-line-name">${esc(x.l.nom)}</span>
          ${x.l.personne ? `<span class="pl-tag pl-personne" title="Dépenses des comptes de cette personne seulement"><span class="famille-pastille sm" style="background:${couleurTitulaire(x.l.personne)}"></span> ${esc(nomTitulaire(x.l.personne))}</span>` : ''}
          ${REPORT_COURT[x.l.report||'aucun'] ? `<span class="pl-tag">${REPORT_COURT[x.l.report]}</span>` : ''}
          ${x.report ? `<span class="pl-tag" title="Report du mois précédent">${x.report>0?'+':'−'}${fmt(Math.abs(x.report),0)} reporté</span>` : ''}
          <span class="pl-line-etat">${etat}</span></div>
          <div class="pl-bar"><span class="${x.dispo<-0.005?'over':pct>=100?'full':''}" style="width:${Math.min(100,pct)}%"></span>${rythme!==null?`<i style="left:${rythme}%" title="Jour du mois"></i>`:''}</div>
          ${(x.l.categs||[]).length ? '' : '<div class="pl-muted" style="font-size:11px;margin-top:3px">Aucune catégorie : activité toujours nulle</div>'}</td>
        <td class="pl-num"><input type="number" class="pl-input" min="0" step="10" value="${x.alloue?Math.round(x.alloue*100)/100:''}" placeholder="0" data-pl-alloc="${esc(x.l.id)}" aria-label="Alloué ${esc(x.l.nom)}"></td>
        <td class="pl-num pl-muted">${x.activite>0?'−':''}${fmt(x.activite)}</td>
        <td class="pl-num">${pillDispo(x.dispo)}</td>
        <td class="pl-actions"><button type="button" class="icon-btn pl-mini" data-pl-edit="${esc(x.l.id)}" title="Modifier la ligne">${ic('more')}</button></td>
      </tr>`;
    }).join('');
    return head + (rows || `<tr><td colspan="5" class="pl-muted" style="padding:10px 14px 14px 40px;font-size:12px">Aucune ligne — <button type="button" class="link-btn" data-onclick="openPlanLigne(null,'${g.id}')">ajouter une ligne</button></td></tr>`);
  }).join('');
  document.getElementById('planTbody').innerHTML = lignesHtml;
  document.getElementById('planTfoot').innerHTML = `<tr><td>Total · ${s.lignes.length} ligne${s.lignes.length>1?'s':''}</td><td class="pl-num">${fmt(s.alloue,0)}</td><td class="pl-num pl-muted">${s.activite>0?'−':''}${fmt(s.activite,0)}</td><td class="pl-num" style="color:${s.dispo<0?'var(--red)':'var(--green)'}">${fmt(s.dispo,0)}</td><td></td></tr>`;

  // Panneau : aperçu
  document.getElementById('planApercu').innerHTML = `
    <div class="pl-row"><span>Reporté</span><span>${fmt(s.report)}</span></div>
    <div class="pl-row"><span>+ Alloué</span><span>${fmt(s.alloue)}</span></div>
    <div class="pl-row"><span>− Activité</span><span>${fmt(s.activite)}</span></div>
    <div class="pl-row pl-row-total"><span>= Disponible</span><span>${pillDispo(s.dispo)}</span></div>`;
  // Panneau : revenus et reste à attribuer
  const revSaisi = p.revenus && p.revenus[ym]>0;
  document.getElementById('planRevenus').innerHTML = `
    <div class="pl-row"><span>Revenus attendus <small>${esc(s.rev.source)}</small></span>
      <input type="number" class="pl-input" min="0" step="50" value="${revSaisi?p.revenus[ym]:''}" placeholder="${Math.round(s.rev.montant)}" data-onchange="setPlanRevenus(this.value)" aria-label="Revenus attendus" title="Vide = estimation automatique"></div>
    <div class="pl-row"><span>− Alloué aux lignes</span><span>${fmt(s.alloue)}</span></div>
    <div class="pl-row"><span>− Épargne programmée</span><span>${fmt(s.epargne)}</span></div>
    <div class="pl-row pl-row-total"><span>= Reste à attribuer</span><span style="color:${s.reste<-0.5?'var(--red)':'var(--text)'}">${fmt(s.reste)}</span></div>
    <div class="pl-row pl-muted" style="font-size:11px"><span>Revenus reçus ${passe?'sur le mois':'à ce jour'}</span><span>${fmt(s.revReels)}</span></div>`;
  // Panneau : contrôles
  const ctrl = planControles(ym, s);
  const icone = {danger:ic('alert-circle','ic-danger'), warn:ic('alert','ic-warn'), info:ic('info','ic-info')};
  document.getElementById('planControles').innerHTML = ctrl.length
    ? ctrl.map(c=>`<div class="pl-ctrl">${icone[c.niv]}<span>${c.txt}</span></div>`).join('')
    : `<div class="pl-ctrl">${ic('check','ic-ok')}<span>Budget cohérent : revenus couverts, dépenses fixes financées, aucune dépense hors budget.</span></div>`;
  // Panneau : note
  const note = document.getElementById('planNote');
  if (document.activeElement!==note) note.value = (p.notes && p.notes[ym]) || '';
  // Panneau : alloué vs dépensé sur 6 mois
  const mois = []; let m = ym;
  for (let i=0; i<6; i++) { mois.unshift(m); m = prevYm(m); }
  const debut = planDebut();
  const alloues = mois.map(x=>debut && x>=debut ? planLignes().reduce((t,l)=>t+planAlloc(x, l.id), 0) : 0);
  const depenses = mois.map(x=>planLignes().reduce((t,l)=>t+planActivite(x, l), 0));
  if (chartPlanHisto) { chartPlanHisto.destroy(); chartPlanHisto = null; }
  const ctx = document.getElementById('chartPlanHisto');
  if (ctx) {
    const cText3 = cssVar('--text3','#8b93a8'), mono = {family:'DM Mono', size:10}, acc = cssVar('--gold','#5b8def'), red = cssVar('--red','#ef4444');
    chartPlanHisto = new Chart(ctx.getContext('2d'), {type:'bar',
      data:{labels:mois.map(x=>MOIS_LONG[+x.slice(5,7)].slice(0,4)+'.'), datasets:[
        {label:'Alloué', data:alloues, backgroundColor:'rgba(127,127,127,.25)', borderRadius:4},
        {label:'Dépensé', data:depenses, backgroundColor:depenses.map((d,i)=>alloues[i]>0 && d>alloues[i]?red:acc), borderRadius:4}]},
      options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{labels:{color:cText3, font:mono, boxWidth:10}},
        tooltip:{callbacks:{label:c=>` ${c.dataset.label} : ${fmt(c.parsed.y)}`}}},
        scales:{x:{grid:{display:false}, ticks:{color:cText3, font:mono}}, y:{grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:mono, callback:v=>fmt(v,0)}}}}});
  }
  const totA = alloues.reduce((a,b)=>a+b,0), totD = depenses.reduce((a,b)=>a+b,0);
  document.getElementById('planHistoSub').textContent = totA>0 ? `${fmtPct(totD/totA*100,0)} de l'alloué dépensé en moyenne sur 6 mois` : '';
}
document.addEventListener('change', e=>{
  const id = e.target.dataset && e.target.dataset.plAlloc;
  if (id) setPlanAlloc(id, e.target.value);
});
