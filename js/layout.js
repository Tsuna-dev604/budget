// ═══════════════════════════════════════
//  DISPOSITION DES PAGES — réglable directement sur chaque page (généralisation de l'ancienne
//  disposition de la Synthèse, js/synthese-layout.js)
//
//  Balisage :
//    <div class="page-blocks" data-layout="budget.blocks" data-layout-label="Blocs">   ← conteneur
//      <div class="card page-block" data-block="operations" data-span="12">…</div>      ← bloc
//    data-span     : largeur par défaut sur la grille de 12 colonnes (défaut 12) ;
//    data-label    : nom affiché dans « ＋ Ajouter » (défaut : le .card-title du bloc) ;
//    data-sizable="0" sur le conteneur : ordre et visibilité seulement (rangées d'indicateurs en auto-fit).
//    data-masonry="1" sur le conteneur : blocs empilés par colonne, sans vide sous un bloc plus court que son voisin ;
//    data-split-from="ancien" : bloc issu du découpage d'un ancien bloc, dont il reprend place, largeur et visibilité.
//  Chaque page (<section>) qui contient au moins un conteneur reçoit, dans son placeholder
//  <div class="layout-toolbar" data-layout-section="ID"></div>, les boutons « ＋ Ajouter » et « ✎ Modifier la page ».
//
//  Mode édition :
//    - glisser-déposer pour réordonner (dans un même conteneur) ; souris : toute la carte ;
//      tactile : la poignée ⠿ (le reste de la carte garde le défilement) ;
//    - coin ↘ : largeur (3 à 12 colonnes) et hauteur ; double-clic = taille par défaut ;
//    - ✕ : retire le bloc (rien n'est supprimé, il reste dans « ＋ Ajouter »).
//
//  Stocké dans state.settings.layouts[clé du conteneur] = [{id, visible, span, h}] (synchronisé avec le cloud).
//  Toujours relu via normalizeLayoutList() : id inconnu ignoré, bloc ajouté dans une version future placé à la
//  fin. L'ancienne disposition de la Synthèse (state.settings.syntheseLayout {kpis, blocks}) est relue telle quelle.
// ═══════════════════════════════════════
const LAYOUT_SPAN_MIN = 3, LAYOUT_COLS = 12;
const LAYOUT_H_MIN = 120, LAYOUT_H_MAX = 1400;
const LEGACY_SYNTHESE_KEYS = {'synthese.kpis':'kpis', 'synthese.blocks':'blocks'};

// ── Conteneurs et valeurs par défaut (lues une fois dans le HTML, avant toute réorganisation) ──
const layoutContainers = () => [...document.querySelectorAll('[data-layout]')];
const layoutSizable = c => c.dataset.sizable !== '0';
const layoutBlocks = c => [...c.querySelectorAll(':scope > [data-block]')];
function layoutDefaults(c) {
  if (!c._layoutDefaults) {
    c._layoutDefaults = layoutBlocks(c).map(el=>({
      id: el.dataset.block,
      span: Math.min(LAYOUT_COLS, Math.max(LAYOUT_SPAN_MIN, parseInt(el.dataset.span)||LAYOUT_COLS)),
      label: el.dataset.label || el.querySelector('.card-title')?.textContent.trim() || el.dataset.block,
      hidden: el.dataset.hidden==='1',     // masqué par défaut (disponible dans « ＋ Ajouter »)
      replaces: el.dataset.replaces || '', // bloc ajouté dans une version ultérieure, qui prend la place de celui-ci
      splitFrom: el.dataset.splitFrom || '', // ancien bloc découpé en plusieurs, dont celui-ci
    }));
  }
  return c._layoutDefaults;
}
const layoutContainer = key => document.querySelector(`[data-layout="${key}"]`);
function layoutLabelOf(key, id) {
  const c = layoutContainer(key);
  return (c && layoutDefaults(c).find(d=>d.id===id)?.label) || id;
}

// ── Lecture / écriture ──
function normalizeLayoutList(saved, defaults, sizable) {
  const known = new Map(defaults.map(d=>[d.id, d]));
  const out = [], seen = new Set();
  const make = (e, d) => {
    const item = {id:d.id, visible: e ? e.visible!==false : !d.hidden};
    if (sizable) {
      const span = e && Number.isInteger(e.span) ? e.span
        : e && e.width==='full' ? 12 : e && e.width==='half' ? 6 : d.span; // ancien format
      item.span = Math.min(LAYOUT_COLS, Math.max(LAYOUT_SPAN_MIN, span));
      const h = e && Number.isFinite(e.h) ? Math.round(e.h) : null;
      item.h = h===null ? null : Math.min(LAYOUT_H_MAX, Math.max(LAYOUT_H_MIN, h));
    }
    return item;
  };
  // Ancien bloc découpé depuis : remplacé, au même endroit, par les blocs qui en sont issus.
  const entrees = (Array.isArray(saved) ? saved : []).flatMap(e=>{
    const parts = e && e.id && !known.has(e.id) ? defaults.filter(d=>d.splitFrom===e.id) : [];
    return parts.length ? parts.map(d=>({id:d.id, visible:e.visible, span:e.span})) : [e];
  });
  entrees.forEach(e=>{
    if (!e || typeof e!=='object' || !known.has(e.id) || seen.has(e.id)) return;
    seen.add(e.id); out.push(make(e, known.get(e.id)));
  });
  defaults.forEach(d=>{
    if (seen.has(d.id)) return;
    // Disposition enregistrée avant l'arrivée de ce bloc : il prend la place (et la visibilité) du bloc remplacé.
    const i = d.replaces ? out.findIndex(o=>o.id===d.replaces) : -1;
    if (i<0 || !seen.has(d.replaces)) { out.push(make(null, d)); return; }
    const item = make(null, d);
    item.visible = out[i].visible;
    out[i].visible = false;
    out.splice(i+1, 0, item);
  });
  return out;
}
function getLayout(key) {
  const c = layoutContainer(key);
  if (!c) return [];
  const s = state.settings || {};
  let saved = s.layouts && s.layouts[key];
  if (saved===undefined && LEGACY_SYNTHESE_KEYS[key] && s.syntheseLayout) saved = s.syntheseLayout[LEGACY_SYNTHESE_KEYS[key]];
  return normalizeLayoutList(saved, layoutDefaults(c), layoutSizable(c));
}
function setLayout(key, list) {
  if (!state.settings) state.settings = {};
  if (!state.settings.layouts || typeof state.settings.layouts!=='object') state.settings.layouts = {};
  state.settings.layouts[key] = list;
  renderAll(); // ré-applique la disposition, recrée les graphiques à la bonne taille et sauvegarde
}

// ── Application (appelée au début de chaque rendu complet) ──
let layoutEditingSection = null; // id de la page en cours d'édition
let layoutDrag = null;           // glisser ou redimensionnement en cours : on ne réordonne pas le DOM pendant ce temps

function applyLayouts() {
  ensureLayoutToolbars();
  ensureLayoutControls();
  if (layoutDrag) return;
  layoutContainers().forEach(c=>{
    const list = getLayout(c.dataset.layout);
    const sizable = layoutSizable(c);
    list.forEach(b=>{
      const el = c.querySelector(`:scope > [data-block="${b.id}"]`);
      if (!el) return;
      el.style.display = b.visible ? '' : 'none';
      if (sizable) applyBlockSize(el, b.span, b.h);
      c.appendChild(el);
    });
    c.classList.toggle('layout-all-hidden', !list.some(b=>b.visible));
  });
  document.querySelectorAll('.layout-toolbar[data-layout-section]').forEach(t=>renderLayoutAddMenu(t.dataset.layoutSection));
}
// Conteneurs data-masonry : nombre de rangées de 2 px occupées par chaque bloc, tenu à jour quand sa hauteur change.
const LAYOUT_ROW = 2;
const layoutMasonryObserver = typeof ResizeObserver==='undefined' ? null : new ResizeObserver(entries=>{
  entries.forEach(({target:el})=>{
    const gap = parseFloat(getComputedStyle(el.parentElement).columnGap) || 16;
    el.style.setProperty('--rows', Math.ceil((el.offsetHeight + gap)/LAYOUT_ROW));
  });
});
function applyBlockSize(el, span, h) {
  el.style.gridColumn = `span ${span}`;
  el.classList.toggle('has-h', !!h);
  if (h) el.style.setProperty('--block-h', h+'px'); else el.style.removeProperty('--block-h');
}

// Boutons « ＋ Ajouter » / « ✎ Modifier la page » de chaque page (créés une fois).
function ensureLayoutToolbars() {
  document.querySelectorAll('.layout-toolbar[data-layout-section]').forEach(t=>{
    if (t.dataset.ready) return;
    t.dataset.ready = '1';
    const sec = t.dataset.layoutSection;
    t.innerHTML = `
      <div class="layout-menu" data-layout-menu="${sec}">
        <button type="button" class="btn" data-layout-action="menu" title="Réafficher un bloc retiré">${ic('plus')} Ajouter</button>
        <div class="layout-menu-list"></div>
      </div>
      <button type="button" class="btn" data-layout-action="edit" title="Déplacer, redimensionner ou retirer les blocs">${ic('layout')} Modifier la page</button>`;
    const section = document.getElementById(sec);
    if (section && !section.querySelector('.layout-edit-hint')) {
      const hint = document.createElement('div');
      hint.className = 'layout-edit-hint';
      hint.textContent = 'Glissez un bloc pour le déplacer · coin ↘ pour le redimensionner (double-clic : taille par défaut) · croix pour le retirer';
      const head = t.closest('.page-head') || t.parentElement;
      head.insertAdjacentElement('afterend', hint);
    }
  });
}
// Poignée, bouton ✕ et coin de redimensionnement : ajoutés une fois à chaque bloc (visibles en mode édition).
function ensureLayoutControls() {
  layoutContainers().forEach(c=>{
    const sizable = layoutSizable(c);
    layoutBlocks(c).forEach(el=>{
      if (el.querySelector(':scope > .layout-handle')) return;
      const handle = document.createElement('div');
      handle.className = 'layout-handle'; handle.title = 'Glisser pour déplacer'; handle.innerHTML = ic('grip');
      const remove = document.createElement('button');
      remove.type = 'button'; remove.className = 'layout-remove'; remove.title = 'Retirer de la page'; remove.innerHTML = ic('x');
      remove.addEventListener('click', e=>{ e.stopPropagation(); removeLayoutItem(c.dataset.layout, el.dataset.block); });
      el.append(handle, remove);
      if (c.dataset.masonry && layoutMasonryObserver) layoutMasonryObserver.observe(el);
      el.addEventListener('pointerdown', e=>startLayoutDrag(e, el));
      if (sizable) {
        const rz = document.createElement('div');
        rz.className = 'layout-resize'; rz.title = 'Redimensionner (double-clic : taille par défaut)';
        const badge = document.createElement('div'); badge.className = 'layout-size-badge';
        rz.addEventListener('pointerdown', e=>startLayoutResize(e, el));
        rz.addEventListener('dblclick', e=>{ e.stopPropagation(); resetBlockSize(c.dataset.layout, el.dataset.block); });
        el.append(rz, badge);
      }
    });
  });
}

// ── Mode édition ──
const layoutEditing = el => !!layoutEditingSection && el.closest('.section')?.id === layoutEditingSection;
function toggleLayoutEdit(sectionId, force) {
  const on = typeof force==='boolean' ? force : layoutEditingSection!==sectionId;
  document.querySelectorAll('.section.layout-editing').forEach(s=>s.classList.remove('layout-editing'));
  layoutEditingSection = on ? sectionId : null;
  if (on) document.getElementById(sectionId)?.classList.add('layout-editing');
  document.querySelectorAll('.layout-toolbar [data-layout-action="edit"]').forEach(btn=>{
    const actif = btn.closest('.layout-toolbar').dataset.layoutSection===layoutEditingSection;
    btn.innerHTML = actif ? `${ic('check')} Terminé` : `${ic('layout')} Modifier la page`;
    btn.classList.toggle('btn-gold', actif);
  });
}
// Rétrocompatibilité (ancien bouton de la Synthèse)
function toggleSyntheseEdit(force) { toggleLayoutEdit('synthese', force); }

// ── Retirer / ajouter ──
function removeLayoutItem(key, id) {
  const list = getLayout(key);
  const item = list.find(x=>x.id===id);
  if (!item) return;
  item.visible = false;
  setLayout(key, list);
  notify(`« ${layoutLabelOf(key, id)} » retiré — réaffichez-le avec « Ajouter »`);
}
function addLayoutItem(key, id) {
  const list = getLayout(key);
  const i = list.findIndex(x=>x.id===id);
  if (i<0) return;
  const [item] = list.splice(i, 1);
  item.visible = true;
  list.push(item); // ajouté à la fin, à déplacer ensuite si besoin
  closeLayoutMenus();
  setLayout(key, list);
  const el = layoutContainer(key)?.querySelector(`:scope > [data-block="${id}"]`);
  if (el) {
    el.scrollIntoView({behavior:'smooth', block:'center'});
    el.classList.remove('layout-flash'); void el.offsetWidth; el.classList.add('layout-flash');
  }
}
function resetPageLayout(sectionId) {
  closeLayoutMenus();
  const sec = document.getElementById(sectionId);
  if (!sec || !confirm('Revenir à la disposition par défaut de cette page ?')) return;
  if (!state.settings) state.settings = {};
  const layouts = state.settings.layouts || {};
  sec.querySelectorAll('[data-layout]').forEach(c=>{
    delete layouts[c.dataset.layout];
    if (LEGACY_SYNTHESE_KEYS[c.dataset.layout]) delete state.settings.syntheseLayout;
  });
  state.settings.layouts = layouts;
  renderAll();
  notify('Disposition par défaut rétablie');
}

// ── Menu « ＋ Ajouter » d'une page ──
function renderLayoutAddMenu(sectionId) {
  const menu = document.querySelector(`[data-layout-menu="${sectionId}"]`);
  const sec = document.getElementById(sectionId);
  if (!menu || !sec) return;
  const listEl = menu.querySelector('.layout-menu-list');
  const groups = [...sec.querySelectorAll('[data-layout]')].map(c=>{
    const key = c.dataset.layout;
    const hidden = getLayout(key).filter(b=>!b.visible);
    if (!hidden.length) return '';
    // Les clés et ids viennent du HTML de l'application (jamais de la saisie) : passés via data-*.
    return `<div class="layout-menu-title">${esc(c.dataset.layoutLabel||'Blocs')}</div>` + hidden.map(b=>
      `<button type="button" data-layout-add="${esc(key)}" data-id="${esc(b.id)}">${ic('plus')} ${esc(layoutLabelOf(key, b.id))}</button>`).join('');
  }).join('');
  listEl.innerHTML = (groups || '<div class="layout-menu-empty">Tout est déjà affiché. Retirez un bloc avec sa croix en mode « Modifier la page ».</div>')
    + `<div class="layout-menu-sep"></div><button type="button" data-layout-reset="${esc(sectionId)}">${ic('rotate-ccw')} Disposition par défaut</button>`;
}
// Menus déroulants simples (« ⋯ Outils ») : même style et même fermeture que « ＋ Ajouter ».
function toggleSimpleMenu(e, id) {
  if (e) e.stopPropagation();
  const m = document.getElementById(id);
  if (!m) return;
  const wasOpen = m.classList.contains('open');
  closeLayoutMenus();
  if (!wasOpen) m.classList.add('open');
}
function closeLayoutMenus() {
  document.querySelectorAll('.layout-menu.open').forEach(m=>m.classList.remove('open'));
}
// Un seul écouteur délégué pour toutes les barres d'outils de disposition.
document.addEventListener('click', e=>{
  const t = e.target.closest('[data-layout-action],[data-layout-add],[data-layout-reset]');
  if (!t) { if (!e.target.closest('.layout-menu')) closeLayoutMenus(); return; }
  if (t.dataset.layoutAdd) return addLayoutItem(t.dataset.layoutAdd, t.dataset.id);
  if (t.dataset.layoutReset) return resetPageLayout(t.dataset.layoutReset);
  const sec = t.closest('.layout-toolbar').dataset.layoutSection;
  if (t.dataset.layoutAction==='edit') { closeLayoutMenus(); toggleLayoutEdit(sec); }
  else if (t.dataset.layoutAction==='menu') {
    e.stopPropagation();
    const m = t.closest('.layout-menu');
    const wasOpen = m.classList.contains('open');
    closeLayoutMenus();
    if (!wasOpen) { renderLayoutAddMenu(sec); m.classList.add('open'); }
  }
});
document.addEventListener('keydown', e=>{
  if (e.key!=='Escape') return;
  closeLayoutMenus();
  if (layoutEditingSection && !layoutDrag) toggleLayoutEdit(layoutEditingSection, false);
});

// ── Glisser-déposer (Pointer Events : souris, tactile et stylet) ──
const LAYOUT_INTERACTIVE = 'button,input,select,textarea,a,label,.month-tab,.sub-tab,.recap-toggle,.layout-resize,canvas,tr[data-onclick],.categ-filter-badge';
function startLayoutDrag(e, el) {
  if (!layoutEditing(el) || layoutDrag || e.button!==0) return;
  const onHandle = !!e.target.closest('.layout-handle');
  if (!onHandle && (e.pointerType!=='mouse' || e.target.closest(LAYOUT_INTERACTIVE))) return;
  // Un bloc imbriqué (bloc dans un bloc) : seul le plus proche réagit.
  if (e.target.closest('[data-block]')!==el && !onHandle) return;
  e.preventDefault(); e.stopPropagation();
  const container = el.parentElement;
  layoutDrag = {
    mode:'move', el, container, key:container.dataset.layout,
    startX:e.clientX, startY:e.clientY, x:e.clientX, y:e.clientY, started:false, lastMove:0, ghost:null, raf:0,
  };
  window.addEventListener('pointermove', onLayoutPointerMove);
  window.addEventListener('pointerup', endLayoutPointer);
  window.addEventListener('pointercancel', endLayoutPointer);
}
function onLayoutPointerMove(e) {
  const d = layoutDrag;
  if (!d) return;
  d.x = e.clientX; d.y = e.clientY;
  if (d.mode==='resize') return updateLayoutResize();
  if (!d.started) {
    if (Math.hypot(d.x-d.startX, d.y-d.startY) < 6) return;
    d.started = true;
    d.el.classList.add('layout-dragging');
    document.body.classList.add('layout-drag-active');
    d.ghost = document.createElement('div');
    d.ghost.className = 'layout-ghost';
    d.ghost.textContent = layoutLabelOf(d.key, d.el.dataset.block);
    document.body.appendChild(d.ghost);
    d.raf = requestAnimationFrame(layoutAutoScroll);
  }
  d.ghost.style.left = d.x+'px'; d.ghost.style.top = d.y+'px';
  layoutReorderAt(d.x, d.y);
}
// Insère le bloc déplacé avant / après le bloc survolé (même conteneur uniquement).
function layoutReorderAt(x, y, force) {
  const d = layoutDrag;
  const now = performance.now();
  if (!force && now - d.lastMove < 90) return; // évite l'oscillation pendant que la grille se réorganise
  let hit = document.elementFromPoint(x, y)?.closest('[data-block]');
  while (hit && hit.parentElement!==d.container) hit = hit.parentElement?.closest('[data-block]');
  const cw = d.container.getBoundingClientRect().width;
  if (hit && hit!==d.el) {
    const r = hit.getBoundingClientRect();
    const pleineLargeur = r.width > cw*0.75;
    // Blocs empilés dans la même colonne : c'est la hauteur du pointeur qui décide, comme en pleine largeur.
    const memeColonne = !!d.container.dataset.masonry && Math.abs(r.left - d.el.getBoundingClientRect().left) < 8;
    const before = pleineLargeur || memeColonne ? y < r.top + r.height/2 : x < r.left + r.width/2;
    const ref = before ? hit : hit.nextSibling;
    if (ref!==d.el && ref!==d.el.nextSibling) { d.container.insertBefore(d.el, ref); d.lastMove = now; }
    return;
  }
  // Sous le dernier bloc visible : on place à la fin.
  const visibles = layoutBlocks(d.container).filter(c=>c.style.display!=='none');
  const last = visibles[visibles.length-1];
  const cr = d.container.getBoundingClientRect();
  if (last && last!==d.el && x>=cr.left && x<=cr.right && y > last.getBoundingClientRect().bottom && y < cr.bottom + 80) {
    d.container.appendChild(d.el); d.lastMove = now;
  }
}
// Défilement automatique près des bords de la fenêtre pendant le glisser.
function layoutAutoScroll() {
  const d = layoutDrag;
  if (!d || !d.started) return;
  const zone = 70, h = window.innerHeight;
  const v = d.y < zone ? -Math.ceil((zone-d.y)/4) : d.y > h-zone ? Math.ceil((d.y-(h-zone))/4) : 0;
  if (v) { window.scrollBy(0, v); layoutReorderAt(d.x, d.y); }
  d.raf = requestAnimationFrame(layoutAutoScroll);
}

// ── Redimensionnement (coin ↘) : largeur aimantée sur la grille de 12 colonnes, hauteur par pas de 10 px ──
function startLayoutResize(e, el) {
  if (!layoutEditing(el) || layoutDrag || e.button!==0) return;
  e.preventDefault(); e.stopPropagation();
  const container = el.parentElement;
  const gap = parseFloat(getComputedStyle(container).columnGap) || 16;
  const cw = container.getBoundingClientRect().width;
  const item = getLayout(container.dataset.layout).find(b=>b.id===el.dataset.block);
  if (!item) return;
  layoutDrag = {mode:'resize', el, key:container.dataset.layout, gap, colW:(cw - gap*(LAYOUT_COLS-1))/LAYOUT_COLS,
    rect: el.getBoundingClientRect(), span:item.span, h:item.h,
    startX:e.clientX, startY:e.clientY, x:e.clientX, y:e.clientY, moved:false};
  document.body.classList.add('layout-resize-active');
  window.addEventListener('pointermove', onLayoutPointerMove);
  window.addEventListener('pointerup', endLayoutPointer);
  window.addEventListener('pointercancel', endLayoutPointer);
}
function updateLayoutResize() {
  const d = layoutDrag;
  // Un simple clic (ou le double-clic de réinitialisation) ne doit pas figer une taille.
  if (!d.moved && Math.hypot(d.x-d.startX, d.y-d.startY) < 4) return;
  d.moved = true;
  d.el.classList.add('is-resizing');
  const w = d.x - d.rect.left;
  d.span = Math.min(LAYOUT_COLS, Math.max(LAYOUT_SPAN_MIN, Math.round((w + d.gap)/(d.colW + d.gap))));
  const top = d.el.getBoundingClientRect().top; // le bloc peut changer de ligne en s'élargissant
  d.h = Math.min(LAYOUT_H_MAX, Math.max(LAYOUT_H_MIN, Math.round((d.y - top)/10)*10));
  applyBlockSize(d.el, d.span, d.h);
  const badge = d.el.querySelector(':scope > .layout-size-badge');
  if (badge) badge.textContent = `${d.span}/12 · ${d.h} px`;
}
function resetBlockSize(key, id) {
  const list = getLayout(key);
  const item = list.find(b=>b.id===id);
  const def = layoutDefaults(layoutContainer(key)).find(b=>b.id===id);
  if (!item || !def) return;
  item.span = def.span; item.h = null;
  setLayout(key, list);
}

// ── Fin du geste : on lit l'ordre / la taille dans le DOM et on enregistre ──
function endLayoutPointer() {
  const d = layoutDrag;
  window.removeEventListener('pointermove', onLayoutPointerMove);
  window.removeEventListener('pointerup', endLayoutPointer);
  window.removeEventListener('pointercancel', endLayoutPointer);
  if (!d) return;
  layoutDrag = null;
  document.body.classList.remove('layout-drag-active', 'layout-resize-active');
  if (d.mode==='resize') {
    d.el.classList.remove('is-resizing');
    if (!d.moved) return;
    const list = getLayout(d.key);
    const item = list.find(b=>b.id===d.el.dataset.block);
    if (item) { item.span = d.span; item.h = d.h; setLayout(d.key, list); }
    return;
  }
  if (!d.started) return; // simple clic
  layoutDrag = d; layoutReorderAt(d.x, d.y, true); layoutDrag = null; // position finale, même relâchée très vite
  cancelAnimationFrame(d.raf);
  if (d.ghost) d.ghost.remove();
  d.el.classList.remove('layout-dragging');
  // Un clic est émis juste après le relâchement : on l'absorbe pour ne pas déclencher un bouton du bloc.
  // Retiré peu après : en tactile, aucun clic ne suit, et le garde ne doit pas avaler le clic suivant.
  const guard = ev=>{ ev.stopPropagation(); ev.preventDefault(); };
  window.addEventListener('click', guard, true);
  setTimeout(()=>window.removeEventListener('click', guard, true), 60);
  const list = getLayout(d.key);
  const order = layoutBlocks(d.container).map(c=>c.dataset.block);
  list.sort((a,b)=>order.indexOf(a.id) - order.indexOf(b.id));
  setLayout(d.key, list);
}
