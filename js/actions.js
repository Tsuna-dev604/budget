// ═══════════════════════════════════════
//  Actions déclarées dans le HTML : data-onclick, data-onchange, data-oninput, data-onkeydown
//
//  Remplace les gestionnaires en ligne (onclick="…") pour que la CSP puisse interdire tout script en ligne
//  (script-src 'self', sans 'unsafe-inline') : une injection HTML ne peut alors plus exécuter de JavaScript.
//
//  La syntaxe reste celle des anciens attributs, mais elle est lue par un petit interpréteur, jamais
//  évaluée (ni eval, ni new Function). Seules ces formes sont acceptées :
//    fonction(arg, …)                     fonction globale déclarée par l'application (jamais une fonction native)
//    a(); b()                             plusieurs appels
//    event.stopPropagation()  event.preventDefault()
//    if(event.key==='Enter')fonction()
//    document.getElementById('id').click()
//  Arguments : 'texte', nombre, null, true, false, this, this.value, this.checked, this.dataset.nom,
//    event, document.getElementById('id').value, objet littéral {cle:'texte', …}
//  Une forme non reconnue est refusée et signalée dans la console (rien n'est exécuté).
//
//  Couche de compatibilité : elle a permis de retirer 'unsafe-inline' sans réécrire les ~340 gestionnaires
//  existants. Pour un nouvel élément, préférer data-action="nom" + data-id (js/utils.js, enregistrerActions) :
//  aucun identifiant n'y est remis dans une expression, et seules les actions enregistrées sont appelables.
//
//  Propagation : comme avec les attributs en ligne, les actions de l'élément visé puis de ses parents
//  s'exécutent, sauf si l'une appelle event.stopPropagation(). Ce fichier est chargé AVANT les autres
//  scripts : ses écouteurs passent donc avant ceux que l'application pose sur document, et un arrêt de la
//  propagation les court-circuite comme avant (stopImmediatePropagation).
// ═══════════════════════════════════════
const ACTION_EVENTS = ['click', 'change', 'input', 'keydown'];
const ACTION_PROPS_THIS = new Set(['value', 'checked', 'dataset']);
const actionCache = new Map();

function actionTokens(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) { if (src[j] === '\\' && j + 1 < src.length) j++; s += src[j++]; }
      if (j >= src.length) throw new Error('chaîne non fermée');
      out.push({t: 'str', v: s}); i = j + 1; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      const m = /^[0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?/i.exec(src.slice(i));
      out.push({t: 'num', v: Number(m[0])}); i += m[0].length; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(src.slice(i));
      out.push({t: 'id', v: m[0]}); i += m[0].length; continue;
    }
    if (src.startsWith('===', i)) { out.push({t: 'p', v: '==='}); i += 3; continue; }
    if ('();,.{}:-'.includes(c)) { out.push({t: 'p', v: c}); i++; continue; }
    throw new Error(`caractère inattendu « ${c} »`);
  }
  return out;
}

// Analyse une fois le texte d'un attribut et le transforme en liste d'instructions (mise en cache).
function actionParse(src) {
  if (actionCache.has(src)) return actionCache.get(src);
  const tk = actionTokens(src); let k = 0;
  const peek = (v) => tk[k] && tk[k].v === v;
  const next = () => { if (k >= tk.length) throw new Error('fin inattendue'); return tk[k++]; };
  const expect = (v) => { const x = next(); if (x.v !== v) throw new Error(`« ${v} » attendu`); return x; };
  const ident = () => { const x = next(); if (x.t !== 'id') throw new Error('nom attendu'); return x.v; };
  const str = () => { const x = next(); if (x.t !== 'str') throw new Error('texte attendu'); return x.v; };

  function getById() { expect('.'); if (ident() !== 'getElementById') throw new Error('document.getElementById attendu'); expect('('); const id = str(); expect(')'); return id; }

  function arg() {
    const x = next();
    if (x.t === 'str' || x.t === 'num') return {k: 'lit', v: x.v};
    if (x.v === '-') { const n = next(); if (n.t !== 'num') throw new Error('nombre attendu'); return {k: 'lit', v: -n.v}; }
    if (x.v === '{') {
      const obj = [];
      while (!peek('}')) { const cle = ident(); expect(':'); obj.push([cle, arg()]); if (!peek('}')) expect(','); }
      expect('}'); return {k: 'obj', v: obj};
    }
    if (x.t !== 'id') throw new Error('argument invalide');
    if (x.v === 'null') return {k: 'lit', v: null};
    if (x.v === 'true' || x.v === 'false') return {k: 'lit', v: x.v === 'true'};
    if (x.v === 'event') return {k: 'event'};
    if (x.v === 'this') {
      const chemin = [];
      while (peek('.')) { next(); chemin.push(ident()); }
      if (chemin.length && !ACTION_PROPS_THIS.has(chemin[0])) throw new Error(`this.${chemin[0]} non autorisé`);
      if (chemin.length > (chemin[0] === 'dataset' ? 2 : 1)) throw new Error('chemin trop long');
      return {k: 'this', v: chemin};
    }
    if (x.v === 'document') { const id = getById(); expect('.'); if (ident() !== 'value') throw new Error('.value attendu'); return {k: 'valeur', v: id}; }
    throw new Error(`argument « ${x.v} » non autorisé`);
  }

  function instr() {
    const x = next();
    if (x.v === 'if') {
      expect('('); if (ident() !== 'event') throw new Error('event attendu'); expect('.');
      if (ident() !== 'key') throw new Error('event.key attendu'); expect('==='); const touche = str(); expect(')');
      return {k: 'si', touche, alors: instr()};
    }
    if (x.v === 'event') {
      expect('.'); const m = ident(); expect('('); expect(')');
      if (m !== 'stopPropagation' && m !== 'preventDefault') throw new Error(`event.${m} non autorisé`);
      return {k: 'evt', m};
    }
    if (x.v === 'document') { const id = getById(); expect('.'); if (ident() !== 'click') throw new Error('.click() attendu'); expect('('); expect(')'); return {k: 'clic', id}; }
    if (x.t !== 'id') throw new Error('instruction invalide');
    expect('(');
    const args = [];
    while (!peek(')')) { args.push(arg()); if (!peek(')')) expect(','); }
    expect(')');
    return {k: 'appel', fn: x.v, args};
  }

  const prog = [];
  while (k < tk.length) { prog.push(instr()); while (peek(';')) next(); }
  actionCache.set(src, prog);
  return prog;
}

// Fonction globale de l'application : les fonctions natives (open, fetch, alert…) sont refusées.
function actionFonction(nom) {
  const f = Object.prototype.hasOwnProperty.call(globalThis, nom) ? globalThis[nom] : undefined;
  if (typeof f !== 'function' || /\[native code\]/.test(Function.prototype.toString.call(f))) throw new Error(`fonction « ${nom} » inconnue`);
  return f;
}

function actionValeur(a, el, ev) {
  switch (a.k) {
    case 'lit': return a.v;
    case 'event': return ev;
    case 'obj': return Object.fromEntries(a.v.map(([c, v]) => [c, actionValeur(v, el, ev)]));
    case 'valeur': { const cible = document.getElementById(a.v); return cible ? cible.value : undefined; }
    case 'this': {
      if (!a.v.length) return el;
      if (a.v[0] === 'dataset') return a.v.length === 2 ? el.dataset[a.v[1]] : el.dataset;
      return el[a.v[0]];
    }
  }
}

function actionExecuter(prog, el, ev) {
  for (const i of prog) {
    if (i.k === 'si') { if (ev.key === i.touche) actionExecuter([i.alors], el, ev); }
    else if (i.k === 'evt') ev[i.m]();
    else if (i.k === 'clic') { const cible = document.getElementById(i.id); if (cible) cible.click(); }
    else actionFonction(i.fn).apply(null, i.args.map(a => actionValeur(a, el, ev)));
  }
}

ACTION_EVENTS.forEach(type => {
  const attr = 'data-on' + type;
  document.addEventListener(type, ev => {
    let el = ev.target && ev.target.nodeType === 1 ? ev.target : ev.target && ev.target.parentElement;
    for (; el && el !== document; el = el.parentElement) {
      const src = el.getAttribute && el.getAttribute(attr);
      if (src == null) continue;
      try { actionExecuter(actionParse(src), el, ev); }
      catch (e) { console.error(`Action refusée ou en erreur (${attr}="${src}") :`, e); }
      if (ev.cancelBubble) { ev.stopImmediatePropagation(); break; } // event.stopPropagation() appelé
    }
  });
});
