// ═══════════════════════════════════════
//  Journal des dépenses/revenus : catégories, CRUD, rendu du tableau, sélection
// ═══════════════════════════════════════
function updateCategChips() {
  const type = document.getElementById('bType').value;
  const list = type==='depense' ? CATEG_DEPENSE : CATEG_REVENU;
  const chips = document.getElementById('categChips');
  const cur = document.getElementById('bCateg').value;
  // Noms saisis par l'utilisateur : passés par data-categ (jamais dans le code de l'onclick) et échappés.
  chips.innerHTML = list.map(c=>`<span class="categ-chip${c===cur?' sel':''}" data-action="choisirCateg" data-categ="${esc(c)}"><span class="set-dot" style="background:${categColor(c)||'var(--text3)'};width:8px;height:8px"></span>${esc(c)}</span>`).join('')
    + `<button type="button" class="categ-chip categ-chip-edit" data-onclick="closeModal('modalBudget');openSettings('categories')" title="Ajouter ou modifier les catégories">${ic('pencil')} Gérer</button>`;
  // Remboursement : seulement pour un revenu ; liste des catégories de dépense.
  const groupe = document.getElementById('bRembourseGroup'), sel = document.getElementById('bRembourse');
  if (groupe && sel) {
    groupe.style.display = type==='revenu' ? '' : 'none';
    const actuel = sel.value;
    sel.innerHTML = '<option value="">Non : c\'est un revenu</option>'
      + [...new Set([...CATEG_DEPENSE, actuel].filter(Boolean))].map(c=>`<option value="${esc(c)}">Oui : ${esc(c)}</option>`).join('');
    sel.value = actuel;
  }
  if (typeof majChampJoint==='function') majChampJoint(); // compte joint (js/joint.js)
}
// Choisir la catégorie « Remboursement » propose directement de préciser la dépense remboursée.
function selectChipRemboursement(val) {
  const sel = document.getElementById('bRembourse');
  if (val==='Remboursement' && sel && !sel.value) sel.focus();
}
function selectChip(el, val) {
  document.querySelectorAll('.categ-chip').forEach(c=>c.classList.remove('sel'));
  el.classList.add('sel');
  document.getElementById('bCateg').value = val;
  selectChipRemboursement(val);
  if (typeof majChampJointAuto==='function') majChampJointAuto(); // « Virement reçu » sur un compte joint (js/joint.js)
}

// ═══════════════════════════════════════
//  BUDGET — CRUD
// ═══════════════════════════════════════
let editBudgetId = null;

function openAddBudget() {
  editBudgetId = null;
  document.getElementById('budgetModalTitle').textContent = 'Nouvelle Opération';
  ['bLabel','bDetail','bCateg','bMontant'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('bDate').value = today();
  document.getElementById('bType').value = 'depense';
  document.getElementById('bRembourse').value = '';
  updateCategChips();
  populateCompteSelects();
  document.getElementById('bCompte').value = '';
  majChampJoint('');
  openModal('modalBudget');
}

function saveBudget() {
  const label    = document.getElementById('bLabel').value.trim();
  const detail   = csvCleanLabel(document.getElementById('bDetail').value, CSV_DETAIL_MAX);
  const categ    = document.getElementById('bCateg').value.trim();
  const montant  = centimes(parseFloat(String(document.getElementById('bMontant').value).replace(',','.')));
  const type     = document.getElementById('bType').value;
  const date     = document.getElementById('bDate').value;
  const compteId = document.getElementById('bCompte').value||null;
  const rembourse = type==='revenu' ? (document.getElementById('bRembourse').value||'') : '';
  const joint = lireChampJoint(type, compteId); // {jointPar} ou {partageJoint} (js/joint.js)
  if (!label||!montant||montant<=0){notify('Champs invalides',true);return;}
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)){notify('Date invalide',true);return;}
  const modif = !!editBudgetId;
  if (modif) {
    const b = state.budget.find(x=>x.id===editBudgetId);
    if (b) { Object.assign(b,{label,categ,montant,type,date,compteId}); if (rembourse) b.rembourse = rembourse; else delete b.rembourse;
      if (detail) b.detail = detail; else delete b.detail;
      delete b.jointPar; delete b.partageJoint; delete b.regulJoint; Object.assign(b, joint); }
    editBudgetId = null;
  } else {
    const op = {id:uid(),label,categ,montant,type,date,compteId, ...joint};
    if (rembourse) op.rembourse = rembourse;
    if (detail) op.detail = detail;
    state.budget.push(op);
  }
  closeModal('modalBudget');
  ['bLabel','bDetail','bCateg','bMontant'].forEach(id=>document.getElementById(id).value='');
  notify(modif?'Opération modifiée':'Opération enregistrée');
  renderAll();
}
function editBudget(id) {
  const b = state.budget.find(x=>x.id===id);
  if (!b) return;
  const origine = origineLiee(b);
  if (origine) { notify(`Cette opération se modifie depuis ${origine}`, true); return; }
  if (b.type==='virement') { openTransfert(id); return; }
  editBudgetId = id;
  document.getElementById('budgetModalTitle').textContent = 'Modifier l\'opération';
  document.getElementById('bType').value = b.type;
  document.getElementById('bCateg').value   = b.categ||'';
  updateCategChips(); // après bCateg : la catégorie actuelle apparaît sélectionnée
  document.getElementById('bRembourse').value = b.rembourse||'';
  populateCompteSelects();
  document.getElementById('bLabel').value   = b.label;
  document.getElementById('bDetail').value  = b.detail||'';
  document.getElementById('bMontant').value = b.montant;
  document.getElementById('bDate').value    = b.date;
  document.getElementById('bCompte').value  = b.compteId||'';
  majChampJoint(valeurChampJoint(b));
  openModal('modalBudget');
}
function deleteBudget(id) {
  const cible = state.budget.find(b=>b.id===id);
  if (cible && (cible._peaVenteId || cible._peaDivId || cible._peaAchatId || cible._avMvtId)) { notify(`Cette opération se supprime depuis ${origineLiee(cible)}`, true); return; }
  if (!confirm('Supprimer cette opération ?')) return;
  if (cible && cible._versementActif) retirerVirementDuLivret(cible); // défait aussi l'effet sur le livret
  defaireVirementPoches(cible); // virement vers / depuis un livret (js/transferts.js)
  state.budget = state.budget.filter(b=>b.id!==id);
  checkedOpIds.delete(id);
  renderAll();
}

// ═══════════════════════════════════════
//  BUDGET — RENDER
// ═══════════════════════════════════════
function getYears() {
  const y = [...new Set(state.budget.map(b=>b.date.slice(0,4)))].sort((a,b)=>b-a);
  return y.length ? y : [String(currentYear())];
}
// « all » = toutes les années : cumul depuis la première opération (pas d'onglets de mois).
const TOUTES_ANNEES = 'all';
const anneeFiltre = () => document.getElementById('filterBudgetYear')?.value || String(currentYear());
// Préfixe de date de la période affichée ('' = toutes les opérations).
function prefixePeriodeBudget() {
  const year = anneeFiltre();
  if (year===TOUTES_ANNEES) return '';
  return currentBudgetMonth==='all' ? year : `${year}-${currentBudgetMonth}`;
}
// Libellé de la période « toutes les années » : de la première à la dernière opération.
function libelleToutesAnnees(ops) {
  const dates = ops.map(b=>b.date).filter(Boolean).sort();
  if (!dates.length) return 'Depuis le début';
  const [a, z] = [dates[0].slice(0,4), dates[dates.length-1].slice(0,4)];
  return a===z ? `Depuis le début (${a})` : `Depuis le début (${a} – ${z})`;
}
function buildYearSelect() {
  const sel = document.getElementById('filterBudgetYear');
  const years = getYears();
  const cur = sel.value || String(currentYear());
  sel.innerHTML = `<option value="${TOUTES_ANNEES}" ${cur===TOUTES_ANNEES?'selected':''}>Toutes les années</option>`
    + years.map(y=>`<option value="${y}" ${y===cur?'selected':''}>${y}</option>`).join('');
}
function buildMonthTabs() {
  const year = anneeFiltre();
  const container = document.getElementById('monthTabs');
  if (year===TOUTES_ANNEES) { currentBudgetMonth = 'all'; container.innerHTML = ''; container.style.display = 'none'; return; }
  container.style.display = '';
  const months = [...new Set(state.budget.filter(b=>b.date.startsWith(year)).map(b=>b.date.slice(5,7)))].sort();
  const MOIS = ['','Jan','Fév','Mar','Avr','Mai','Jun','Jul','Aoû','Sep','Oct','Nov','Déc'];
  // Mois choisi absent de l'année affichée (changement d'année) : retour à « Tous » plutôt qu'une liste vide.
  if (currentBudgetMonth!=='all' && !months.includes(currentBudgetMonth)) currentBudgetMonth = 'all';
  const tabs = [{v:'all',l:'Tous'},...months.map(m=>({v:m,l:MOIS[parseInt(m)]}))];
  container.innerHTML = tabs.map(t=>`<div class="month-tab ${currentBudgetMonth===t.v?'active':''}" data-action="choisirMois" data-mois="${t.v}">${t.l}</div>`).join('');
}
function selectMonth(m, el) {
  currentBudgetMonth = m;
  document.querySelectorAll('.month-tab').forEach(t=>t.classList.remove('active'));
  el.classList.add('active');
  budgetFiltreChange();
}
// Opération d'une personne du foyer : son compte débité ou crédité est à elle (sans compte : « moi »).
function opDePersonne(b, t) {
  const tit = id => titulaireDe(state.comptes.find(c=>c.id===id));
  if (!b.compteId && !b.compteDestId) return t==='moi';
  return (b.compteId && tit(b.compteId)===t) || (b.compteDestId && tit(b.compteDestId)===t);
}
// Filtre « compte » de la liste des opérations : tous / comptes du budget / un compte / sans compte.
function buildCompteFilter() {
  const sel = document.getElementById('filterBudgetCompte');
  if (!sel) return 'all';
  const cur = sel.value || 'all';
  sel.innerHTML = '<option value="all">Tous les comptes</option><option value="budget">Comptes du budget</option>'
    + state.comptes.map(c=>`<option value="${esc(c.id)}">${esc(c.label)}${c.horsBudget?' (hors budget)':''}</option>`).join('')
    + '<option value="none">Sans compte</option>'
    + (foyerActif() ? `<optgroup label="Par personne">${[...foyerMembres().map(m=>[m.id, m.prenom]), ['commun','Commun']]
        .map(([v,l])=>`<option value="m:${esc(v)}">${esc(l)}</option>`).join('')}</optgroup>` : '');
  sel.value = [...sel.options].some(o=>o.value===cur) ? cur : 'all';
  return sel.value;
}
// Filtre « catégorie » : la valeur est « type|catégorie » (« Autre » dépense ≠ « Autre » revenu).
// Les options sont construites à partir des opérations déjà filtrées (année, mois, compte, type),
// avec leur nombre ; la catégorie choisie reste proposée (0) même si le mois affiché n'en contient pas.
const CATEG_FILTER_GROUPS = [
  {type:'depense', label:'Dépenses', ordre:CATEG_DEPENSE},
  {type:'revenu', label:'Revenus', ordre:CATEG_REVENU},
  {type:'virement', label:'Virements', ordre:[]},
];
const categOf = b => b.categ || 'Autre';
function buildCategFilter(items, typeFiltre) {
  const sel = document.getElementById('filterBudgetCateg');
  if (!sel) return null;
  let cur = sel.value || 'all';
  if (cur!=='all' && typeFiltre!=='all' && !cur.startsWith(typeFiltre+'|')) cur = 'all'; // type incompatible
  const counts = {};
  items.forEach(b=>{ const k = b.type+'|'+categOf(b); counts[k] = (counts[k]||0)+1; });
  if (cur!=='all' && !counts[cur]) counts[cur] = 0;
  const groups = CATEG_FILTER_GROUPS.filter(g=>typeFiltre==='all' || g.type===typeFiltre).map(g=>{
    const rang = c => { const i = g.ordre.indexOf(c); return i<0 ? g.ordre.length : i; };
    const cats = Object.keys(counts).filter(k=>k.startsWith(g.type+'|')).map(k=>k.slice(g.type.length+1))
      .sort((a,b)=>rang(a)-rang(b) || a.localeCompare(b,'fr'));
    return cats.length ? `<optgroup label="${esc(g.label)}">${cats.map(c=>{
      const v = g.type+'|'+c;
      return `<option value="${esc(v)}">${esc(c)} (${counts[v]})</option>`;
    }).join('')}</optgroup>` : '';
  }).join('');
  sel.innerHTML = '<option value="all">Toutes catégories</option>' + groups;
  sel.value = [...sel.options].some(o=>o.value===cur) ? cur : 'all';
  sel.classList.toggle('filter-active', sel.value!=='all');
  if (sel.value==='all') return null;
  const i = sel.value.indexOf('|');
  return {type:sel.value.slice(0,i), categ:sel.value.slice(i+1)};
}
// Clic sur le badge d'une catégorie dans la liste : filtre dessus (re-clic : retire le filtre).
function setBudgetCategFilter(type, categ) {
  const sel = document.getElementById('filterBudgetCateg');
  if (!sel) return;
  const v = type+'|'+categ;
  const opt = [...sel.options].find(o=>o.value===v);
  sel.value = (sel.value===v || !opt) ? 'all' : v;
  renderBudgetTable();
}
// Recherche insensible à la casse et aux accents.
const normTxtBudget = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();
function resetBudgetFilters() {
  ['filterBudgetType','filterBudgetCompte','filterBudgetCateg'].forEach(id=>{ const el = document.getElementById(id); if (el) el.value = 'all'; });
  const q = document.getElementById('filterBudgetSearch'); if (q) q.value = '';
  renderBudgetTable();
}
function toggleBudgetToolsMenu(e) { toggleSimpleMenu(e, 'budgetToolsMenu'); }
function resetBudgetCategFilter() {
  const sel = document.getElementById('filterBudgetCateg');
  if (sel) sel.value = 'all';
  renderBudgetTable();
}
const BUDGET_PAGE = 200;
let budgetLignesMax = BUDGET_PAGE;
function afficherPlusOperations(n) { budgetLignesMax = n===Infinity ? Infinity : budgetLignesMax + n; renderBudgetTable(); }
// Un nouveau filtre repart des 200 premières lignes (appelé par les filtres de la page).
function budgetFiltreChange() { budgetLignesMax = BUDGET_PAGE; renderBudgetTable(); }
function renderBudgetTable() {
  buildYearSelect();
  buildMonthTabs();
  const year  = anneeFiltre();
  const toutes = year===TOUTES_ANNEES;
  const type  = document.getElementById('filterBudgetType').value;
  const month = currentBudgetMonth;
  const MOIS  = ['','Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

  const compteFiltre = buildCompteFilter();
  let items = toutes ? state.budget.slice() : state.budget.filter(b=>b.date.startsWith(year));
  if (month!=='all') items = items.filter(b=>b.date.slice(5,7)===month);
  if (type!=='all') items = items.filter(b=>b.type===type);
  if (compteFiltre==='budget') items = items.filter(b=>compteDansBudget(b.compteId));
  else if (compteFiltre==='none') items = items.filter(b=>!b.compteId);
  else if (compteFiltre.startsWith('m:')) items = items.filter(b=>opDePersonne(b, compteFiltre.slice(2)));
  else if (compteFiltre!=='all') items = items.filter(b=>b.compteId===compteFiltre || b.compteDestId===compteFiltre);
  const recherche = normTxtBudget(document.getElementById('filterBudgetSearch')?.value||'');
  if (recherche) items = items.filter(b=>normTxtBudget(`${b.label} ${b.detail||''} ${b.categ||''}`).includes(recherche));
  const categFiltre = buildCategFilter(items, type);
  if (categFiltre) items = items.filter(b=>b.type===categFiltre.type && categOf(b)===categFiltre.categ);
  // Un compte (ou « sans compte ») choisi explicitement est totalisé tel quel, même hors budget.
  const filtreExplicite = compteFiltre!=='all' && compteFiltre!=='budget';

  // Un virement d'épargne n'est ni un revenu ni une dépense : il est exclu du solde net et du taux d'épargne.
  // Les opérations des comptes « hors budget » restent listées (grisées) mais ne sont pas totalisées.
  let rev=0, dep=0, vir=0;
  // Seuls les virements d'épargne (sans compte destination) sont signalés : un virement entre deux comptes
  // courants ne fait que déplacer de l'argent.
  // Un remboursement diminue les dépenses au lieu d'augmenter les revenus (vueAnalyse, js/comptes.js).
  // « À rembourser » : total brut des dépenses des catégories cochées (Paramètres › Catégories), sur la même
  // période et les mêmes filtres ; les remboursements reçus ne sont pas déduits.
  let aRemb = 0;
  items.filter(b=>filtreExplicite || compteDansBudget(b.compteId)).map(vueAnalyse).forEach(b=>{
    if (b.type==='revenu') rev+=b.montant;
    else if (b.type==='virement') { if(b.compteId && !b.compteDestId) vir+=b.montant; }
    else { dep+=b.montant; if (!b._remb && categARembourser(b.categ||CATEG_REPLI)) aRemb+=b.montant; }
  });
  rev = centimes(rev); dep = centimes(dep); aRemb = centimes(aRemb);
  const rembEl = document.getElementById('bARembourser');
  if (rembEl) rembEl.textContent = fmt(aRemb);
  const rembCats = document.getElementById('bARembourserCategs');
  if (rembCats) {
    const n = CATEG_DEPENSE.filter(categARembourser).length;
    rembCats.textContent = `${n} catégorie${n>1?'s':''} sur ${CATEG_DEPENSE.length} · choisir`;
  }
  document.getElementById('bRevenu').textContent = fmt(rev);
  document.getElementById('bDepense').textContent = fmt(dep);
  const solde = centimes(rev-dep);
  const s = document.getElementById('bSolde');
  s.textContent = fmt(solde);
  s.className = 'card-value '+(solde>=0?'green':'red');
  const tauxEl = document.getElementById('bTauxEpargne');
  if (tauxEl) {
    // Taux d'épargne sur une seule catégorie : sans signification, on ne l'affiche pas.
    if (rev>0 && !categFiltre) { tauxEl.textContent = fmtPct(solde/rev*100,1); tauxEl.className = 'card-value '+(solde>=0?'green':'red'); }
    else { tauxEl.textContent = '—'; tauxEl.className = 'card-value'; }
  }
  const virEl = document.getElementById('bVirements');
  if (virEl) virEl.textContent = vir>0 ? `dont ${fmt(vir)} virés vers l'épargne` : '';

  const lbl = toutes ? libelleToutesAnnees(state.budget) : month==='all'?`Année ${year}`:`${MOIS[parseInt(month)]} ${year}`;
  document.getElementById('budgetMonthLabel').textContent = lbl + (categFiltre ? ` · ${categFiltre.categ}` : '') + (recherche ? ` · « ${document.getElementById('filterBudgetSearch').value.trim()} »` : '');
  const kpiLbl = document.getElementById('budgetMonthLabelKpi');
  if (kpiLbl) kpiLbl.textContent = lbl;
  const resetBtn = document.getElementById('budgetFiltersReset');
  if (resetBtn) resetBtn.style.visibility = (type!=='all' || compteFiltre!=='all' || categFiltre || recherche) ? 'visible' : 'hidden';
  const categInfo = document.getElementById('budgetCategFilterInfo');
  if (categInfo) {
    categInfo.style.display = categFiltre ? 'flex' : 'none';
    if (categFiltre) {
      const total = items.filter(b=>filtreExplicite || compteDansBudget(b.compteId)).reduce((s,b)=>s+b.montant,0);
      document.getElementById('budgetCategFilterText').textContent =
        `${categFiltre.categ} : ${items.length} opération${items.length>1?'s':''} · ${fmt(total)}`;
    }
  }

  // Pagination : au-delà de quelques centaines de lignes, construire tout le tableau coûte plus que le reste
  // de la page réuni. Les totaux ci-dessus portent toujours sur toutes les opérations filtrées.
  const tbody = document.getElementById('budgetTbody');
  items.sort((a,b)=>b.date.localeCompare(a.date) || (b.id<a.id?-1:1));
  const nbTotal = items.length, visibles = items.slice(0, budgetLignesMax);
  tbody.innerHTML = visibles.map(b=>{
    // Virement : poche de départ → poche d'arrivée (compte courant, livret, compte-titres). Une vente de titres
    // créditée sur un compte n'a pas de poche de départ : « Titres ».
    const transfert = b.type==='virement' && (pocheDst(b) || (b.compteId && touchePoche(b)));
    const pSrc = pocheSrc(b), pDst = pocheDst(b);
    const compteCell = transfert
      ? `<span class="transfer-cell">${pSrc?esc(pocheLabel(pSrc)):'Titres'} <span style="color:var(--text3)">→</span> ${pDst?esc(pocheLabel(pDst)):'—'}</span>`
      : b.compteId?`<span class="badge badge-blue">${esc(compteLabel(b.compteId))}</span>${compteDansBudget(b.compteId)?'':' <span class="badge">hors budget</span>'}`:'<span style="color:var(--text3)">—</span>';
    const typeBadge = estRemboursement(b) ? `<span class="badge badge-green" title="Réduit les dépenses « ${esc(b.rembourse)} »">Rembt · ${esc(b.rembourse)}</span>`
      : estDepenseEpargne(b) ? '<span class="badge badge-blue" title="Mise de côté : exclue des dépenses, comptée dans l\'épargne">Épargne</span>'
      : b.type==='revenu'?'<span class="badge badge-green">Revenu</span>'
      : b.type==='virement' ? ((transfert && !(b.compteId && (b.actifDestId||b.peaDestId)))?'<span class="badge badge-blue">Virement</span>':'<span class="badge badge-blue">Épargne</span>')
      : '<span class="badge badge-red">Dépense</span>';
    const signe = b.type==='revenu' ? '+' : transfert ? ic('transfer')+' ' : '−';
    return `
    <tr${compteDansBudget(b.compteId)?'':' style="opacity:.55" title="Compte hors budget : non compté dans les totaux"'}>
      <td class="op-check"><input type="checkbox" class="budget-check" data-action="cocherOp" data-id="${esc(b.id)}" ${checkedOpIds.has(b.id)?'checked':''} aria-label="Sélectionner"></td>
      <td class="highlight op-date" style="white-space:nowrap" title="${esc(b.date)}">${esc(fmtDateFr(b.date))}</td>
      <td class="highlight op-label">${(b._recId||b._versementActif||b._creditId)?ic('repeat','ic-muted')+' ':''}${esc(b.label)}${b.detail?`<div class="op-detail" title="${esc(b.detail)}">${esc(b.detail)}</div>`:''}</td>
      <td class="op-categ"><span class="badge categ-filter-badge" data-action="filtrerCateg" data-type="${esc(b.type)}" data-categ="${esc(categOf(b))}" title="Filtrer sur cette catégorie" style="background:${categColor(b.categ)||'rgba(255,255,255,0.07)'}22;color:${categColor(b.categ)||'var(--text3)'}">${esc(b.categ||'—')}</span></td>
      <td class="op-compte">${compteCell}</td>
      <td class="op-type">${typeBadge}</td>
      <td class="op-montant num ${b.type==='revenu'?'green':(b.type==='virement'||estDepenseEpargne(b))?'blue':'red'}" style="white-space:nowrap">${signe}${fmt(b.montant)}</td>
      <td class="op-actions"><div class="row-actions">
        <button class="icon-btn" data-action="modifierOp" data-id="${esc(b.id)}" title="Modifier">${ic('pencil')}</button>
        <button class="icon-btn del" data-action="supprimerOp" data-id="${esc(b.id)}" title="Supprimer">${ic('x')}</button>
      </div></td>
    </tr>`;}).join('')||'<tr><td colspan="8" style="text-align:center;color:var(--text3);padding:24px">Aucune opération</td></tr>';
  if (nbTotal > visibles.length) {
    const reste = nbTotal - visibles.length;
    tbody.insertAdjacentHTML('beforeend', `<tr class="table-more"><td colspan="8">
      ${visibles.length} sur ${nbTotal} opérations affichées
      <button class="btn btn-sm" data-action="plusOps">Afficher ${Math.min(BUDGET_PAGE, reste)} de plus</button>
      <button class="btn btn-sm btn-ghost" data-action="toutesOps">Tout afficher</button></td></tr>`);
  }

  renderCategRecap(year);
  renderFlux();                 // js/flux.js
  renderAnomaliesWidget();
  renderEvolutionCategories();
  renderRevDep12();
  updateDepenseSelectionBar();
  syncCheckAllDepensesState();
}

// ═══════════════════════════════════════
//  SÉLECTION D'OPÉRATIONS — total à la carte et modification groupée
//  (catégorie, compte, suppression). Les opérations liées à un autre écran (ventes et dividendes de
//  titres, virements d'épargne programmés) gardent leur compte et ne se suppriment que depuis cet écran.
// ═══════════════════════════════════════
let checkedOpIds = new Set();
const opLiee = b => !!(b._peaVenteId || b._peaDivId || b._peaAchatId || b._avMvtId || b._versementActif || b._creditId || touchePoche(b));

function toggleDepenseCheck(id, checked) {
  if (checked) checkedOpIds.add(id); else checkedOpIds.delete(id);
  updateDepenseSelectionBar();
  syncCheckAllDepensesState();
}

function toggleAllVisibleDepenses(checked) {
  document.querySelectorAll('.budget-check').forEach(cb => {
    cb.checked = checked;
    const id = cb.dataset.id;
    if (checked) checkedOpIds.add(id); else checkedOpIds.delete(id);
  });
  updateDepenseSelectionBar();
}

function clearDepenseSelection() {
  checkedOpIds.clear();
  document.querySelectorAll('.budget-check').forEach(cb => cb.checked = false);
  updateDepenseSelectionBar();
  syncCheckAllDepensesState();
}

function syncCheckAllDepensesState() {
  const all = document.getElementById('checkAllDepenses');
  if (!all) return;
  const boxes = [...document.querySelectorAll('.budget-check')];
  if (!boxes.length) { all.checked = false; all.indeterminate = false; return; }
  const checkedCount = boxes.filter(cb => cb.checked).length;
  all.checked = checkedCount === boxes.length;
  all.indeterminate = checkedCount > 0 && checkedCount < boxes.length;
}

const opsCochees = () => state.budget.filter(b => checkedOpIds.has(b.id));
function updateDepenseSelectionBar() {
  // Ne garder que des opérations existantes (une opération supprimée ailleurs sort de la sélection).
  const items = opsCochees();
  checkedOpIds = new Set(items.map(b=>b.id));
  const bar = document.getElementById('depenseSelectionBar');
  if (bar) bar.style.display = items.length ? 'flex' : 'none'; // visible seulement quand des opérations sont cochées
  if (!items.length) return;
  // Total signé : revenus − dépenses ; les virements déplacent de l'argent et ne comptent pas.
  const total = items.reduce((s,b) => s + (b.type==='revenu' ? b.montant : b.type==='depense' ? -b.montant : 0), 0);
  const nbVir = items.filter(b=>b.type==='virement').length;
  document.getElementById('depenseSelectionCount').textContent =
    `${items.length} opération${items.length>1?'s':''} cochée${items.length>1?'s':''}`;
  const totalEl = document.getElementById('depenseSelectionTotal');
  totalEl.textContent = (total>0?'+':total<0?'−':'') + fmt(Math.abs(total)) + (nbVir ? ` (hors ${nbVir} virement${nbVir>1?'s':''})` : '');
  totalEl.style.color = total>=0 ? 'var(--green)' : 'var(--red)';
  const types = new Set(items.map(b=>b.type));
  const opt = (v, l) => `<option value="${esc(v)}">${esc(l)}</option>`;
  document.getElementById('bulkCateg').innerHTML = opt('', 'Catégorie…')
    + (types.has('depense') ? `<optgroup label="Dépenses">${CATEG_DEPENSE.map(c=>opt('depense|'+c, c)).join('')}</optgroup>` : '')
    + (types.has('revenu') ? `<optgroup label="Revenus">${CATEG_REVENU.map(c=>opt('revenu|'+c, c)).join('')}</optgroup>` : '');
  document.getElementById('bulkCateg').disabled = !types.has('depense') && !types.has('revenu');
  document.getElementById('bulkCompte').innerHTML = opt('', 'Compte…') + opt('__aucun__', '— Aucun compte —')
    + state.comptes.map(c=>opt(c.id, c.label)).join('');
}
function bulkFin(msg, ignores, raison) {
  notify(msg + (ignores ? ` · ${ignores} ignorée${ignores>1?'s':''} (${raison})` : ''));
  renderAll();
}
// La catégorie choisie s'applique aux opérations de même type (une catégorie de dépense aux dépenses…).
function bulkSetCateg(valeur) {
  if (!valeur) return;
  const [type, categ] = [valeur.slice(0, valeur.indexOf('|')), valeur.slice(valeur.indexOf('|')+1)];
  const items = opsCochees(), cibles = items.filter(b=>b.type===type && !b._peaDivId);
  cibles.forEach(b=>{ b.categ = categ; });
  bulkFin(`Catégorie « ${categ} » appliquée à ${cibles.length} opération${cibles.length>1?'s':''}`, items.length-cibles.length, 'autre type ou opération liée');
}
function bulkSetCompte(valeur) {
  if (!valeur) return;
  const compteId = valeur==='__aucun__' ? null : valeur;
  const items = opsCochees();
  // Un virement ne peut avoir le même compte en source et en destination.
  const cibles = items.filter(b=>!opLiee(b) && !(b.type==='virement' && b.compteDestId && b.compteDestId===compteId));
  cibles.forEach(b=>{ b.compteId = compteId; });
  bulkFin(`${cibles.length} opération${cibles.length>1?'s':''} rattachée${cibles.length>1?'s':''} à ${compteId ? '« '+compteLabel(compteId)+' »' : 'aucun compte'}`,
    items.length-cibles.length, 'opération liée ou virement vers ce compte');
}
function bulkDelete() {
  const items = opsCochees();
  const liees = items.filter(b=>b._peaVenteId || b._peaDivId || b._peaAchatId || b._avMvtId);
  const cibles = items.filter(b=>!(b._peaVenteId || b._peaDivId || b._peaAchatId || b._avMvtId));
  if (!cibles.length) { notify('Ces opérations se suppriment depuis la page Investissements (titres ou assurance-vie)', true); return; }
  const total = cibles.reduce((s,b)=>s+b.montant, 0);
  if (!confirm(`Supprimer ${cibles.length} opération${cibles.length>1?'s':''} (${fmt(total)} au total) ?`
    + (liees.length ? `\n\n${liees.length} opération${liees.length>1?'s':''} liée${liees.length>1?'s':''} à des titres ou à une assurance-vie ser${liees.length>1?'ont':'a'} conservée${liees.length>1?'s':''}.` : '')
    + '\n\nCette action est définitive.')) return;
  cibles.forEach(b=>{ if (b._versementActif) retirerVirementDuLivret(b); defaireVirementPoches(b); }); // défait aussi l'effet sur le livret
  const ids = new Set(cibles.map(b=>b.id));
  state.budget = state.budget.filter(b=>!ids.has(b.id));
  ids.forEach(id=>checkedOpIds.delete(id));
  bulkFin(`${cibles.length} opération${cibles.length>1?'s':''} supprimée${cibles.length>1?'s':''}`, liees.length, 'liées à des titres');
}
// Résout le "mois de référence" (AAAA-MM) à partir des filtres actuels de la page Budget :
// le mois sélectionné s'il y en a un, sinon le dernier mois avec données de l'année
// sélectionnée, sinon le mois calendaire en cours. Réutilisé par le récap, le budget
// prévisionnel et la détection d'anomalies — une seule source de vérité (§28/§29).
function getReferenceYearMonth() {
  const year = anneeFiltre();
  const now0 = new Date();
  // Toutes les années : le mois calendaire en cours (mois et trimestre du récap, anomalies).
  if (year===TOUTES_ANNEES) return `${now0.getFullYear()}-${String(now0.getMonth()+1).padStart(2,'0')}`;
  if (currentBudgetMonth !== 'all') return `${year}-${currentBudgetMonth}`;
  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  // Année en cours : le mois calendaire actuel (pas le "dernier mois avec données", qui
  // inclurait les échéances de salaire récurrent auto-générées jusqu'à fin d'année).
  if (year === String(now.getFullYear())) return currentYm;
  // Année différente : dernier mois avec des dépenses réelles enregistrées cette année-là.
  const monthsWithDep = [...new Set(getBudgetOps().filter(b=>b.type==='depense'&&b.date.startsWith(year)).map(b=>b.date.slice(0,7)))].sort();
  return monthsWithDep.length ? monthsWithDep[monthsWithDep.length-1] : currentYm;
}

let recapView = 'mois'; // 'mois' | 'trimestre' | 'annee'
function setRecapView(v) {
  recapView = v;
  ['Mois','Trimestre','Annee'].forEach(k=>{
    const el = document.getElementById('recapToggle'+k);
    if (el) el.classList.toggle('active', k.toLowerCase()===v);
  });
  renderCategRecap(anneeFiltre());
}
function renderCategRecap(year) {
  const MOIS = ['','Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  let items, periodLabel;
  if (recapView === 'annee') {
    if (year===TOUTES_ANNEES) { items = getBudgetOps(); periodLabel = libelleToutesAnnees(items); }
    else { items = getBudgetOps().filter(b=>b.date.startsWith(year)); periodLabel = year; }
  } else if (recapView === 'trimestre') {
    const ref = getReferenceYearMonth();
    const debut = addMonths(ref+'-01', -2).slice(0,7);
    items = getBudgetOps().filter(b=>b.date.slice(0,7)>=debut && b.date.slice(0,7)<=ref);
    periodLabel = formatPeriodeMois(debut, ref);
  } else {
    const ref = getReferenceYearMonth();
    items = getBudgetOps().filter(b=>b.date.startsWith(ref));
    periodLabel = formatPeriodeMois(ref, ref);
  }
  document.getElementById('recapPeriodLabel').textContent = periodLabel;
  document.getElementById('categRecapDep').innerHTML = categBarListHtml(items, 'depense');
  document.getElementById('categRecapRev').innerHTML = categBarListHtml(items, 'revenu');
}

// Le budget prévisionnel par catégorie est remplacé par la page Budget (js/budget-plan.js) ;
// state.budgetPrevisionnel est conservé et sert à pré-remplir le premier budget.

// ═══════════════════════════════════════
//  ANOMALIES DE DÉPENSES — §10 (règles simples et explicables, pas d'IA)
// ═══════════════════════════════════════
function detectAnomalies() {
  const ref = getReferenceYearMonth();
  const HIST_MOIS = 6;
  const anomalies = [];
  // Un seul passage sur les opérations : dépenses du mois de référence, et montants des 6 mois précédents
  // par catégorie (avant : un filtrage complet par catégorie et par mois, soit un coût quadratique).
  const moisHist = [];
  for (let i=1;i<=HIST_MOIS;i++) moisHist.push(addMonths(ref+'-01', -i).slice(0,7));
  const rangHist = new Map(moisHist.map((m,i)=>[m,i]));
  const refItems = [];
  const hist = Object.create(null); // catégorie -> {parMois:[6 totaux], montants:[…]}
  getBudgetOps().forEach(b=>{
    if (b.type!=='depense') return;
    const ym = b.date.slice(0,7), c = b.categ||'Autre';
    if (ym===ref) { refItems.push(b); return; }
    const i = rangHist.get(ym);
    if (i===undefined) return;
    const h = hist[c] || (hist[c] = {parMois:new Array(HIST_MOIS).fill(0), montants:[]});
    h.parMois[i] += b.montant;
    h.montants.push(b.montant);
  });

  // 1. Catégorie dont la dépense du mois dépasse nettement sa moyenne récente
  const parCateg = Object.create(null);
  refItems.forEach(b=>{ const c=b.categ||'Autre'; parCateg[c]=(parCateg[c]||0)+b.montant; });
  Object.entries(parCateg).forEach(([categ, montant])=>{
    const actifs = (hist[categ]?.parMois||[]).filter(m=>m>0);
    if (actifs.length>=2) {
      const moyenne = actifs.reduce((a,v)=>a+v,0)/actifs.length;
      if (moyenne>0 && montant > moyenne*1.3) {
        const pct = (montant/moyenne-1)*100;
        anomalies.push({sev:pct, icon:ic('alert','ic-warn'), text:`Dépenses « ${esc(categ)} » supérieures de ${fmtPct(pct,0)} à la moyenne des ${actifs.length} derniers mois actifs (moyenne : ${fmt(moyenne)}).`});
      }
    }
  });

  // 2. Transaction isolée nettement supérieure à l'habitude de sa catégorie
  refItems.forEach(b=>{
    const categ = b.categ||'Autre';
    const montants = hist[categ]?.montants || [];
    if (montants.length>=3) {
      const moy = montants.reduce((a,v)=>a+v,0)/montants.length;
      if (moy>0 && b.montant > moy*2.5 && b.montant>=100) {
        anomalies.push({sev:(b.montant/moy)*150, icon:ic('alert-circle','ic-danger'), text:`Dépense inhabituelle détectée : ${fmt(b.montant)} pour « ${esc(b.label)} » (${esc(categ)}, ${esc(b.date)}) — nettement au-dessus de vos dépenses habituelles dans cette catégorie (moyenne : ${fmt(moy)}).`});
      }
    }
  });

  return anomalies.sort((a,b)=>b.sev-a.sev).slice(0,5);
}
function renderAnomaliesWidget() {
  const el = document.getElementById('anomaliesList');
  if (!el) return;
  const anomalies = detectAnomalies();
  el.innerHTML = anomalies.length
    ? anomalies.map(a=>`<div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:10px"><span style="flex-shrink:0">${a.icon}</span><span style="color:var(--text2);font-size:13px;line-height:1.6">${a.text}</span></div>`).join('')
    : '<div style="color:var(--text3);font-size:13px">Aucune anomalie détectée sur le mois de référence, comparé aux 6 derniers mois.</div>';
}

// ═══════════════════════════════════════
//  ÉVOLUTION DES DÉPENSES PAR CATÉGORIE — 12 derniers mois
//  Fenêtre glissante terminée au mois calendaire en cours (indépendante des filtres de la page).
//  Moyenne et tendance se calculent sur les mois COMPLETS uniquement : le mois en cours,
//  inachevé, fausserait les deux.
// ═══════════════════════════════════════
let chartEvolCateg = null;

function getEvolutionDepensesCategories(nbMois=12) {
  const months = [];
  let ym = today().slice(0,7);
  for (let i=0;i<nbMois;i++) { months.unshift(ym); ym = prevYm(ym); }
  const inWindow = new Set(months);
  const data = Object.create(null); // catégorie -> {AAAA-MM: total}
  getBudgetOps().forEach(b=>{
    if (b.type!=='depense') return;
    const m = b.date.slice(0,7);
    if (!inWindow.has(m)) return;
    const c = b.categ||'Autre';
    (data[c] = data[c]||{})[m] = ((data[c]||{})[m]||0) + b.montant;
  });
  const totalParMois = months.map(m=>Object.values(data).reduce((s,byM)=>s+(byM[m]||0),0));
  const complets = months.length-1; // le dernier mois est le mois en cours
  const premierActif = totalParMois.findIndex((v,i)=>i<complets && v>0); // 1er mois complet avec dépenses
  const nbActifs = premierActif<0 ? 0 : complets-premierActif;
  const rows = Object.entries(data).map(([c,byM])=>{
    const vals = months.map(m=>byM[m]||0);
    const total = vals.reduce((a,v)=>a+v,0);
    const moyenne = nbActifs>0 ? vals.slice(premierActif,complets).reduce((a,v)=>a+v,0)/nbActifs : null;
    // 3 derniers mois complets vs les 3 précédents (nécessite 6 mois complets d'historique)
    const dern3 = vals.slice(complets-3,complets).reduce((a,v)=>a+v,0)/3;
    const prec3 = vals.slice(complets-6,complets-3).reduce((a,v)=>a+v,0)/3;
    const tendance = (nbActifs>=6 && prec3>0) ? (dern3/prec3-1)*100 : null;
    return {c, vals, total, moyenne, tendance};
  }).sort((a,b)=>b.total-a.total);
  return {months, rows, totalParMois};
}

function renderEvolutionCategories() {
  const wrap = document.getElementById('evolCategChartWrap');
  const empty = document.getElementById('evolCategEmpty');
  const table = document.getElementById('evolCategTable');
  if (!wrap || !table) return;
  const {months, rows, totalParMois} = getEvolutionDepensesCategories(12);

  const lbl = document.getElementById('evolCategPeriodLabel');
  if (lbl) lbl.textContent = formatPeriodeMois(months[0], months[months.length-1])+' · mois en cours inclus';

  if (!rows.length) {
    wrap.style.display='none'; empty.style.display='block'; table.innerHTML='';
    if (chartEvolCateg) { chartEvolCateg.destroy(); chartEvolCateg=null; }
    return;
  }
  wrap.style.display='block'; empty.style.display='none';

  const labels = months.map(m=>new Date(m+'-01T00:00:00').toLocaleDateString('fr-FR',{month:'short',year:'2-digit'}));
  const TOP = 6;
  const top = rows.slice(0,TOP), reste = rows.slice(TOP);
  const datasets = top.map(r=>({label:r.c, data:r.vals, backgroundColor:categColor(r.c)||'#95a5a6', borderWidth:0}));
  if (reste.length) datasets.push({label:'Autres', data:months.map((_,i)=>reste.reduce((s,r)=>s+r.vals[i],0)), backgroundColor:'#6b7280', borderWidth:0});

  if (chartEvolCateg) { chartEvolCateg.destroy(); chartEvolCateg=null; }
  const cText3 = getComputedStyle(document.documentElement).getPropertyValue('--text3').trim() || '#8a8680';
  chartEvolCateg = new Chart(document.getElementById('chartEvolCateg').getContext('2d'), {
    type:'bar',
    data:{labels, datasets},
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{
        legend:{position:'bottom', labels:{color:cText3, boxWidth:10, font:{family:'DM Mono', size:10}}},
        tooltip:{callbacks:{label:ctx=>` ${ctx.dataset.label}: ${fmt(ctx.raw,0)}`, footer:items=>'Total : '+fmt(items.reduce((s,i)=>s+i.raw,0),0)}}
      },
      scales:{
        x:{stacked:true, grid:{display:false}, ticks:{color:cText3, font:{family:'DM Mono', size:10}}},
        y:{stacked:true, grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:{family:'DM Mono', size:10}, callback:v=>fmt(v,0)}}
      }
    }
  });

  // Tableau détaillé : toutes les catégories, mois par mois
  const th = s=>`<th style="text-align:right;white-space:nowrap">${s}</th>`;
  const mono = 'font-family:var(--font-mono);text-align:right;white-space:nowrap';
  table.innerHTML = `
    <thead><tr><th>Catégorie</th>${labels.map(th).join('')}${th('Moy./mois')}${th('Tendance')}</tr></thead>
    <tbody>
      ${rows.map(r=>`<tr>
        <td class="highlight" style="white-space:nowrap"><span style="color:${categColor(r.c)||'var(--text3)'}">●</span> ${esc(r.c)}</td>
        ${r.vals.map(v=>`<td style="${mono}">${v>0?fmt(v,0):'<span style="color:var(--text3)">—</span>'}</td>`).join('')}
        <td style="${mono};color:var(--gold)">${r.moyenne!==null?fmt(r.moyenne,0):'—'}</td>
        <td style="${mono};color:${r.tendance===null?'var(--text3)':(r.tendance>0?'var(--red)':'var(--green)')}">${r.tendance===null?'—':(r.tendance>0?'▲ +':'▼ ')+fmtPct(r.tendance,0)}</td>
      </tr>`).join('')}
      <tr style="font-weight:600">
        <td class="highlight">Total</td>
        ${totalParMois.map(v=>`<td style="${mono};color:var(--text)">${fmt(v,0)}</td>`).join('')}
        <td style="${mono}"></td><td></td>
      </tr>
    </tbody>
    <caption style="caption-side:bottom;text-align:left;padding:10px 12px 0;font-size:11px;color:var(--text3)">Moyenne : mois complets depuis le premier mois de dépenses. Tendance : 3 derniers mois complets comparés aux 3 précédents (affichée à partir de 6 mois complets d'historique).</caption>`;
}

// ═══════════════════════════════════════
//  REVENUS, DÉPENSES & TAUX D'ÉPARGNE — 12 derniers mois
//  Fenêtre glissante terminée au mois en cours (indépendante des filtres de la page), comptes du budget
//  uniquement. Les virements (épargne, entre comptes) ne sont ni des revenus ni des dépenses.
//  Taux d'épargne du mois = (revenus − dépenses) / revenus. Les moyennes ne portent que sur les mois
//  COMPLETS depuis le premier mois avec des opérations : le mois en cours, inachevé, les fausserait.
// ═══════════════════════════════════════
let chartRevDep12 = null;
function getRevDep12(nbMois=12) {
  const months = [];
  let ym = today().slice(0,7);
  for (let i=0;i<nbMois;i++) { months.unshift(ym); ym = prevYm(ym); }
  const idx = new Map(months.map((m,i)=>[m,i]));
  const rev = months.map(()=>0), dep = months.map(()=>0);
  getBudgetOps().forEach(b=>{
    const i = idx.get(b.date.slice(0,7));
    if (i===undefined) return;
    if (b.type==='revenu') rev[i] += b.montant;
    else if (b.type==='depense') dep[i] += b.montant;
  });
  const taux = months.map((_,i)=>rev[i]>0 ? (rev[i]-dep[i])/rev[i]*100 : null);
  return {months, rev, dep, taux};
}
function renderRevDep12() {
  const wrap = document.getElementById('revDep12Wrap');
  if (!wrap) return;
  const empty = document.getElementById('revDep12Empty');
  const stats = document.getElementById('revDep12Stats');
  const {months, rev, dep, taux} = getRevDep12(12);
  const lbl = document.getElementById('revDep12Label');
  if (lbl) lbl.textContent = formatPeriodeMois(months[0], months[months.length-1]) + ' · mois en cours partiel';
  if (chartRevDep12) { chartRevDep12.destroy(); chartRevDep12 = null; }
  if (!rev.some(v=>v>0) && !dep.some(v=>v>0)) {
    wrap.style.display = 'none'; empty.style.display = 'block'; stats.innerHTML = '';
    return;
  }
  wrap.style.display = 'block'; empty.style.display = 'none';

  const labels = months.map(m=>new Date(m+'-01T00:00:00').toLocaleDateString('fr-FR',{month:'short',year:'2-digit'}));
  const cText3 = cssVar('--text3','#8b93a8'), cGreen = cssVar('--green','#22c55e'), cRed = cssVar('--red','#ef4444'), cAccent = cssVar('--gold','#5b8def');
  const mono = {family:'DM Mono', size:10};
  chartRevDep12 = new Chart(document.getElementById('chartRevDep12').getContext('2d'), {
    data:{labels, datasets:[
      {type:'bar', label:'Revenus', data:rev, backgroundColor:cGreen, borderRadius:3, yAxisID:'y', order:2},
      {type:'bar', label:'Dépenses', data:dep, backgroundColor:cRed, borderRadius:3, yAxisID:'y', order:2},
      {type:'line', label:'Taux d\'épargne', data:taux, borderColor:cAccent, backgroundColor:cAccent, yAxisID:'y1',
        tension:.3, borderWidth:2, pointRadius:3, spanGaps:true, order:1},
    ]},
    options:{
      responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
      plugins:{
        legend:{position:'bottom', labels:{color:cText3, boxWidth:10, font:mono}},
        tooltip:{callbacks:{
          label:ctx=>ctx.dataset.yAxisID==='y1' ? ` ${ctx.dataset.label} : ${ctx.raw===null?'—':fmtPct(ctx.raw,1)}` : ` ${ctx.dataset.label} : ${fmt(ctx.raw,0)}`,
          footer:items=>{ const i = items[0].dataIndex; return `Solde : ${fmt(rev[i]-dep[i],0)}${i===months.length-1?' (mois en cours)':''}`; }
        }}
      },
      scales:{
        x:{grid:{display:false}, ticks:{color:cText3, font:mono}},
        y:{beginAtZero:true, grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:mono, callback:v=>fmt(v,0)}},
        y1:{position:'right', grid:{display:false}, ticks:{color:cAccent, font:mono, callback:v=>v+' %'}, suggestedMin:0, suggestedMax:50}
      }
    }
  });

  // Moyennes sur les mois complets depuis le premier mois actif
  const complets = months.length-1;
  const premier = months.findIndex((_,i)=>i<complets && (rev[i]>0 || dep[i]>0));
  const n = premier<0 ? 0 : complets-premier;
  const somme = arr => arr.slice(premier, complets).reduce((a,v)=>a+v,0);
  const revMoy = n ? somme(rev)/n : null, depMoy = n ? somme(dep)/n : null;
  const tauxMoy = n && somme(rev)>0 ? (somme(rev)-somme(dep))/somme(rev)*100 : null;
  const tauxComplets = taux.slice(0, complets).map((t,i)=>({t,i})).filter(x=>x.t!==null && x.i>=Math.max(premier,0));
  const best = tauxComplets.length ? tauxComplets.reduce((a,b)=>b.t>a.t?b:a) : null;
  const stat = (label, val, color) => `<div class="mini-stat"><div class="mini-stat-label">${label}</div><div class="mini-stat-val" style="color:${color}">${val}</div></div>`;
  stats.innerHTML = n ? [
    stat('Revenus moyens / mois', fmt(revMoy,0), 'var(--green)'),
    stat('Dépenses moyennes / mois', fmt(depMoy,0), 'var(--red)'),
    stat('Taux d\'épargne moyen', tauxMoy===null?'—':fmtPct(tauxMoy,1), tauxMoy===null?'var(--text3)':tauxMoy>=0?'var(--gold)':'var(--red)'),
    stat('Meilleur mois', best ? `${labels[best.i]} · ${fmtPct(best.t,0)}` : '—', 'var(--text)'),
  ].join('') + `<div class="form-hint" style="grid-column:1/-1">Moyennes sur ${n} mois complet${n>1?'s':''} (mois en cours exclu).</div>` : '';
}

// Actions du tableau des opérations (délégation, js/utils.js)
enregistrerActions({
  cocherOp:     el => toggleDepenseCheck(el.dataset.id, el.checked),
  filtrerCateg: el => setBudgetCategFilter(el.dataset.type, el.dataset.categ),
  modifierOp:   el => editBudget(el.dataset.id),
  supprimerOp:  el => deleteBudget(el.dataset.id),
  choisirCateg: el => selectChip(el, el.dataset.categ),
  choisirMois:  el => selectMonth(el.dataset.mois, el),
  plusOps:      () => afficherPlusOperations(BUDGET_PAGE),
  toutesOps:    () => afficherPlusOperations(Infinity),
});
