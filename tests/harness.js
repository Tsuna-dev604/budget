// Charge les scripts de l'application (dans l'ordre de index.html) dans un contexte Node isolé,
// avec un DOM factice minimal : les fonctions de calcul deviennent testables sans navigateur ni build.
// Usage : const app = chargerApp(); app.run('getSoldeCompte("c1")'); app.setState({...});
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RACINE = path.join(__dirname, '..');

function elementFactice() {
  const el = {
    value: '', textContent: '', innerHTML: '', checked: false, disabled: false, dataset: {}, style: {}, options: [],
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => null,
    appendChild() {}, append() {}, prepend() {}, insertBefore() {}, remove() {}, closest: () => null,
    querySelector: () => null, querySelectorAll: () => [], getContext: () => ({}), focus() {}, click() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }),
  };
  return el;
}

function chargerApp(dateDuJour) {
  const document = {
    getElementById: () => elementFactice(), querySelector: () => null, querySelectorAll: () => [],
    createElement: () => elementFactice(), addEventListener() {}, body: elementFactice(), documentElement: elementFactice(),
    visibilityState: 'visible',
  };
  const stockage = new Map();
  const ctx = {
    console, document, Intl, Math, Date, JSON, Number, String, Object, Array, Set, Map, Promise, RegExp, isNaN, isFinite, parseFloat, parseInt,
    localStorage: { getItem: k => stockage.has(k) ? stockage.get(k) : null, setItem: (k, v) => stockage.set(k, String(v)), removeItem: k => stockage.delete(k) },
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => '' }),
    fetch: () => Promise.reject(new Error('réseau désactivé dans les tests')),
    confirm: () => true, alert() {}, prompt: () => null, location: { reload() {} },
    navigator: { userAgent: 'node' }, performance: { now: () => 0 },
    TextEncoder, crypto: globalThis.crypto, structuredClone, addEventListener() {}, removeEventListener() {},
  };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);

  // Date du jour figée (les calculs « à ce jour » doivent être reproductibles).
  if (dateDuJour) {
    vm.runInContext(`(() => { const Vraie = Date; const fixe = new Vraie(${JSON.stringify(dateDuJour + 'T12:00:00')});
      class DateFixe extends Vraie { constructor(...a) { if (a.length) super(...a); else super(fixe.getTime()); } static now() { return fixe.getTime(); } }
      Date = DateFixe; })()`, ctx);
  }

  const html = fs.readFileSync(path.join(RACINE, 'index.html'), 'utf8');
  const scripts = [...html.matchAll(/<script src="(js\/[^"?]+)/g)].map(m => m[1]);
  for (const s of scripts) {
    vm.runInContext(fs.readFileSync(path.join(RACINE, s), 'utf8'), ctx, { filename: s });
  }
  return {
    ctx,
    run: code => vm.runInContext(code, ctx),
    setState: partiel => { ctx.__partiel = partiel; vm.runInContext('state = {...getDefaultState(), ...structuredClone(__partiel)}; viderCaissePea();', ctx); },
  };
}

module.exports = { chargerApp };
