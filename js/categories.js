// ═══════════════════════════════════════
//  CATÉGORIES — modifiables dans Paramètres › Catégories
//
//  state.categories = {depense:[{nom, couleur, desc}], revenu:[…]}, ou null tant que l'utilisateur n'a rien
//  modifié (listes par défaut de js/state.js). applyCategories() recopie ces listes EN PLACE dans
//  CATEG_DEPENSE / CATEG_REVENU / CATEG_COLORS à chaque rendu : le reste du code n'a rien à changer.
//
//  Renommer une catégorie met à jour les opérations du Budget, les opérations récurrentes, les règles
//  d'import CSV et le budget prévisionnel. La supprimer demande une catégorie de remplacement si elle est
//  utilisée. « Autre » sert de catégorie de repli (import CSV, opérations sans catégorie) : on peut changer
//  sa couleur et sa description, pas la renommer ni la supprimer.
//  Les virements (épargne, entre comptes) ont leurs propres catégories et ne sont pas concernés.
// ═══════════════════════════════════════
const CATEG_TYPES = {depense:'Dépenses', revenu:'Revenus'};
const CATEG_REPLI = 'Autre';
const CATEG_NOM_MAX = 40;
const CATEG_PALETTE = ['#16a34a','#4caf78','#0d9488','#06b6d4','#2563eb','#4c8fc9','#6366f1','#8b5cf6','#9b59b6',
  '#db2777','#e74c3c','#c0392b','#ea580c','#f39c12','#ca8a04','#84cc16','#795548','#7f8c8d','#95a5a6'];
const HEX6 = /^#[0-9a-f]{6}$/i;
// « À rembourser » (case de la page Opérations) : catégories de dépense comptées, réglables par catégorie
// (c.rembourser, booléen). Tant que l'utilisateur n'a rien choisi : toutes sauf celles-ci.
const CATEG_NON_REMBOURSER_DEFAUT = ['Loyer / Logement','Restaurant','Épargne'];
function categARembourser(nom) {
  const c = getCategObjets('depense').find(x=>x.nom===nom);
  return c && typeof c.rembourser==='boolean' ? c.rembourser : !CATEG_NON_REMBOURSER_DEFAUT.includes(nom);
}
// Ouvre Paramètres › Catégories sur les dépenses (lien de la case « À rembourser »).
function openCategoriesRembourser() {
  categTypeAffiche = 'depense';
  openSettings('categories');
  renderCategoriesSettings();
}

// Liste d'objets d'un type, sans modifier l'état (défauts si rien n'est enregistré).
function getCategObjets(type) {
  const saved = state.categories && Array.isArray(state.categories[type]) ? state.categories[type] : null;
  return saved || categObjetsParDefaut(type);
}
function categObjetsParDefaut(type) {
  const noms = type==='depense' ? DEFAULT_CATEG_DEPENSE : DEFAULT_CATEG_REVENU;
  return noms.map(nom=>({nom, couleur:DEFAULT_CATEG_COLORS[nom]||'#95a5a6', desc:''}));
}
// Avant la première modification : on fige les listes par défaut dans l'état.
function ensureCategState() {
  if (!state.categories || typeof state.categories!=='object') state.categories = {};
  ['depense','revenu'].forEach(t=>{
    if (!Array.isArray(state.categories[t])) state.categories[t] = getCategObjets(t).map(c=>({...c}));
  });
  return state.categories;
}
// Nettoie une liste lue (cloud, import) : noms uniques non vides, couleur valide, « Autre » toujours présente.
function normaliserCategories(list, type) {
  const vus = new Set(), out = [];
  (Array.isArray(list) ? list : []).forEach(c=>{
    if (!c || typeof c.nom!=='string') return;
    const nom = c.nom.trim().slice(0, CATEG_NOM_MAX);
    if (!nom || vus.has(nom.toLowerCase())) return;
    vus.add(nom.toLowerCase());
    const o = {nom, couleur: HEX6.test(c.couleur||'') ? c.couleur.toLowerCase() : (DEFAULT_CATEG_COLORS[nom]||'#95a5a6'),
      desc: typeof c.desc==='string' ? c.desc.slice(0,120) : ''};
    if (typeof c.rembourser==='boolean') o.rembourser = c.rembourser;
    out.push(o);
  });
  if (!out.length && type) return null;
  if (!vus.has(CATEG_REPLI.toLowerCase())) out.push({nom:CATEG_REPLI, couleur:'#95a5a6', desc:''});
  return out;
}
// Recopie les catégories actives dans les tableaux globaux (en place). Appelée au début de chaque rendu.
function applyCategories() {
  ['depense','revenu'].forEach(type=>{
    const list = normaliserCategories(getCategObjets(type), type) || categObjetsParDefaut(type);
    const cible = type==='depense' ? CATEG_DEPENSE : CATEG_REVENU;
    cible.splice(0, cible.length, ...list.map(c=>c.nom));
  });
  Object.keys(CATEG_COLORS).forEach(k=>delete CATEG_COLORS[k]);
  // Revenus puis dépenses : en cas de nom commun (« Autre »), la couleur de la dépense l'emporte.
  ['revenu','depense'].forEach(type=>getCategObjets(type).forEach(c=>{ if (HEX6.test(c.couleur||'')) CATEG_COLORS[c.nom] = c.couleur; }));
}

// Utilisation d'une catégorie : opérations, récurrents, règles d'import, budget prévisionnel.
function usageCategorie(type, nom) {
  return {
    ops: state.budget.filter(b=>b.type===type && (b.categ||CATEG_REPLI)===nom).length,
    recs: getRecurrents().filter(r=>(r.type||'revenu')===type && r.categ===nom).length,
    regles: (state.reglesCateg||[]).filter(r=>r.type===type && r.categ===nom).length,
    ligne: type==='depense' && typeof planLignes==='function' ? (planLignes().find(l=>(l.categs||[]).includes(nom))?.nom || '') : '',
  };
}
function decrireUsage(u) {
  const p = [];
  if (u.ops) p.push(`${u.ops} opération${u.ops>1?'s':''}`);
  if (u.recs) p.push(`${u.recs} récurrente${u.recs>1?'s':''}`);
  if (u.regles) p.push(`${u.regles} règle${u.regles>1?'s':''} d'import`);
  if (u.ligne) p.push(`budget : ${u.ligne}`);
  return p.join(' · ');
}
// Remplace une catégorie par une autre partout où elle est utilisée (renommage ou suppression).
function reaffecterCategorie(type, ancien, nouveau) {
  state.budget.forEach(b=>{ if (b.type===type && (b.categ||CATEG_REPLI)===ancien) b.categ = nouveau; });
  getRecurrents().forEach(r=>{ if ((r.type||'revenu')===type && r.categ===ancien) r.categ = nouveau; });
  (state.reglesCateg||[]).forEach(r=>{ if (r.type===type && r.categ===ancien) r.categ = nouveau; });
  if (type==='depense' && state.budgetPrevisionnel && state.budgetPrevisionnel[ancien]!==undefined) {
    const v = state.budgetPrevisionnel[ancien];
    delete state.budgetPrevisionnel[ancien];
    if (nouveau) state.budgetPrevisionnel[nouveau] = (state.budgetPrevisionnel[nouveau]||0) + v;
  }
  // Lignes du budget (js/budget-plan.js) : la catégorie suit son nouveau nom, sans doublon.
  if (type==='depense' && state.budgetPlan && Array.isArray(state.budgetPlan.groupes)) {
    state.budgetPlan.groupes.forEach(g=>(g.lignes||[]).forEach(l=>{
      if (!(l.categs||[]).includes(ancien)) return;
      l.categs = l.categs.filter(c=>c!==ancien);
      const dejaAilleurs = nouveau && state.budgetPlan.groupes.some(g2=>(g2.lignes||[]).some(l2=>(l2.categs||[]).includes(nouveau)));
      if (nouveau && !dejaAilleurs) l.categs.push(nouveau);
    }));
  }
}

// ═══════════════════════════════════════
//  Paramètres › Catégories : liste
// ═══════════════════════════════════════
let categTypeAffiche = 'depense';
function selectCategType(type) {
  categTypeAffiche = type;
  renderCategoriesSettings();
}
function renderCategoriesSettings() {
  const wrap = document.getElementById('categSettingsList');
  if (!wrap) return;
  document.querySelectorAll('[data-categ-type]').forEach(el=>{
    const t = el.dataset.categType;
    el.classList.toggle('active', t===categTypeAffiche);
    const n = el.querySelector('.seg-count'); if (n) n.textContent = getCategObjets(t).length;
  });
  const list = getCategObjets(categTypeAffiche);
  wrap.innerHTML = list.map((c,i)=>{
    const u = usageCategorie(categTypeAffiche, c.nom);
    const usage = decrireUsage(u);
    return `<div class="set-row" role="button" tabindex="0" data-categ-edit="${i}" title="Modifier « ${esc(c.nom)} »">
      <span class="set-dot" style="background:${HEX6.test(c.couleur||'')?c.couleur:'#95a5a6'}"></span>
      <span class="set-row-main">
        <span class="set-row-title">${esc(c.nom)}${c.nom===CATEG_REPLI?' <span class="badge badge-gray">Repli</span>':''}${categTypeAffiche==='depense'&&categARembourser(c.nom)?' <span class="badge badge-blue" title="Comptée dans la case « À rembourser » de la page Opérations">À rembourser</span>':''}</span>
        ${c.desc||usage ? `<span class="set-row-sub">${esc(c.desc||'')}${c.desc&&usage?' · ':''}${usage?`<span class="set-row-usage">${esc(usage)}</span>`:''}</span>` : ''}
      </span>
      <span class="set-row-move">
        <button type="button" class="icon-btn" data-categ-move="${i}" data-dir="-1" title="Monter" ${i===0?'disabled':''}>${ic('chevron-up')}</button>
        <button type="button" class="icon-btn" data-categ-move="${i}" data-dir="1" title="Descendre" ${i===list.length-1?'disabled':''}>${ic('chevron-down')}</button>
      </span>
      <span class="set-chevron">${ic('chevron-right')}</span>
    </div>`;
  }).join('');
  const manquantes = (categTypeAffiche==='depense'?DEFAULT_CATEG_DEPENSE:DEFAULT_CATEG_REVENU)
    .filter(n=>!list.some(c=>c.nom.toLowerCase()===n.toLowerCase()));
  const r = document.getElementById('categRestore');
  if (r) {
    r.style.display = manquantes.length ? '' : 'none';
    r.textContent = `Rajouter les ${manquantes.length} catégorie${manquantes.length>1?'s':''} par défaut supprimée${manquantes.length>1?'s':''}`;
  }
}
// Un seul écouteur délégué : aucun nom de catégorie n'est injecté dans un attribut onclick.
document.addEventListener('click', e=>{
  const mv = e.target.closest('[data-categ-move]');
  if (mv) { e.stopPropagation(); return deplacerCategorie(parseInt(mv.dataset.categMove), parseInt(mv.dataset.dir)); }
  const row = e.target.closest('[data-categ-edit]');
  if (row) openCategorieModal(categTypeAffiche, parseInt(row.dataset.categEdit));
});
document.addEventListener('keydown', e=>{
  if ((e.key==='Enter' || e.key===' ') && e.target.matches?.('[data-categ-edit]')) {
    e.preventDefault(); openCategorieModal(categTypeAffiche, parseInt(e.target.dataset.categEdit));
  }
});
function deplacerCategorie(i, dir) {
  const list = ensureCategState()[categTypeAffiche];
  const j = i+dir;
  if (j<0 || j>=list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  renderAll();
}
function restaurerCategoriesParDefaut() {
  const list = ensureCategState()[categTypeAffiche];
  (categTypeAffiche==='depense'?DEFAULT_CATEG_DEPENSE:DEFAULT_CATEG_REVENU).forEach(nom=>{
    if (!list.some(c=>c.nom.toLowerCase()===nom.toLowerCase()))
      list.splice(Math.max(0, list.findIndex(c=>c.nom===CATEG_REPLI)), 0, {nom, couleur:DEFAULT_CATEG_COLORS[nom]||'#95a5a6', desc:''});
  });
  renderAll();
  notify('Catégories par défaut rajoutées');
}

// ═══════════════════════════════════════
//  Fenêtre d'ajout / de modification
// ═══════════════════════════════════════
let categEdition = null; // {type, index} ; index null = nouvelle catégorie
// Bouton « Ajouter » de Paramètres › Catégories : nouvelle catégorie du type affiché.
function openNouvelleCategorie() { openCategorieModal(categTypeAffiche, null); }
function openCategorieModal(type, index) {
  const list = getCategObjets(type);
  const c = index!==null && index!==undefined ? list[index] : null;
  categEdition = {type, index: c ? index : null};
  const repli = c && c.nom===CATEG_REPLI;
  document.getElementById('catModalTitle').textContent = c ? 'Modifier la catégorie' : 'Nouvelle catégorie';
  document.getElementById('catType').value = type;
  document.getElementById('catType').disabled = !!c;
  document.getElementById('catNom').value = c ? c.nom : '';
  document.getElementById('catNom').disabled = repli;
  document.getElementById('catDesc').value = c ? (c.desc||'') : '';
  document.getElementById('catRembourser').checked = c ? categARembourser(c.nom) : true;
  majCategRembourserVisible();
  const utilisees = new Set(list.map(x=>x.couleur));
  const couleur = c ? c.couleur : (CATEG_PALETTE.find(p=>!utilisees.has(p)) || CATEG_PALETTE[0]);
  renderCategPalette(couleur);
  // Suppression : impossible pour « Autre » ; demande une catégorie de remplacement si elle est utilisée.
  const zone = document.getElementById('catDeleteZone');
  zone.style.display = c && !repli ? '' : 'none';
  if (c && !repli) {
    const u = usageCategorie(type, c.nom), usage = decrireUsage(u);
    document.getElementById('catUsage').textContent = usage ? `Utilisée par : ${usage}.` : 'Utilisée nulle part.';
    const rempl = document.getElementById('catRemplacementWrap');
    rempl.style.display = usage ? '' : 'none';
    document.getElementById('catRemplacement').innerHTML = list.filter(x=>x.nom!==c.nom)
      .map(x=>`<option value="${esc(x.nom)}"${x.nom===CATEG_REPLI?' selected':''}>${esc(x.nom)}</option>`).join('');
  }
  document.getElementById('catRepliNote').style.display = repli ? '' : 'none';
  document.getElementById('catDeleteBtn').style.display = c && !repli ? '' : 'none';
  updateCategPreview();
  openModal('modalCategorie');
  setTimeout(()=>document.getElementById(repli?'catDesc':'catNom').focus(), 50);
}
// La case « À rembourser » ne concerne que les dépenses (le type se choisit pour une nouvelle catégorie).
function majCategRembourserVisible() {
  const w = document.getElementById('catRembourserWrap');
  if (w) w.style.display = document.getElementById('catType').value==='depense' ? '' : 'none';
}
document.addEventListener('change', e=>{ if (e.target.id==='catType') majCategRembourserVisible(); });
function renderCategPalette(selected) {
  const wrap = document.getElementById('catPalette');
  const custom = !CATEG_PALETTE.includes(selected);
  wrap.innerHTML = CATEG_PALETTE.map(c=>`<button type="button" class="accent-opt${c===selected?' sel':''}" style="background:${c}" data-categ-color="${c}" title="${c}" aria-label="Couleur ${c}"></button>`).join('')
    + `<label class="accent-custom" title="Couleur personnalisée"><input type="color" id="catCouleurCustom" value="${HEX6.test(selected)?selected:'#95a5a6'}"> ${custom?'<strong>Personnalisée</strong>':'Personnalisée'}</label>`;
  wrap.dataset.selected = selected;
}
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-categ-color]');
  if (!b) return;
  renderCategPalette(b.dataset.categColor);
  updateCategPreview();
});
document.addEventListener('input', e=>{
  if (e.target.id==='catCouleurCustom' && HEX6.test(e.target.value)) {
    document.getElementById('catPalette').dataset.selected = e.target.value.toLowerCase();
    document.querySelectorAll('#catPalette .accent-opt').forEach(o=>o.classList.remove('sel'));
    updateCategPreview();
  }
  if (e.target.id==='catNom' || e.target.id==='catDesc') updateCategPreview();
});
function updateCategPreview() {
  const nom = document.getElementById('catNom').value.trim() || 'Nouvelle catégorie';
  const c = document.getElementById('catPalette').dataset.selected || '#95a5a6';
  document.getElementById('catPreview').innerHTML = `<span class="badge" style="background:${c}22;color:${c}">${esc(nom)}</span>
    <span class="set-dot" style="background:${c};width:12px;height:12px"></span>`;
}
function saveCategorie() {
  if (!categEdition) return;
  const type = categEdition.index===null ? document.getElementById('catType').value : categEdition.type;
  const cats = ensureCategState();
  const list = cats[type];
  const ancien = categEdition.index!==null ? list[categEdition.index] : null;
  const nom = (ancien && ancien.nom===CATEG_REPLI) ? CATEG_REPLI : document.getElementById('catNom').value.trim().replace(/\s+/g,' ');
  const couleur = (document.getElementById('catPalette').dataset.selected||'').toLowerCase();
  const desc = document.getElementById('catDesc').value.trim().slice(0,120);
  const rembourser = document.getElementById('catRembourser').checked;
  if (!nom) { notify('Nom requis', true); return; }
  if (nom.length > CATEG_NOM_MAX) { notify(`Nom trop long (${CATEG_NOM_MAX} caractères maximum)`, true); return; }
  if (nom===CATEG_TRANSFERT) { notify('Nom réservé aux virements entre comptes', true); return; }
  if (!HEX6.test(couleur)) { notify('Couleur invalide', true); return; }
  if (list.some((c,i)=>i!==categEdition.index && c.nom.toLowerCase()===nom.toLowerCase())) { notify(`« ${nom} » existe déjà dans les ${CATEG_TYPES[type].toLowerCase()}`, true); return; }
  if (ancien) {
    if (ancien.nom!==nom) reaffecterCategorie(type, ancien.nom, nom);
    Object.assign(ancien, {nom, couleur, desc});
    if (type==='depense') ancien.rembourser = rembourser;
  } else {
    // Nouvelle catégorie : avant « Autre », qui reste en fin de liste.
    const iAutre = list.findIndex(c=>c.nom===CATEG_REPLI);
    list.splice(iAutre<0 ? list.length : iAutre, 0, type==='depense' ? {nom, couleur, desc, rembourser} : {nom, couleur, desc});
    categTypeAffiche = type;
  }
  closeModal('modalCategorie');
  notify(ancien ? (ancien.nom!==nom ? 'Catégorie renommée partout' : 'Catégorie modifiée') : `Catégorie « ${nom} » ajoutée`);
  renderAll();
}
function deleteCategorie() {
  if (!categEdition || categEdition.index===null) return;
  const {type, index} = categEdition;
  const list = ensureCategState()[type];
  const c = list[index];
  if (!c || c.nom===CATEG_REPLI) return;
  const usage = decrireUsage(usageCategorie(type, c.nom));
  const rempl = document.getElementById('catRemplacement').value || CATEG_REPLI;
  if (!confirm(usage ? `Supprimer « ${c.nom} » ?\n\n${usage} passeront dans « ${rempl} ».` : `Supprimer « ${c.nom} » ?`)) return;
  if (usage) reaffecterCategorie(type, c.nom, rempl);
  else reaffecterCategorie(type, c.nom, null); // nettoie un éventuel budget prévisionnel à 0
  list.splice(index, 1);
  closeModal('modalCategorie');
  notify(`Catégorie « ${c.nom} » supprimée`);
  renderAll();
}
