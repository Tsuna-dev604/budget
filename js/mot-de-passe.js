// ═══════════════════════════════════════
//  Changer son mot de passe — Paramètres › Compte
//
//  Le mot de passe actuel est toujours vérifié : une session laissée ouverte ne suffit pas à prendre le compte.
//  Cette vérification passe par un client Supabase À PART, sans stockage : se reconnecter avec le client
//  principal remplacerait la session en cours et lui ferait perdre la double authentification (aal2 → aal1),
//  donc l'accès aux données quand la base l'exige. Après le changement, les autres appareils sont déconnectés.
//  Aucun mot de passe n'est mis dans `state`, enregistré ni journalisé.
// ═══════════════════════════════════════
const MDP_CHAMPS = ['mdpActuel', 'mdpNouveau', 'mdpConfirme'];
const viderChampsMdp = () => MDP_CHAMPS.forEach(id=>{ document.getElementById(id).value = ''; });

function openMotDePasse() {
  if (!sb || !currentUser) return; // démonstration : pas de compte
  viderChampsMdp();
  document.getElementById('mdpEmail').value = currentUser.email || ''; // pour le gestionnaire de mots de passe
  document.getElementById('mdpMsg').textContent = '';
  openModal('modalMotDePasse');
  document.getElementById('mdpActuel').focus();
}
function fermerMotDePasse() { viderChampsMdp(); closeModal('modalMotDePasse'); }

// Contrôle de la saisie : message d'erreur, ou null si tout va bien.
function erreurNouveauMdp(actuel, nouveau, confirme) {
  if (!actuel || !nouveau || !confirme) return 'Remplissez les trois champs.';
  if (nouveau.length < MOT_DE_PASSE_MIN) return `Nouveau mot de passe trop court : ${MOT_DE_PASSE_MIN} caractères minimum.`;
  if (nouveau !== confirme) return 'Les deux saisies du nouveau mot de passe sont différentes.';
  if (nouveau === actuel) return 'Le nouveau mot de passe doit être différent de l\'actuel.';
  return null;
}
// Erreurs Supabase, par code, en clair.
function messageErreurMdp(error) {
  if (/invalid login credentials/i.test((error && error.message) || '')) return 'Mot de passe actuel incorrect.'; // serveur sans code d'erreur
  switch (error && error.code) {
    case 'invalid_credentials': case 'current_password_invalid': return 'Mot de passe actuel incorrect.';
    case 'same_password': return 'Le nouveau mot de passe doit être différent de l\'actuel.';
    case 'weak_password': return 'Mot de passe refusé : trop simple, ou présent dans une fuite connue. Choisissez-en un autre.';
    case 'reauthentication_needed': return 'Connexion trop ancienne : déconnectez-vous, reconnectez-vous, puis réessayez.';
    case 'insufficient_aal': return 'Double authentification requise : reconnectez-vous avec votre code, puis réessayez.';
    case 'over_request_rate_limit': return 'Trop de tentatives : patientez quelques minutes.';
    default: return 'Changement impossible : ' + ((error && error.message) || 'vérifiez votre connexion') + '.';
  }
}

async function verifierMdpActuel(email, password) {
  const verif = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY,
    { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'budget-verif-mdp' } });
  const { error } = await verif.auth.signInWithPassword({ email, password });
  if (error) throw error;
  await verif.auth.signOut({ scope: 'local' }); // ferme seulement la session de vérification
}

let mdpEnCours = false;
async function changerMotDePasse() {
  if (mdpEnCours || !sb || !currentUser) return;
  const msg = document.getElementById('mdpMsg'), btn = document.getElementById('mdpBtn');
  const [actuel, nouveau, confirme] = MDP_CHAMPS.map(id=>document.getElementById(id).value);
  const erreur = erreurNouveauMdp(actuel, nouveau, confirme);
  msg.textContent = erreur || '';
  if (erreur) return;
  mdpEnCours = true; btn.disabled = true;
  try {
    await verifierMdpActuel(currentUser.email, actuel);
    const { error } = await sb.auth.updateUser({ password: nouveau, current_password: actuel });
    if (error) throw error;
    // Le mot de passe est changé : un échec ici ne doit pas laisser croire le contraire.
    const autres = await sb.auth.signOut({ scope: 'others' }).catch(e=>({ error: e }));
    fermerMotDePasse();
    if (autres.error) { console.error(autres.error); notify('Mot de passe changé, mais vos autres appareils n\'ont pas pu être déconnectés', true); }
    else notify('Mot de passe changé · vos autres appareils sont déconnectés');
  } catch (e) {
    console.error('Changement de mot de passe refusé :', (e && e.code) || (e && e.message));
    msg.textContent = messageErreurMdp(e);
  } finally { mdpEnCours = false; btn.disabled = false; }
}
