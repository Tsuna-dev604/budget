// ═══════════════════════════════════════
//  Orchestrateur d'affichage : renderAllInner()
// ═══════════════════════════════════════
// Chaque page n'est dessinée que lorsqu'elle est affichée : une modification redessine la page active et les
// éléments communs (bandeau latéral…) ; les autres pages sont marquées « à redessiner » et le seront à leur
// ouverture (showSection → renderSectionSiBesoin). Avant, chaque action redessinait les 10 pages et leurs
// graphiques, y compris invisibles.
const RENDUS_SECTION = {
  synthese:    ['renderSynthese'],
  plan:        ['renderPlanBudget'],                       // js/budget-plan.js
  budget:      ['renderBudgetTable'],
  comptes:     ['renderEcheancierComptes', 'renderComptes', 'renderLiquidites', 'renderVirementsEpargne', 'renderTransferts', 'renderPrevision'],
  actifs:      ['renderActifs', 'renderPassifs', 'renderPatrimoineAllocation', 'renderPatrimoineVariation',
                'renderPatrimoineHistorique', 'renderPlafonds', 'renderCoherence'],
  immobilier:  ['renderImmobilier'],
  simu_pea:    ['renderPeaPortefeuille', 'renderAssuranceVie'],
  simulations: ['renderSimuPatrimoine', 'renderSimuImmobilier', 'renderSimuAV'],
  projets:     ['renderProjets', 'renderObjectifs'],       // page Objectifs : js/projets.js + js/objectifs.js
  joint:       ['renderJoint'],                            // js/joint.js
  famille:     ['renderFamille'],                          // js/foyer.js
  parametres:  ['updateLastExportInfo', 'renderNavAdmin', 'renderAppearanceSettings', 'renderCategoriesSettings', 'renderDevisesSettings', 'renderSecours'],
};
const sectionsAJour = new Set();
const sectionActive = () => document.querySelector('.section.active')?.id || 'synthese';

// Une erreur dans un bloc ne doit pas empêcher les autres de s'afficher. Les rendus sont désignés par leur
// nom : certains sont définis dans des scripts chargés après celui-ci (simulations.js, objectifs.js…).
function rendreBloc(fn) {
  const f = typeof fn==='string' ? window[fn] : fn;
  try { f(); } catch (e) { console.error(`Rendu « ${typeof fn==='string' ? fn : fn.name} » en échec :`, e); }
}
function renderSection(id) {
  (RENDUS_SECTION[id]||[]).forEach(rendreBloc);
  sectionsAJour.add(id);
}
function renderSectionSiBesoin(id) {
  if (!sectionsAJour.has(id)) renderSection(id);
}

function renderAllInner() {
  viderCaissePea();             // espèces des comptes-titres recalculées (js/plafonds.js)
  applyCategories();            // catégories modifiables (Paramètres › Catégories, js/categories.js)
  applyLayouts();               // ordre, taille et visibilité des blocs de chaque page (js/layout.js)
  recordPatrimoineSnapshot();
  // Communs à toutes les pages : listes de comptes des fenêtres de saisie, bandeau latéral, badges.
  [populateCompteSelects, renderRecurrentsWidgets, renderSalaireBadge, renderSidebarAccounts].forEach(rendreBloc);
  rendreBloc(applyNavVisibility); // pages masquées : bandeau et page active, avant de dessiner celle-ci (js/nav.js)
  sectionsAJour.clear();
  renderSection(sectionActive());
  majEtatsAria();                // onglets et menu pour les lecteurs d'écran (js/nav.js)
  planifierMajTaux();            // taux BCE du jour, en arrière-plan
}
function renderAll() {
  // La sauvegarde cloud ne doit jamais dépendre du rendu : une erreur d'affichage ne doit pas faire perdre
  // les opérations qui viennent d'être générées ou saisies.
  try { renderAllInner(); }
  finally {
    try { undoEnregistrer(); } catch (e) { console.error(e); } // pile d'annulation (js/historique.js)
    scheduleCloudSave(); // sauvegarde automatique (debounced) vers Supabase après chaque modification
  }
}

// Ce que la dernière synchronisation a ajouté : sert à prévenir l'utilisateur (voir notifySyncReport).
let lastSyncReport = {recurrents:[], versements:[]};

// Applique tout ce qui est « échu » : opérations récurrentes (salaires, virements…) et
// virements d'épargne vers les livrets. Idempotent. Retourne true si l'état a changé.
// Chaque étape est isolée : une erreur dans l'une (donnée inattendue, par ex.) ne bloque pas les autres.
function runAutoSync() {
  lastSyncReport = {recurrents:[], versements:[]};
  const etapes = [
    migratePeaPositions,        // anciennes lignes PEA → positions + achats
    migrateVirementsEpargne,    // anciens virements d'épargne « dépense » → type virement
    migrateComptesHorsBudget,   // Caisse d'Épargne : hors périmètre du budget
    syncRecurrents,             // salaires, virements reçus, dépenses fixes
    syncVersementsProgrammes,   // virements compte → livrets
    syncVersementsAssv,         // versements programmés sur les assurances-vie (js/assurance-vie.js)
    appliquerVirementsPoches,   // virements échus touchant un livret (js/transferts.js)
    syncActifsFromBiens,        // ligne miroir de chaque bien dans les actifs (patrimoine net)
    syncBiensFromPassifs,       // lie chaque bien à son passif (adoption / création)
    syncAmortissementCredits,   // fait baisser le capital restant dû des crédits
    syncBiensFromPassifs,       // répercute le nouveau capital sur les biens
  ];
  let changed = false;
  etapes.forEach(etape=>{
    try { if (etape()) changed = true; }
    catch (e) { console.error(`Synchronisation « ${etape.name} » en échec :`, e); }
  });
  return changed;
}

// Message court récapitulant ce que la dernière synchronisation a ajouté. Retourne false s'il n'y a rien à dire.
function notifySyncReport() {
  const r = lastSyncReport, parts = [];
  const plur = n => n>1 ? 's' : '';
  if (r.recurrents.length) parts.push(`${r.recurrents.length} opération${plur(r.recurrents.length)} récurrente${plur(r.recurrents.length)}`);
  if (r.versements.length) parts.push(`${r.versements.length} virement${plur(r.versements.length)} d'épargne`);
  if (!parts.length) return false;
  notify('Ajouté automatiquement : '+parts.join(' · '));
  return true;
}
