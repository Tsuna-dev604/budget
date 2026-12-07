// ═══════════════════════════════════════
//  Annuler / rétablir et versions enregistrées en ligne
//
//  1. Annulation (Ctrl+Z / Ctrl+Maj+Z, ou bouton « Annuler » du bandeau) : renderAll() compare l'état
//     après rendu à celui du rendu précédent ; s'il a changé, l'ancien JSON est empilé. Aucune fonction
//     métier n'a donc à déclarer ses modifications : toute action qui passe par renderAll() s'annule.
//     Les synchronisations automatiques (récurrents échus, version d'un autre appareil) ne s'empilent pas.
//  2. Versions en ligne : la table budget_data_versions (trigger côté Supabase, voir README) garde
//     l'ancienne version à chaque sauvegarde. Paramètres › Import / Export › Versions permet d'en
//     restaurer une ; une sauvegarde de l'état actuel est d'abord téléchargée, et la restauration
//     elle-même crée une nouvelle version : rien n'est perdu.
// ═══════════════════════════════════════
const UNDO_MAX = 20;
let undoStack = [], redoStack = [];
let undoBaseJson = null;   // état tel qu'affiché après le dernier rendu
let undoSuspendu = false;  // vrai pendant une synchro automatique, une annulation ou un rechargement
let undoToastTimer = null;

// Point de départ de l'historique (chargement des données, version d'un autre appareil) : pile vidée.
function undoReset() {
  undoStack = []; redoStack = [];
  undoBaseJson = JSON.stringify(state);
  majUndoToast(false);
}

// Exécute fn sans empiler ce qu'elle modifie (synchronisation automatique).
function sansHistorique(fn) {
  const avant = undoSuspendu;
  undoSuspendu = true;
  try { return fn(); } finally { undoSuspendu = avant; }
}

// Appelé par renderAll() après le rendu. Retourne true si une étape a été empilée.
function undoEnregistrer() {
  const json = JSON.stringify(state);
  if (undoBaseJson===null || json===undoBaseJson) { undoBaseJson = json; return false; }
  if (undoSuspendu) { undoBaseJson = json; return false; }
  undoStack.push(undoBaseJson);
  if (undoStack.length>UNDO_MAX) undoStack.shift();
  redoStack = [];
  undoBaseJson = json;
  majUndoToast(true);
  return true;
}

function appliquerEtatHistorique(json) {
  const cle = state.settings && state.settings.apiKeyAlpha; // la clé API n'est jamais remplacée
  state = {...getDefaultState(), ...JSON.parse(json)};
  if (cle) state.settings = {...state.settings, apiKeyAlpha: cle};
  undoSuspendu = true;
  try { renderAll(); } finally { undoSuspendu = false; }
  undoBaseJson = JSON.stringify(state);
}

function annulerDerniere() {
  if (!undoStack.length) { notify('Rien à annuler'); return; }
  redoStack.push(undoBaseJson);
  appliquerEtatHistorique(undoStack.pop());
  majUndoToast(false);
  notify('Modification annulée' + (redoStack.length ? ' · Ctrl+Maj+Z pour rétablir' : ''));
}
function retablirDerniere() {
  if (!redoStack.length) { notify('Rien à rétablir'); return; }
  undoStack.push(undoBaseJson);
  appliquerEtatHistorique(redoStack.pop());
  majUndoToast(false);
  notify('Modification rétablie');
}

// Bandeau discret « Annuler » affiché quelques secondes après chaque modification.
function majUndoToast(montrer) {
  const el = document.getElementById('undoToast');
  if (!el) return;
  if (undoToastTimer) { clearTimeout(undoToastTimer); undoToastTimer = null; }
  el.classList.toggle('show', !!montrer && undoStack.length>0);
  if (montrer) undoToastTimer = setTimeout(()=>el.classList.remove('show'), 7000);
}

document.addEventListener('keydown', e=>{
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase()!=='z') return;
  if (!document.body.classList.contains('authed')) return;
  // Dans un champ de saisie, Ctrl+Z annule la frappe : on laisse faire le navigateur.
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (document.querySelector('.modal-overlay.open')) return;
  e.preventDefault();
  if (e.shiftKey) retablirDerniere(); else annulerDerniere();
});

// ── Versions enregistrées en ligne ──
const fmtDateHeure = iso => new Date(iso).toLocaleString('fr-FR', {weekday:'short', day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit'});

async function openVersions() {
  openModal('modalVersions');
  const liste = document.getElementById('versionsListe');
  liste.innerHTML = '<div class="form-hint">Chargement…</div>';
  if (!sb || !currentUser) { liste.innerHTML = '<div class="form-hint">Connexion requise.</div>'; return; }
  const {data, error} = await sb.from('budget_data_versions').select('saved_at')
    .eq('user_id', currentUser.id).order('saved_at', {ascending:false}).limit(200);
  if (error) {
    console.error(error);
    liste.innerHTML = `<div class="form-hint" style="color:var(--red)">Versions indisponibles : la table <code>budget_data_versions</code> et son trigger sont-ils créés dans Supabase ? (voir README)</div>`;
    return;
  }
  if (!data.length) { liste.innerHTML = '<div class="form-hint">Aucune version pour l\'instant : la première sera créée à la prochaine modification.</div>'; return; }
  liste.innerHTML = `<table class="versions-table"><tbody>${data.map(v=>`
    <tr><td>${esc(fmtDateHeure(v.saved_at))}</td>
      <td class="num"><button class="btn btn-sm" data-saved-at="${esc(v.saved_at)}" data-onclick="restaurerVersion(this.dataset.savedAt)">Restaurer</button></td></tr>`).join('')}
    </tbody></table>`;
}

async function restaurerVersion(savedAt) {
  if (!sb || !currentUser) return;
  const {data, error} = await sb.from('budget_data_versions').select('data')
    .eq('user_id', currentUser.id).eq('saved_at', savedAt).limit(1).maybeSingle();
  if (error || !data || !data.data) { console.error(error); notify('Version introuvable', true); return; }
  const v = data.data;
  const errors = validateStateShape(v);
  if (errors.length) { console.error(errors); notify('Version illisible : '+errors[0], true); return; }
  const n = k => (v[k]||[]).length;
  if (!confirm(`Restaurer la version du ${fmtDateHeure(savedAt)} ?\n\n${n('budget')} opération(s), ${n('comptes')} compte(s), ${n('actifs')} actif(s).\n\n`
    + `Une sauvegarde de vos données actuelles est d'abord téléchargée, et la version actuelle reste dans l'historique en ligne.`)) return;
  try { downloadJson(await buildExportEnvelope(), `budget-patrimoine-AVANT-RESTAURATION-${today()}.json`); }
  catch (e) { console.error(e); if (!confirm('La sauvegarde locale a échoué. Restaurer quand même ?')) return; }
  const cle = state.settings && state.settings.apiKeyAlpha;
  const next = pickKnownState(v);
  next.settings = {...getDefaultState().settings, ...(next.settings||{}), apiKeyAlpha: cle || ''};
  state = next;
  reprendreApresRejet(); // données en ligne refusées au chargement : celles-ci les remplacent
  sansHistorique(runAutoSync);
  renderAll(); // annulable : Ctrl+Z revient à l'état d'avant la restauration
  closeModal('modalVersions');
  notify('Version restaurée');
}
