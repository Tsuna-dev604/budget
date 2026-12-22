// ═══════════════════════════════════════
//  Navigation — sidebar rétractable (desktop) / drawer (mobile)
// ═══════════════════════════════════════
const SECTION_TITLES = {
  synthese: 'Synthèse',
  plan: 'Budget',
  budget: 'Opérations',
  comptes: 'Comptes',
  actifs: 'Patrimoine',
  immobilier: 'Immobilier',
  simu_pea: 'Investissements',
  simulations: 'Simulations',
  projets: 'Objectifs',
  famille: 'Famille',
  joint: 'Compte joint',
  parametres: 'Paramètres'
};

function showSection(id, tab) {
  // Page masquée dans Paramètres › Bandeau latéral : inaccessible (liens internes compris).
  if (id!=='parametres' && navHiddenIds().includes(id)) { notify('Cette page est masquée (Paramètres › Bandeau latéral)', true); return; }
  if (typeof layoutEditingSection!=='undefined' && layoutEditingSection && layoutEditingSection!==id) toggleLayoutEdit(layoutEditingSection, false);
  document.querySelectorAll('.section').forEach(s=>s.classList.remove('active'));
  document.querySelectorAll('.nav-item').forEach(t=>t.classList.remove('active'));
  const target = document.getElementById(id);
  if (target) target.classList.add('active');
  if (tab) tab.classList.add('active');

  // La navigation elle-même (section visible, titre) ne doit jamais être bloquée
  // par une erreur de rendu des données (ex. souci réseau/cloud) : on l'applique d'abord.
  const mobileTitle = document.getElementById('mobileTitle');
  if (mobileTitle) mobileTitle.textContent = SECTION_TITLES[id] || '';
  closeSidebarMobile();

  // Changer de page ne modifie aucune donnée : on dessine seulement la page si elle n'est pas à jour.
  try {
    if (typeof renderSectionSiBesoin === 'function' && document.body.classList.contains('authed')) renderSectionSiBesoin(id);
  } catch (e) {
    console.error('Erreur lors du rendu de la section', id, e);
    notify('Impossible d\'actualiser certaines données. Vérifiez votre connexion puis réessayez.', true);
  }
}

// ── Sous-onglets internes à une page (Immobilier, Patrimoine…) ──
// Scopé à la section parente pour éviter qu'un sous-onglet actif dans une page
// n'efface l'état des sous-onglets d'une autre page (elles ne se réaffectent
// pas globalement, contrairement à un simple querySelectorAll('.sub-tab')).
function showSubTab(sectionId, tabId, el) {
  const section = document.getElementById(sectionId);
  if (!section) return;
  section.querySelectorAll('.sub-section').forEach(s=>s.classList.remove('active'));
  section.querySelectorAll('.sub-tab').forEach(t=>t.classList.remove('active'));
  const target = document.getElementById(tabId);
  if (target) target.classList.add('active');
  if (el) el.classList.add('active');
}

// ── Paramètres : une rubrique affichée à la fois (menu de gauche), mémorisée sur l'appareil ──
function showSettingsPanel(id) {
  const panels = [...document.querySelectorAll('#parametres [data-panel]')];
  if (!panels.some(p=>p.dataset.panel===id)) id = panels[0]?.dataset.panel;
  panels.forEach(p=>p.classList.toggle('active', p.dataset.panel===id));
  document.querySelectorAll('#parametres [data-settings-panel]').forEach(b=>{
    const on = b.dataset.settingsPanel===id;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  try { localStorage.setItem('settingsPanel', id); } catch {}
}
// Ouvre Paramètres directement sur une rubrique (ex. « Catégories » depuis le Budget).
// Sans rubrique (bouton de la barre du haut sur téléphone) : la dernière rubrique consultée reste affichée.
function openSettings(id) {
  showSection('parametres', document.querySelector('.nav-item[data-section="parametres"]'));
  if (id) showSettingsPanel(id);
}
document.addEventListener('click', e=>{
  const b = e.target.closest('[data-settings-panel]');
  if (b) showSettingsPanel(b.dataset.settingsPanel);
});
document.addEventListener('DOMContentLoaded', ()=>{
  let id = null; try { id = localStorage.getItem('settingsPanel'); } catch {}
  showSettingsPanel(id || 'apparence');
});

// ── Mode discret : masquer les montants ──
function updatePrivacyUI() {
  document.documentElement.classList.toggle('amounts-hidden', amountsHidden);
  const btn = document.getElementById('privacyBtn');
  if (!btn) return;
  btn.innerHTML = ic(amountsHidden ? 'eye-off' : 'eye');
  const t = amountsHidden ? 'Afficher les montants' : 'Masquer les montants';
  btn.title = t; btn.setAttribute('aria-label', t); btn.setAttribute('aria-pressed', String(amountsHidden));
  const b2 = document.getElementById('privacyBtnSettings');
  if (b2) { b2.innerHTML = `${ic(amountsHidden ? 'eye' : 'eye-off')} ${amountsHidden ? 'Afficher' : 'Masquer'}`; b2.classList.toggle('btn-gold', amountsHidden); }
}
function toggleAmountsHidden() {
  amountsHidden = !amountsHidden;
  try { localStorage.setItem('hideAmounts', amountsHidden ? '1' : '0'); } catch {}
  updatePrivacyUI();
  if (document.body.classList.contains('authed') && typeof renderAll==='function') renderAll();
}
document.addEventListener('DOMContentLoaded', updatePrivacyUI);

// ── Sidebar rétractable (desktop) ──
function toggleSidebar() {
  const collapsed = document.documentElement.classList.toggle('sidebar-collapsed');
  try { localStorage.setItem('sidebarCollapsed', collapsed ? '1' : '0'); } catch {}
}

// ── Drawer mobile ──
function openSidebarMobile() {
  document.getElementById('sidebar')?.classList.add('open');
  document.getElementById('sidebarOverlay')?.classList.add('show');
}
function closeSidebarMobile() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebarOverlay')?.classList.remove('show');
}

// ── Modales (inchangé) ──
function openModal(id) {
  document.getElementById(id).classList.add('open');
  const d = document.getElementById('bDate');
  if (d && !d.value) d.value = today();
  const od = document.getElementById('opDate');
  if (od && !od.value) od.value = today();
}
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

document.querySelectorAll('.modal-overlay').forEach(m=>{
  m.addEventListener('click', e=>{ if (e.target===m) m.classList.remove('open'); });
});

// ── Clavier et lecteurs d'écran ──
// L'état « sélectionné » est porté par la classe .active (ou .sel) : il est recopié ici pour les lecteurs d'écran.
function majEtatsAria() {
  document.querySelectorAll('button.nav-item').forEach(b=>{
    if (b.classList.contains('active')) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('button.month-tab,button.sub-tab,button.recap-toggle,button.auth-tab,button.geo-row,button.categ-chip[data-categ],.mini-seg button').forEach(b=>
    b.setAttribute('aria-pressed', String(b.classList.contains('active') || b.classList.contains('sel'))));
}
// Un bouton actionné au clavier peut être recréé par le rendu qu'il déclenche : le focus revient alors sur son
// remplaçant (mêmes attributs data-*), sinon la navigation repartirait du haut de la page.
document.addEventListener('click', e=>{
  const b = e.target.closest && e.target.closest('button');
  const cle = b && e.detail===0 ? JSON.stringify(b.dataset) : '{}'; // detail 0 : clic venu du clavier
  setTimeout(()=>{
    majEtatsAria();
    if (cle==='{}' || b.isConnected || document.activeElement!==document.body) return;
    const suivant = [...document.querySelectorAll('button')].find(x=>x.offsetParent && JSON.stringify(x.dataset)===cle);
    if (suivant) suivant.focus({preventScroll:true});
  }, 0);
}, true);
document.addEventListener('DOMContentLoaded', majEtatsAria);

// Fermeture des modales et du drawer mobile avec Échap
document.addEventListener('keydown', e=>{
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.modal-overlay.open').forEach(m=>m.classList.remove('open'));
  closeSidebarMobile();
});

// ═══════════════════════════════════════
//  Panel admin — choix des fenêtres affichées dans le bandeau latéral
//  Stocké dans state.settings.navHidden (liste d'ids de section masquées) : synchronisé avec le cloud.
//  Masquer une entrée ne touche à aucune donnée ; « Paramètres » ne peut pas être masqué.
// ═══════════════════════════════════════
// Pages fusionnées : ancien id → page qui la remplace. Les anciens réglages du bandeau latéral sont repris une fois
// (migrerReglagesPages) : la page fusionnée reste visible si l'une des deux l'était.
const PAGES_FUSIONNEES = {objectifs:'projets'}; // décembre 2026 : Projets + Objectifs = page « Objectifs »
const MIGRATION_PAGES = 'fusion-objectifs-2026-12';
// Appelée par onAuthReady (js/auth.js). Retourne true si les réglages ont changé (à sauvegarder).
// Un nouveau compte a déjà la marque (getDefaultState) ; un ancien compte la reçoit ici, une seule fois, pour qu'une
// page masquée ensuite volontairement ne soit pas réaffichée à l'ouverture suivante.
function migrerReglagesPages() {
  const s = state.settings;
  if (!s || typeof s!=='object') return false;
  const faites = Array.isArray(s.migrationsFaites) ? s.migrationsFaites : [];
  if (faites.includes(MIGRATION_PAGES)) return false;
  const anciennes = Object.keys(PAGES_FUSIONNEES);
  if (Array.isArray(s.navHidden)) {
    const h = new Set(s.navHidden);
    Object.entries(PAGES_FUSIONNEES).forEach(([ancienne, nouvelle])=>{ if (!h.has(ancienne)) h.delete(nouvelle); });
    anciennes.forEach(a=>h.delete(a));
    s.navHidden = [...h];
  }
  if (Array.isArray(s.navOrder)) s.navOrder = s.navOrder.filter(id=>!anciennes.includes(id));
  if (s.layouts && typeof s.layouts==='object') anciennes.forEach(a=>Object.keys(s.layouts).forEach(k=>{ if (k.startsWith(a+'.')) delete s.layouts[k]; }));
  s.migrationsFaites = [...faites, MIGRATION_PAGES];
  return true;
}
const navHiddenIds = () => (state.settings && Array.isArray(state.settings.navHidden)) ? state.settings.navHidden : [];
// Ordre des pages (state.settings.navOrder : ids de section, synchronisé avec le cloud). Une page absente de la
// liste (ajoutée par une mise à jour) garde sa place par défaut, juste après la page qui la précède d'origine.
const navOrderIds = () => (state.settings && Array.isArray(state.settings.navOrder)) ? state.settings.navOrder.filter(x=>typeof x==='string') : [];
function appliquerOrdreNav() {
  const nav = document.getElementById('sidebarNav');
  if (!nav) return [];
  const items = [...nav.querySelectorAll(':scope > .nav-item[data-section]')];
  items.forEach((el, i)=>{ if (el.dataset.ordreDefaut===undefined) el.dataset.ordreDefaut = String(i); });
  const defaut = [...items].sort((a,b)=>a.dataset.ordreDefaut - b.dataset.ordreDefaut).map(el=>el.dataset.section);
  const ordre = navOrderIds().filter(id=>defaut.includes(id));
  defaut.forEach((id, i)=>{
    if (ordre.includes(id)) return;
    const avant = defaut.slice(0, i).reverse().find(x=>ordre.includes(x));
    ordre.splice(avant ? ordre.indexOf(avant)+1 : 0, 0, id);
  });
  const ancre = document.getElementById('sidebarAccounts');
  const parId = Object.fromEntries(items.map(el=>[el.dataset.section, el]));
  ordre.forEach(id=>nav.insertBefore(parId[id], ancre)); // insertBefore déplace l'élément existant
  return ordre.map(id=>parId[id]);
}
function deplacerNav(id, cible) {
  const ordre = appliquerOrdreNav().map(el=>el.dataset.section);
  const i = ordre.indexOf(id);
  if (i<0 || cible<0 || cible>=ordre.length || cible===i) return;
  ordre.splice(cible, 0, ordre.splice(i, 1)[0]);
  if (!state.settings) state.settings = {};
  state.settings.navOrder = ordre;
  renderAll();
}

// Masque les entrées choisies et quitte une page masquée. Appelé à chaque rendu (js/render.js), quelle que soit
// la page affichée : avant, seule la page Paramètres l'appliquait, si bien qu'au rechargement les pages masquées
// réapparaissaient dans le bandeau.
function applyNavVisibility() {
  const items = appliquerOrdreNav();
  const hidden = new Set(navHiddenIds());
  items.forEach(el=>{ el.style.display = hidden.has(el.dataset.section) ? 'none' : ''; });

  // La section active vient d'être masquée : on bascule sur la première visible (ou Paramètres),
  // sans relancer le rendu (on est déjà dedans).
  const active = document.querySelector('.section.active');
  if (active && hidden.has(active.id)) {
    const next = items.find(el=>!hidden.has(el.dataset.section));
    const targetId = next ? next.dataset.section : 'parametres';
    document.querySelectorAll('.section').forEach(s=>s.classList.toggle('active', s.id===targetId));
    document.querySelectorAll('.nav-item').forEach(t=>t.classList.remove('active'));
    const navEl = next || document.querySelector('.sidebar-bottom .nav-item[data-section="parametres"]');
    if (navEl) navEl.classList.add('active');
    const mt = document.getElementById('mobileTitle');
    if (mt) mt.textContent = SECTION_TITLES[targetId] || '';
  }
  return {items, hidden};
}

function renderNavAdmin() {
  const {items, hidden} = applyNavVisibility();
  const list = document.getElementById('navAdminList');
  if (!list) return;
  list.innerHTML = items.map((el, i)=>{
    const id = el.dataset.section;
    const icon = el.querySelector('.nav-icon')?.innerHTML || '';
    const label = el.querySelector('.nav-label')?.textContent || id;
    return `<div class="nav-admin-row${hidden.has(id)?' masquee':''}" draggable="true" data-nav-id="${esc(id)}">
      <span class="nav-admin-grip" title="Glisser pour déplacer">${ic('grip')}</span>
      <label class="nav-admin-label"><input type="checkbox" ${hidden.has(id)?'':'checked'} data-onchange="toggleNavItem('${esc(id)}', this.checked)" aria-label="Afficher ${esc(label)}">
        <span class="nav-admin-icon">${icon}</span><span>${esc(label)}</span></label>
      <button type="button" class="icon-btn" data-action="navMonter" data-id="${esc(id)}" title="Monter" aria-label="Monter ${esc(label)}" ${i===0?'disabled':''}>${ic('chevron-up')}</button>
      <button type="button" class="icon-btn" data-action="navDescendre" data-id="${esc(id)}" title="Descendre" aria-label="Descendre ${esc(label)}" ${i===items.length-1?'disabled':''}>${ic('chevron-down')}</button>
    </div>`;
  }).join('');
}
const rangNav = id => appliquerOrdreNav().findIndex(el=>el.dataset.section===id);
enregistrerActions({
  navMonter:    el => deplacerNav(el.dataset.id, rangNav(el.dataset.id)-1),
  navDescendre: el => deplacerNav(el.dataset.id, rangNav(el.dataset.id)+1),
});
// Glisser-déposer dans la liste des pages (Paramètres › Bandeau latéral).
let navGlisse = null;
document.addEventListener('dragstart', e=>{
  const row = e.target.closest?.('#navAdminList .nav-admin-row');
  if (!row) return;
  navGlisse = row.dataset.navId; row.classList.add('glisse');
  e.dataTransfer.effectAllowed = 'move';
  try { e.dataTransfer.setData('text/plain', navGlisse); } catch {}
});
document.addEventListener('dragover', e=>{
  const row = e.target.closest?.('#navAdminList .nav-admin-row');
  if (!row || !navGlisse) return;
  e.preventDefault();
  document.querySelectorAll('#navAdminList .nav-admin-row').forEach(r=>r.classList.remove('cible-avant','cible-apres'));
  const r = row.getBoundingClientRect();
  row.classList.add(e.clientY < r.top + r.height/2 ? 'cible-avant' : 'cible-apres');
});
document.addEventListener('drop', e=>{
  const row = e.target.closest?.('#navAdminList .nav-admin-row');
  if (!row || !navGlisse) return;
  e.preventDefault();
  const ordre = appliquerOrdreNav().map(el=>el.dataset.section);
  const de = ordre.indexOf(navGlisse);
  let vers = ordre.indexOf(row.dataset.navId) + (row.classList.contains('cible-apres') ? 1 : 0);
  if (de < vers) vers--; // l'élément retiré décale les suivants
  const id = navGlisse; navGlisse = null;
  deplacerNav(id, vers);
});
document.addEventListener('dragend', ()=>{
  navGlisse = null;
  document.querySelectorAll('#navAdminList .nav-admin-row').forEach(r=>r.classList.remove('glisse','cible-avant','cible-apres'));
});
function toggleNavItem(id, visible) {
  if (!state.settings) state.settings = {};
  const hidden = new Set(navHiddenIds());
  if (visible) hidden.delete(id); else hidden.add(id);
  state.settings.navHidden = [...hidden];
  renderAll();
}
function resetNavAdmin() {
  if (!state.settings) state.settings = {};
  state.settings.navHidden = [];
  state.settings.navOrder = []; // ordre d'origine
  renderAll();
}
