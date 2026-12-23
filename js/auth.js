// ═══════════════════════════════════════
//  Authentification et synchronisation cloud Supabase
//  (identifiants du projet : voir js/config.js)
// ═══════════════════════════════════════
let currentUser = null;
let authMode = 'signin';
const MOT_DE_PASSE_MIN = 12; // à régler aussi dans Supabase (Authentication › mot de passe), seule règle qui fait foi
let saveTimer = null;
let isLoadingCloud = false;
let cloudReady = false; // true seulement si le chargement cloud a réussi : évite d'écraser le cloud par un état vide
// Verrou optimiste : updated_at de la ligne telle que chargée ou dernièrement écrite par CET onglet
// (null = aucune ligne en base). Une sauvegarde n'est acceptée que si la ligne n'a pas changé entre-temps :
// un onglet resté ouvert avec des données anciennes ne peut plus écraser ce qu'un autre appareil a saisi.
let cloudUpdatedAt = null;
let saveInFlight = null, saveAgain = false;
// Écriture en échec (réseau coupé, base indisponible) : nouvel essai automatique, de plus en plus espacé, et bandeau
// permanent tant que les modifications ne sont pas en ligne. saveTimer porte l'essai suivant : cloudSavePending()
// reste donc vrai, et une version plus récente d'un autre appareil ne remplace jamais une saisie non enregistrée.
let saveEchecs = 0;
const SAVE_DELAI_MIN = 5000, SAVE_DELAI_MAX = 5*60*1000;
// Horodatages des écritures sans réponse claire : l'une d'elles a pu aboutir côté serveur (réponse perdue en route).
let ecrituresIncertaines = [];
// JSON de l'état tel qu'il est en ligne (chargé ou dernièrement écrit). renderAll() programme une sauvegarde
// à chaque rendu, y compris un simple changement de page : sans cette comparaison, chaque clic dans le menu
// réécrivait toutes les données dans Supabase (trafic inutile et conflits entre onglets plus fréquents).
let lastCloudJson = null;
// true quand les données en ligne ont été refusées par le contrôle d'intégrité (voir signalerDonneesRejetees).
let cloudDonneesRejetees = false;

function switchAuthTab(mode) {
  authMode = mode;
  document.getElementById('tabSignIn').classList.toggle('active', mode==='signin');
  document.getElementById('tabSignUp').classList.toggle('active', mode==='signup');
  document.getElementById('authSubmitBtn').textContent = mode==='signin' ? 'Se connecter' : 'Créer mon compte';
  document.getElementById('authMsg').textContent = '';
}

function setAuthMsg(msg, kind) {
  const el = document.getElementById('authMsg');
  el.textContent = msg;
  el.className = 'auth-msg' + (kind ? ' '+kind : '');
}

async function submitAuth() {
  if (!sb) { setAuthMsg('Configuration Supabase manquante : renseignez SUPABASE_URL et SUPABASE_ANON_KEY dans le code.', 'error'); return; }
  const email = document.getElementById('authEmail').value.trim();
  const password = document.getElementById('authPassword').value;
  if (!email || !password) { setAuthMsg('Email et mot de passe requis.', 'error'); return; }
  if (authMode === 'signup' && password.length < MOT_DE_PASSE_MIN) { setAuthMsg(`Mot de passe trop court : ${MOT_DE_PASSE_MIN} caractères minimum.`, 'error'); return; }
  setAuthMsg('', '');
  if (authMode === 'signin') {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) { setAuthMsg(error.message, 'error'); return; }
    await apresConnexion(data.user);
  } else {
    const { data, error } = await sb.auth.signUp({ email, password });
    if (error) { setAuthMsg(error.message, 'error'); return; }
    if (data.session) { await apresConnexion(data.user); }
    else setAuthMsg('Compte créé. Vérifiez votre email pour confirmer, puis connectez-vous.', 'ok');
  }
}

// Mot de passe validé (ou session reprise) : si la double authentification est active, le code est demandé
// AVANT de charger quoi que ce soit (js/double-auth.js). En cas d'erreur, on ne charge rien (échec fermé).
async function apresConnexion(user) {
  let codeRequis;
  try { codeRequis = await mfaEtapeRequise(); }
  catch (e) { console.error(e); setAuthMsg('Vérification de la double authentification impossible. Vérifiez votre connexion.', 'error'); return; }
  if (codeRequis) { afficherEtapeMfa(true); return; }
  await onAuthReady(user);
}

// Données locales retirées de la mémoire (déconnexion, y compris depuis un autre onglet).
function clearLocalSession() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  currentUser = null;
  cloudReady = false;
  cloudUpdatedAt = null;
  lastCloudJson = null;
  cloudDonneesRejetees = false;
  saveEchecs = 0; ecrituresIncertaines = [];
  majEtatSauvegarde();
  state = getDefaultState(); // ne jamais garder les données d'un utilisateur déconnecté en mémoire
  if (typeof undoReset==='function') undoReset(); // pas d'annulation vers les données d'un autre compte
}

async function doSignOut() {
  if (modeDemo) { quitterDemo(); return; } // démonstration : aucune session à fermer (js/demo-data.js)
  await flushCloudSave(); // une modification faite dans la seconde précédente ne doit pas être perdue
  if (saveEchecs && !confirm('Vos dernières modifications ne sont pas enregistrées en ligne.\n\n'
    + 'OK = se déconnecter quand même (elles seront perdues) · Annuler = rester connecté')) return;
  if (sb) await sb.auth.signOut();
  clearLocalSession();
  document.body.classList.remove('authed');
  document.getElementById('authOverlay').classList.remove('hidden');
  afficherEtapeMfa(false);
  document.getElementById('authLoading').style.display = 'none';
  document.getElementById('authEmail').value = '';
  document.getElementById('authPassword').value = '';
}

async function onAuthReady(user) {
  if (modeDemo) return; // démo ouverte pendant la reprise d'une session : on ne mélange jamais les deux
  currentUser = user;
  document.getElementById('authFormWrap').style.display = 'none';
  document.getElementById('authLoading').style.display = '';
  await loadCloudState();
  applySavedAppearance(); // thème et accent choisis sur un autre appareil
  if (cloudReady) {
    const echeances = runAutoSync(); // salaires / versements échus depuis la dernière visite
    // Réglages du bandeau latéral après une fusion de pages (js/nav.js). Jamais sur un compte vide :
    // si la base exige la double authentification, la ligne existe mais n'est pas lisible.
    const vide = !state.budget.length && !state.actifs.length && !(state.comptes||[]).length;
    const reglages = !vide && migrerReglagesPages();
    if (echeances || reglages) scheduleCloudSave();
  }
  document.getElementById('userBadge').textContent = currentUser.email;
  const sideEmail = document.getElementById('sidebarUserEmail');
  if (sideEmail) { sideEmail.textContent = currentUser.email; sideEmail.title = currentUser.email; }
  const userBadgeSettings = document.getElementById('userBadgeSettings');
  if (userBadgeSettings) userBadgeSettings.textContent = currentUser.email;
  document.getElementById('authOverlay').classList.add('hidden');
  document.body.classList.add('authed');
  updateCategChips();
  buildYearSelect();
  renderAllInner();
  verifierNouveautes(); // notes de mise à jour non lues (js/nouveautes.js), avant le point de départ de Ctrl+Z
  undoReset(); // point de départ de Ctrl+Z (js/historique.js)
  majEtatSauvegarde(); // chargement impossible : bandeau « synchronisation suspendue »
  renderMfaReglage(); // Paramètres › Compte (js/double-auth.js)
  if (!cloudDonneesRejetees && state.budget.length===0 && state.actifs.length===0) {
    // Avec les règles RLS du README, une session sans double authentification ne voit aucune ligne.
    const avecMfa = await mfaFacteurVerifie().catch(()=>null);
    notify(avecMfa ? 'Compte vierge — importez votre fichier JSON de sauvegarde pour récupérer vos données'
      : 'Aucune donnée — si la base exige la double authentification, activez-la (Paramètres › Compte) ; sinon importez votre sauvegarde JSON');
  }
}

async function loadCloudState() {
  isLoadingCloud = true;
  cloudReady = false;
  cloudDonneesRejetees = false;
  state = getDefaultState();
  cloudUpdatedAt = null;
  saveEchecs = 0; ecrituresIncertaines = [];
  try {
    const { data, error } = await sb.from('budget_data').select('data, updated_at').eq('user_id', currentUser.id).maybeSingle();
    if (error) { console.error(error); notify('Erreur de chargement cloud — synchronisation suspendue pour protéger vos données', true); return; }
    if (data) {
      cloudUpdatedAt = data.updated_at || null;
      // Même contrôle qu'à l'import d'un fichier : un identifiant piégé (ex. « x');… ») ne doit jamais
      // atteindre un attribut data-onclick. Données refusées = rien n'est affiché ni réécrit (cloudReady reste
      // false) ; une restauration de version ou un import les remplacera (voir cloudDonneesRejetees).
      const erreurs = data.data ? validateStateShape(data.data) : [];
      if (erreurs.length) { signalerDonneesRejetees(data.data, erreurs); return; }
      if (data.data) state = { ...getDefaultState(), ...data.data };
      lastCloudJson = JSON.stringify(state);
    }
    cloudReady = true; // (aucune donnée en base = compte vierge : on part de l'état initial)
  } finally {
    isLoadingCloud = false;
  }
}

// Données en ligne refusées par validateStateShape (js/import-export.js). Elles restent en base, intactes :
// on propose de les télécharger pour examen, puis de restaurer une version ou d'importer une sauvegarde.
function signalerDonneesRejetees(donnees, erreurs) {
  cloudDonneesRejetees = true;
  console.error('Données en ligne refusées :', erreurs);
  const voir = confirm('Les données en ligne ne passent pas le contrôle d\'intégrité :\n' + erreurs[0]
    + '\n\nPar sécurité, elles ne sont ni affichées ni modifiées.\n\n'
    + 'OK = télécharger ces données brutes pour les examiner.\n'
    + 'Ensuite : Paramètres › Import / Export › Versions en ligne pour restaurer une version saine, ou importez une sauvegarde.');
  if (voir) downloadJson(donnees, `budget-patrimoine-DONNEES-REFUSEES-${today()}.json`);
}
// Une restauration ou un import validés remplacent les données refusées : la synchronisation peut reprendre.
function reprendreApresRejet() {
  if (!cloudDonneesRejetees) return;
  cloudDonneesRejetees = false;
  cloudReady = true;
  lastCloudJson = null;
  majEtatSauvegarde();
}

function scheduleCloudSave() {
  if (!sb || !currentUser || isLoadingCloud || !cloudReady) return;
  if (typeof planifierSecoursLocal==='function') planifierSecoursLocal(); // copie de secours sur cet appareil
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCloudState, 1200);
}
const cloudSavePending = () => !!saveTimer || !!saveInFlight;

// Envoie tout de suite une sauvegarde programmée (onglet masqué, déconnexion).
async function flushCloudSave() {
  if (saveTimer) await saveCloudState();
  else if (saveInFlight) await saveInFlight;
}

async function saveCloudState() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  if (!sb || !currentUser || !cloudReady) return;
  if (saveInFlight) { saveAgain = true; return saveInFlight; } // une écriture à la fois
  saveInFlight = writeCloudState();
  try { await saveInFlight; }
  finally {
    saveInFlight = null;
    if (saveAgain) { saveAgain = false; scheduleCloudSave(); }
  }
}

async function writeCloudState() {
  const userId = currentUser.id;
  const json = JSON.stringify(state);
  if (cloudUpdatedAt && json === lastCloudJson) { sauvegardeReussie(); return; } // rien n'a changé depuis la version en ligne
  const ts = new Date().toISOString();
  let data = null, error = null;
  try {
    ({ data, error } = cloudUpdatedAt
      ? await sb.from('budget_data').update({ data: state, updated_at: ts })
          .eq('user_id', userId).eq('updated_at', cloudUpdatedAt).select('updated_at')
      : await sb.from('budget_data').insert({ user_id: userId, data: state, updated_at: ts }).select('updated_at'));
  } catch (e) { error = e; }
  if (!currentUser || currentUser.id !== userId) return; // déconnecté pendant l'écriture
  const ligneChangee = error ? error.code === '23505' : !data || !data.length; // créée ou modifiée depuis notre lecture
  if (ligneChangee) {
    if (!ecrituresIncertaines.length) { onCloudConflict(); return; } // autre onglet ou appareil : rien n'a été écrasé
    await verifierEcritureIncertaine(userId);
    return;
  }
  if (error) { ecrituresIncertaines.push(Date.parse(ts)); sauvegardeEnEchec(error); return; }
  cloudUpdatedAt = data[0].updated_at;
  lastCloudJson = json; // l'état a pu changer pendant l'écriture : la prochaine sauvegarde le verra
  sauvegardeReussie();
}

// La ligne a changé, mais une de nos écritures était restée sans réponse : si la version en ligne porte son
// horodatage, c'est la nôtre (aucun conflit), et on réécrit par-dessus l'état actuel.
async function verifierEcritureIncertaine(userId) {
  let data = null, error = null;
  try { ({ data, error } = await sb.from('budget_data').select('updated_at').eq('user_id', userId).maybeSingle()); }
  catch (e) { error = e; }
  if (!currentUser || currentUser.id !== userId) return;
  if (error) { sauvegardeEnEchec(error); return; }
  if (!data || !ecrituresIncertaines.includes(Date.parse(data.updated_at))) { onCloudConflict(); return; }
  cloudUpdatedAt = data.updated_at;
  lastCloudJson = null;
  ecrituresIncertaines = [];
  saveAgain = true; // relancée par saveCloudState dès la fin de cette écriture
}

function sauvegardeReussie() {
  const retablie = saveEchecs > 0;
  saveEchecs = 0; ecrituresIncertaines = [];
  majEtatSauvegarde();
  if (retablie) notify('Modifications enregistrées en ligne');
}
function sauvegardeEnEchec(error) {
  console.error(error);
  saveEchecs++;
  if (saveEchecs === 1) notify(error.code === '42501' // refus RLS : la base exige la double authentification (README)
    ? 'Enregistrement refusé par la base : activez la double authentification (Paramètres › Compte), puis reconnectez-vous'
    : 'Échec de la synchronisation cloud', true);
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(saveCloudState, Math.min(SAVE_DELAI_MAX, SAVE_DELAI_MIN * 2 ** (saveEchecs - 1)));
  majEtatSauvegarde();
  ecrireSecours(); // copie sur cet appareil tout de suite, sans attendre (js/sauvegarde-locale.js)
}

// Bandeau permanent en haut de page : modifications pas encore en ligne, ou synchronisation suspendue.
function majEtatSauvegarde() {
  const el = document.getElementById('etatSauvegarde');
  if (!el) return;
  const suspendue = !!currentUser && !cloudReady && !isLoadingCloud;
  el.classList.toggle('show', suspendue || saveEchecs > 0);
  document.getElementById('etatSauvegardeTexte').textContent = suspendue
    ? 'Synchronisation suspendue : ce que vous saisissez maintenant ne sera pas enregistré. Rechargez la page pour reprendre.'
    : 'Vos dernières modifications ne sont pas encore enregistrées en ligne. Nouvel essai automatique : gardez cette page ouverte.';
  document.getElementById('etatSauvegardeBtn').textContent = suspendue ? 'Recharger' : 'Réessayer maintenant';
}
function reprendreSauvegarde() {
  if (!cloudReady) { location.reload(); return; }
  return saveCloudState();
}
// Modifications en attente d'écriture : sert à avertir avant la fermeture de l'onglet (js/main.js).
const modificationsNonEnregistrees = () => !!currentUser && cloudReady && cloudSavePending() && JSON.stringify(state) !== lastCloudJson;

// Les données en ligne ont changé depuis le chargement de cet onglet : on suspend la synchronisation
// (rien n'est écrasé) et on laisse choisir entre recharger la dernière version et garder une copie locale.
function onCloudConflict() {
  cloudReady = false;
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
  saveEchecs = 0; ecrituresIncertaines = [];
  majEtatSauvegarde();
  const recharger = confirm('Vos données ont été modifiées depuis un autre onglet ou appareil.\n\n'
    + 'OK = recharger la dernière version (les modifications faites ici depuis le dernier enregistrement seront perdues)\n'
    + 'Annuler = télécharger une sauvegarde de cette version ; la synchronisation reste suspendue jusqu\'au rechargement de la page.');
  if (recharger) { location.reload(); return; }
  exportData();
  notify('Synchronisation suspendue : rechargez la page pour reprendre', true);
}

// Au retour sur l'onglet : si la ligne a changé ailleurs et qu'aucune modification locale n'est en attente,
// on recharge simplement la dernière version (évite le conflit dans le cas courant). Retourne true si l'état a changé.
async function refreshFromCloudIfChanged() {
  if (!sb || !currentUser || !cloudReady || cloudSavePending()) return false;
  const userId = currentUser.id;
  const { data, error } = await sb.from('budget_data').select('updated_at').eq('user_id', userId).maybeSingle();
  if (error || !data || data.updated_at === cloudUpdatedAt) return false;
  const full = await sb.from('budget_data').select('data, updated_at').eq('user_id', userId).maybeSingle();
  // Modification locale survenue pendant la requête, ou déconnexion : on ne remplace rien.
  if (full.error || !full.data || cloudSavePending() || !currentUser || currentUser.id !== userId) return false;
  const erreurs = full.data.data ? validateStateShape(full.data.data) : [];
  if (erreurs.length) { // version d'un autre appareil refusée : on garde l'état affiché et on suspend la synchro
    cloudReady = false;
    cloudUpdatedAt = full.data.updated_at; // la prochaine écriture validée (restauration, import) remplacera cette ligne
    majEtatSauvegarde();
    signalerDonneesRejetees(full.data.data, erreurs);
    return false;
  }
  state = { ...getDefaultState(), ...(full.data.data || {}) };
  cloudUpdatedAt = full.data.updated_at;
  lastCloudJson = JSON.stringify(state);
  return true;
}

enregistrerActions({ reprendreSauvegarde });

async function initAuth() {
  if (!sb) {
    // Pas de config Supabase : on affiche quand même le formulaire avec un message d'erreur explicite,
    // pour ne jamais faire tourner l'app sans protection par login.
    setAuthMsg('Configuration Supabase manquante : renseignez SUPABASE_URL et SUPABASE_ANON_KEY dans le code.', 'error');
    return;
  }
  const { data: { session } } = await sb.auth.getSession();
  if (session && session.user) {
    await apresConnexion(session.user);
  }
  sb.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT' && !modeDemo) {
      clearLocalSession(); // déconnexion depuis un autre onglet / session expirée : plus de données en mémoire
      document.body.classList.remove('authed');
      document.getElementById('authOverlay').classList.remove('hidden');
    }
  });
}
