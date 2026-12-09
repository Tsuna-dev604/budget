// ═══════════════════════════════════════
//  Thèmes et couleur d'accent — Paramètres › Apparence
//
//  Le thème (data-theme sur <html>) fixe les fonds, textes et couleurs sémantiques (css/style.css).
//  La couleur d'accent (boutons, onglets actifs, courbe principale…) suit le thème (« Auto ») ou une
//  couleur choisie ; elle surcharge alors --gold / --gold2 / --on-accent sur <html>.
//
//  Mémorisés dans localStorage (appliqués avant le premier affichage par le script inline de <head>,
//  sans flash) et dans state.settings.theme / accent pour suivre l'utilisateur d'un appareil à l'autre.
//  toggleTheme() (bascule entre le dernier thème clair et le dernier thème sombre) n'a plus de bouton dans la
//  barre latérale : le thème se choisit dans Paramètres › Apparence. Les fonctions d'affichage tolèrent son absence.
// ═══════════════════════════════════════
const THEMES = [
  {id:'dark',  label:'Marine', mode:'dark',  swatch:['#0a0e1a','#141b2b','#5b8def']},
  {id:'black', label:'Noir',   mode:'dark',  swatch:['#000000','#141414','#e4e4e7']},
  {id:'slate', label:'Ardoise',mode:'dark',  swatch:['#1d2228','#2a3139','#3fb6a8']},
  {id:'light', label:'Blanc',  mode:'light', swatch:['#f4f6fa','#ffffff','#2f5fd6']},
  {id:'cream', label:'Crème',  mode:'light', swatch:['#f4eee2','#fffcf6','#b0521b']},
  {id:'blue',  label:'Bleu',   mode:'light', swatch:['#e8eff9','#ffffff','#1d4ed8']},
  // Thèmes graphiques (css/themes.css) : typographie et décors propres, polices chargées à la demande.
  // Garder les URL identiques à celles de js/theme-early.js (vérifié par tests/themes.test.js).
  {id:'editorial', label:'Éditorial', mode:'light', sig:true,
   desc:'Grotesque très grasse, cercle bleu et orbite, filets noirs, cartes numérotées',
   fonts:'https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700;800;900&family=IBM+Plex+Mono:wght@400;500&display=swap'},
  {id:'neon', label:'Néon', mode:'dark', sig:true,
   desc:'Condensée en capitales, citron acide, bandeau défilant, grille et ombres décalées',
   fonts:'https://fonts.googleapis.com/css2?family=Anton&family=Space+Grotesk:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap'},
  {id:'imaginaire', label:'Imaginaire', mode:'light', sig:true,
   desc:'Serif bombée, nuit étoilée, arc-en-ciel ondulé, contours façon autocollant',
   fonts:'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght,SOFT,WONK@9..144,600..900,0..100,0..1&family=Fredoka:wght@400;500;600&display=swap'},
];
// Aperçus « Aa » des thèmes graphiques : seulement ces deux glyphes, quelques Ko.
const THEME_PREVIEW_FONTS = 'https://fonts.googleapis.com/css2?family=Anton&family=Archivo:wght@900&family=Fraunces:wght@900&text=Aa&display=swap';
const ACCENTS = [
  {id:'auto', label:'Auto (couleur du thème)'},
  {id:'#2f5fd6', label:'Bleu'}, {id:'#6366f1', label:'Indigo'}, {id:'#0d9488', label:'Sarcelle'},
  {id:'#16a34a', label:'Vert'}, {id:'#b0521b', label:'Terracotta'}, {id:'#ca8a04', label:'Or'},
  {id:'#db2777', label:'Rose'}, {id:'#7c3aed', label:'Violet'},
];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const themeInfo = id => THEMES.find(t=>t.id===id) || null;
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k,v) => { try { localStorage.setItem(k, v); } catch {} };

function getCurrentThemeId() {
  const t = document.documentElement.getAttribute('data-theme');
  return themeInfo(t) ? t : 'dark';
}
// Compatibilité : 'light' | 'dark' selon la famille du thème courant.
function getCurrentTheme() { return themeInfo(getCurrentThemeId()).mode; }
function getCurrentAccent() {
  const a = lsGet('accent');
  return a && HEX_COLOR.test(a) ? a.toLowerCase() : 'auto';
}

// Luminance relative (WCAG) : texte noir sur un accent clair, blanc sur un accent foncé.
function hexLuminance(hex) {
  const c = [1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(v=>v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4));
  return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2];
}
function applyAccentVars(accent) {
  const root = document.documentElement.style;
  if (!accent || accent==='auto' || !HEX_COLOR.test(accent)) {
    ['--gold','--gold2','--on-accent'].forEach(v=>root.removeProperty(v));
    return;
  }
  root.setProperty('--gold', accent);
  root.setProperty('--gold2', `color-mix(in srgb, ${accent} 80%, white)`);
  root.setProperty('--on-accent', hexLuminance(accent) > 0.45 ? '#111111' : '#ffffff');
}

// Feuille de polices du thème (<link id="themeFonts">, posée aussi par js/theme-early.js). Thèmes sans police propre : retirée.
function setStylesheet(id, href) {
  if (typeof document==='undefined' || !document.head || !document.head.appendChild) return;
  let link = document.getElementById(id);
  if (!href) { if (link && link.remove) link.remove(); return; }
  if (link && link.getAttribute && link.getAttribute('href')===href) return;
  if (!link || !link.setAttribute) { link = document.createElement('link'); link.id = id; link.rel = 'stylesheet'; document.head.appendChild(link); }
  link.setAttribute('href', href);
}
function loadThemeFonts(themeId) { setStylesheet('themeFonts', (themeInfo(themeId)||{}).fonts || null); }

// Applique thème et accent. persist=false : application d'une préférence venant du cloud (rien à réécrire).
function applyAppearance(themeId, accent, persist=true) {
  const t = themeInfo(themeId) || themeInfo('dark');
  document.documentElement.setAttribute('data-theme', t.id);
  loadThemeFonts(t.id);
  applyAccentVars(accent);
  lsSet('theme', t.id);
  lsSet(t.mode==='light' ? 'themeLight' : 'themeDark', t.id);
  lsSet('accent', accent && accent!=='auto' ? accent : 'auto');
  if (persist && typeof state!=='undefined') {
    if (!state.settings) state.settings = {};
    state.settings.theme = t.id;
    state.settings.accent = accent || 'auto';
  }
  updateThemeToggleUI();
  renderAppearanceSettings();
  // Les graphiques Chart.js lisent les couleurs du thème à leur création : on redessine.
  if (document.body.classList.contains('authed') && typeof renderAll === 'function') renderAll();
}
function setTheme(id) { applyAppearance(id, getCurrentAccent()); }
function setAccent(a) { applyAppearance(getCurrentThemeId(), a); }

// Préférence enregistrée dans le compte (autre appareil) : appliquée à la connexion si elle diffère.
function applySavedAppearance() {
  const s = (typeof state!=='undefined' && state.settings) || {};
  const theme = themeInfo(s.theme) ? s.theme : null;
  const accent = s.accent==='auto' || HEX_COLOR.test(s.accent||'') ? s.accent : null;
  if (!theme && !accent) return;
  const t = theme || getCurrentThemeId(), a = accent || getCurrentAccent();
  if (t===getCurrentThemeId() && a===getCurrentAccent()) return;
  document.documentElement.setAttribute('data-theme', t);
  loadThemeFonts(t);
  applyAccentVars(a);
  lsSet('theme', t); lsSet('accent', a);
  updateThemeToggleUI();
}

// Bouton de la barre latérale : bascule clair ↔ sombre en retrouvant le dernier thème de chaque famille.
function toggleTheme() {
  const mode = getCurrentTheme();
  const next = mode==='dark' ? (themeInfo(lsGet('themeLight'))?.id || 'light') : (themeInfo(lsGet('themeDark'))?.id || 'dark');
  setTheme(next);
}

function updateThemeToggleUI() {
  const mode = getCurrentTheme();
  const icon = document.getElementById('themeIcon');
  const label = document.getElementById('themeLabel');
  if (icon) icon.innerHTML = ic(mode === 'dark' ? 'moon' : 'sun');
  if (label) label.textContent = themeInfo(getCurrentThemeId()).label;
  const btn = document.getElementById('themeToggleBtn');
  if (btn) btn.title = mode === 'dark' ? 'Passer en thème clair' : 'Passer en thème sombre';
}

// ── Paramètres › Apparence ──
function renderAppearanceSettings() {
  const tWrap = document.getElementById('themeChoices');
  const aWrap = document.getElementById('accentChoices');
  if (!tWrap || !aWrap) return;
  const cur = getCurrentThemeId(), acc = getCurrentAccent();
  const mode = t => `<span style="color:var(--text3)">· ${t.mode==='dark'?'sombre':'clair'}</span>`;
  const opt = t => t.sig ? `
    <button type="button" class="theme-opt theme-opt-sig${t.id===cur?' sel':''}" role="radio" aria-checked="${t.id===cur}" data-theme-id="${t.id}">
      <span class="theme-swatch theme-sig theme-sig-${t.id}" aria-hidden="true"><b>Aa</b></span>
      <span>${t.label} ${mode(t)}</span><span class="theme-desc">${t.desc}</span>
    </button>` : `
    <button type="button" class="theme-opt${t.id===cur?' sel':''}" role="radio" aria-checked="${t.id===cur}" data-theme-id="${t.id}">
      <span class="theme-swatch" style="background:${t.swatch[0]}">
        <i style="flex:2;background:${t.swatch[1]}"></i><i style="flex:1;background:${t.swatch[2]}"></i>
      </span>
      ${t.label} ${mode(t)}
    </button>`;
  tWrap.innerHTML = THEMES.filter(t=>!t.sig).map(opt).join('')
    + `<div class="settings-label theme-group-title">Thèmes graphiques <span style="text-transform:none;letter-spacing:0">— typographie et décors propres</span></div>`
    + THEMES.filter(t=>t.sig).map(opt).join('');
  setStylesheet('themePreviewFonts', THEME_PREVIEW_FONTS);
  const custom = acc!=='auto' && !ACCENTS.some(a=>a.id===acc);
  aWrap.innerHTML = ACCENTS.map(a=>`
    <button type="button" class="accent-opt${a.id==='auto'?' auto':''}${a.id===acc?' sel':''}" role="radio" aria-checked="${a.id===acc}"
      data-accent="${a.id}" title="${a.label}" aria-label="${a.label}" ${a.id!=='auto'?`style="background:${a.id}"`:''}></button>`).join('')
    + `<label class="accent-custom" title="Couleur personnalisée"><input type="color" id="accentCustom" value="${acc!=='auto'?acc:'#5b8def'}" aria-label="Couleur personnalisée"> ${custom?'<strong>Personnalisée</strong>':'Personnalisée'}</label>`;
}
document.addEventListener('click', e=>{
  const t = e.target.closest('[data-theme-id]');
  if (t) return setTheme(t.dataset.themeId);
  const a = e.target.closest('[data-accent]');
  if (a) return setAccent(a.dataset.accent);
});
document.addEventListener('change', e=>{
  if (e.target.id==='accentCustom' && HEX_COLOR.test(e.target.value)) setAccent(e.target.value.toLowerCase());
});

// Lecture d'une variable CSS du thème courant (couleurs des graphiques).
const cssVar = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

document.addEventListener('DOMContentLoaded', ()=>{ updateThemeToggleUI(); renderAppearanceSettings(); });
