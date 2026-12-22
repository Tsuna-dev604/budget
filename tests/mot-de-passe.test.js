// Changement de mot de passe (js/mot-de-passe.js) : contrôles de saisie, vérification de l'actuel, session préservée.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { chargerApp } = require('./harness.js');

function preparer({ actuelOk = true, erreurMaj = null } = {}) {
  const app = chargerApp('2026-12-22');
  app.ctx.console = { ...console, error() {} };
  app.ctx.__journal = []; app.ctx.__ok = actuelOk; app.ctx.__err = erreurMaj;
  app.run(`globalThis.__el = {}; document.getElementById = id => __el[id] || (__el[id] = {value:'', textContent:'', focus(){}, classList:{add(){}, remove(){}}});
    globalThis.__notes = []; notify = m => __notes.push(m); currentUser = {id:'u1', email:'a@b.fr'};
    supabase = {createClient:(u, k, o) => ({auth:{
      signInWithPassword: async () => { __journal.push('verif:' + o.auth.persistSession); return {error: __ok ? null : {code:'invalid_credentials'}}; },
      signOut: async a => { __journal.push('verif-fin:' + a.scope); return {error:null}; }}})};
    sb = {auth:{signInWithPassword: async () => { __journal.push('SESSION PRINCIPALE REMPLACÉE'); return {}; },
      updateUser: async a => { __journal.push('maj:' + a.password); return {error: __err}; },
      signOut: async a => { __journal.push('deconnexion:' + a.scope); return {error:null}; }}};`);
  const saisir = (a, n, c) => { app.ctx.__s = [a, n, c]; app.run('MDP_CHAMPS.forEach((id, i)=>{ document.getElementById(id).value = __s[i]; })'); };
  return { app, saisir, journal: () => [...app.ctx.__journal], msg: () => app.run('document.getElementById("mdpMsg").textContent') };
}

test('saisie refusée avant tout appel : vide, trop court, différente, identique', async () => {
  const { app, saisir, journal, msg } = preparer();
  for (const s of [['', 'x'.repeat(12), 'x'.repeat(12)], ['ancien', 'court', 'court'], ['ancien', 'x'.repeat(12), 'y'.repeat(12)], ['x'.repeat(12), 'x'.repeat(12), 'x'.repeat(12)]]) {
    saisir(...s); await app.run('changerMotDePasse()'); assert.ok(msg());
  }
  assert.deepEqual(journal(), []);
});

test('mot de passe actuel incorrect : rien n\'est changé', async () => {
  const { app, saisir, journal, msg } = preparer({ actuelOk: false });
  saisir('faux', 'nouveau-mdp-long', 'nouveau-mdp-long'); await app.run('changerMotDePasse()');
  assert.equal(msg(), 'Mot de passe actuel incorrect.');
  assert.deepEqual(journal(), ['verif:false']);
});

test('changement : client séparé sans stockage, autres appareils déconnectés, champs vidés', async () => {
  const { app, saisir, journal } = preparer();
  saisir('ancien', 'nouveau-mdp-long', 'nouveau-mdp-long'); await app.run('changerMotDePasse()');
  assert.deepEqual(journal(), ['verif:false', 'verif-fin:local', 'maj:nouveau-mdp-long', 'deconnexion:others']);
  assert.equal(app.run('MDP_CHAMPS.map(id=>document.getElementById(id).value).join("")'), '');
  assert.equal(app.run('__notes.length'), 1);
  assert.equal(app.run('JSON.stringify(state).includes("nouveau-mdp-long")'), false);
});

test('refus de Supabase : message clair, autres appareils conservés, nouvel essai possible', async () => {
  const { app, saisir, journal, msg } = preparer({ erreurMaj: { code: 'weak_password' } });
  saisir('ancien', 'nouveau-mdp-long', 'nouveau-mdp-long'); await app.run('changerMotDePasse()');
  assert.match(msg(), /trop simple/);
  assert.equal(journal().includes('deconnexion:others'), false);
  assert.equal(app.run('mdpEnCours'), false);
});
