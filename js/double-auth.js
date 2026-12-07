// ═══════════════════════════════════════
//  Double authentification (TOTP, Supabase Auth MFA) — Paramètres › Compte
//
//  - Activation : enroll → QR code à scanner dans une application d'authentification → premier code saisi
//    (challengeAndVerify). Tant que ce code n'est pas validé, le facteur reste « non vérifié » et n'est pas exigé.
//  - Connexion : si un facteur vérifié existe, Supabase indique nextLevel = 'aal2'. Le code est alors demandé
//    AVANT tout chargement des données (apresConnexion, js/auth.js).
//  - La vraie protection est côté base : les règles RLS « restrictive » du README exigent aal = 'aal2'.
//    Sans elles, une session ouverte avec le seul mot de passe pourrait lire les données par l'API.
// ═══════════════════════════════════════
let mfaFacteurEnCours = null; // facteur créé par « Activer », en attente du premier code

async function mfaFacteurVerifie() {
  const { data, error } = await sb.auth.mfa.listFactors();
  if (error) throw error;
  return (data.totp || []).find(f => f.status === 'verified') || null;
}

// true si la session actuelle doit encore passer l'étape du code (mot de passe validé, code pas encore saisi).
async function mfaEtapeRequise() {
  const { data, error } = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw error;
  return data.nextLevel === 'aal2' && data.currentLevel !== 'aal2';
}

const mfaCodeSaisi = id => (document.getElementById(id).value || '').replace(/\s/g, '');

// ── Étape du code à la connexion ──
function afficherEtapeMfa(afficher) {
  document.getElementById('authFormWrap').style.display = afficher ? 'none' : '';
  document.getElementById('authMfaWrap').style.display = afficher ? '' : 'none';
  document.querySelector('.auth-tabs').style.display = afficher ? 'none' : '';
  document.getElementById('authMfaMsg').textContent = '';
  document.getElementById('authMfaCode').value = '';
  if (afficher) document.getElementById('authMfaCode').focus();
}

async function submitMfaCode() {
  const msg = document.getElementById('authMfaMsg');
  const code = mfaCodeSaisi('authMfaCode');
  if (!/^\d{6}$/.test(code)) { msg.textContent = 'Saisissez les 6 chiffres affichés par votre application.'; msg.className = 'auth-msg error'; return; }
  try {
    const facteur = await mfaFacteurVerifie();
    if (!facteur) throw new Error('Aucun facteur de double authentification');
    const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: facteur.id, code });
    if (error) { msg.textContent = 'Code incorrect ou expiré.'; msg.className = 'auth-msg error'; return; }
  } catch (e) {
    console.error(e); msg.textContent = 'Vérification impossible. Vérifiez votre connexion.'; msg.className = 'auth-msg error'; return;
  }
  const { data: { user } } = await sb.auth.getUser();
  afficherEtapeMfa(false);
  await onAuthReady(user);
}

// ── Paramètres › Compte ──
async function renderMfaReglage() {
  const statut = document.getElementById('mfaStatut'), btn = document.getElementById('mfaBtn');
  if (!statut || !btn || !sb || !currentUser) return;
  try {
    const actif = !!(await mfaFacteurVerifie());
    statut.textContent = actif ? 'Activée : un code est demandé à chaque connexion' : 'Désactivée : le mot de passe suffit pour se connecter';
    btn.textContent = actif ? 'Désactiver' : 'Activer';
    btn.dataset.actif = actif ? '1' : '';
  } catch (e) { console.error(e); statut.textContent = 'État indisponible (connexion ?)'; }
}

async function openMfaReglage() {
  if (document.getElementById('mfaBtn').dataset.actif) return desactiverMfa();
  try {
    // Un essai d'activation abandonné laisse un facteur « non vérifié » : on le retire avant d'en créer un autre.
    const { data: liste, error: errListe } = await sb.auth.mfa.listFactors();
    if (errListe) throw errListe;
    for (const f of (liste.all || []).filter(f => f.factor_type === 'totp' && f.status !== 'verified')) {
      await sb.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Budget ' + today() });
    if (error) throw error;
    mfaFacteurEnCours = data.id;
    document.getElementById('mfaQr').src = data.totp.qr_code; // image data:image/svg+xml produite par Supabase
    document.getElementById('mfaSecret').textContent = data.totp.secret;
    document.getElementById('mfaCodeActivation').value = '';
    document.getElementById('mfaActivationMsg').textContent = '';
    openModal('modalMfa');
  } catch (e) {
    console.error(e); notify('Activation impossible : ' + (e.message || 'erreur Supabase'), true);
  }
}

async function confirmerActivationMfa() {
  const msg = document.getElementById('mfaActivationMsg');
  const code = mfaCodeSaisi('mfaCodeActivation');
  if (!/^\d{6}$/.test(code)) { msg.textContent = 'Saisissez les 6 chiffres affichés par votre application.'; return; }
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: mfaFacteurEnCours, code });
  if (error) { msg.textContent = 'Code incorrect ou expiré : réessayez avec le code suivant.'; return; }
  mfaFacteurEnCours = null;
  closeModal('modalMfa');
  notify('Double authentification activée');
  renderMfaReglage();
}

async function annulerActivationMfa() {
  closeModal('modalMfa');
  if (!mfaFacteurEnCours) return;
  const id = mfaFacteurEnCours; mfaFacteurEnCours = null;
  try { await sb.auth.mfa.unenroll({ factorId: id }); } catch (e) { console.error(e); }
}

async function desactiverMfa() {
  if (!confirm('Désactiver la double authentification ?\n\n'
    + 'Si la base exige la double authentification (règles du README), vos données ne seront plus lisibles '
    + 'après la prochaine connexion, tant que vous ne l\'aurez pas réactivée.')) return;
  try {
    const facteur = await mfaFacteurVerifie();
    if (facteur) { const { error } = await sb.auth.mfa.unenroll({ factorId: facteur.id }); if (error) throw error; }
    notify('Double authentification désactivée');
  } catch (e) { console.error(e); notify('Désactivation impossible : ' + (e.message || 'erreur Supabase'), true); }
  renderMfaReglage();
}
