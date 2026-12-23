// ═══════════════════════════════════════
//  NOUVEAUTÉS — notes de mise à jour affichées une fois à l'ouverture qui suit une mise à jour,
//  et relisibles dans Paramètres › Notes de mise à jour.
//
//  À CHAQUE MISE À JOUR VISIBLE : ajouter une entrée EN TÊTE de NOUVEAUTES.
//   - id : date de la mise à jour 'AAAA-MM-JJ' (suffixe a, b… s'il y en a plusieurs le même jour),
//     strictement décroissant d'une entrée à la suivante (vérifié par tests/nouveautes.test.js) ;
//   - points : [texte, id de section à ouvrir ou null]. Texte HTML de confiance, rédigé ici,
//     sans aucune donnée utilisateur. Écrire pour l'utilisateur : ce qui change pour lui, pas le code.
//  La dernière note vue est enregistrée dans state.settings.nouveautesVues (suit le compte d'un appareil à l'autre).
// ═══════════════════════════════════════

const NOUVEAUTES = [
  { id: '2026-12-23', titre: 'Enregistrement plus sûr et chiffres corrigés', points: [
    ['<strong>Enregistrement</strong> : si la connexion est coupée, l\'envoi est relancé automatiquement et un bandeau reste affiché tant que vos modifications ne sont pas en ligne. Le navigateur vous prévient si vous fermez la page avant.', null],
    ['<strong>Import CSV</strong> : les virements déjà enregistrés (épargne automatique, compte joint, PEA, assurance-vie…) sont reconnus dans le relevé et décochés. Si vous avez déjà importé des relevés, vérifiez que ces virements n\'apparaissent pas aussi en dépenses.', 'budget'],
    ['<strong>Variation du patrimoine</strong> : un versement sur un placement n\'est plus compté comme de la performance.', 'actifs'],
    ['<strong>Paiements récurrents</strong> : les mensualités de crédit et les versements d\'assurance-vie sont inclus, et les virements sont séparés des dépenses fixes.', 'synthese'],
    ['<strong>À rembourser</strong> : aucune catégorie n\'est comptée tant que vous ne l\'avez pas choisie, et les remboursements reçus sont déduits.', 'budget'],
    ['« Capacité d\'épargne » s\'appelle maintenant <strong>Épargne du mois</strong> : revenus moins dépenses à ce jour.', 'synthese'],
  ]},
  { id: '2026-12-22e', titre: 'Navigation au clavier', points: [
    ['Le menu, les onglets et les filtres s\'utilisent au clavier : Tab pour avancer, Entrée ou Espace pour activer. L\'élément sélectionné est entouré, et annoncé par les lecteurs d\'écran.', null],
  ]},
  { id: '2026-12-22d', titre: 'Versions en ligne allégées', points: [
    ['Une version de vos données est gardée au plus toutes les 2 heures, pendant 7 jours (avant : 15 minutes et 30 jours). Pour garder une copie plus longtemps, exportez un fichier JSON dans Paramètres › Import / Export.', null],
  ]},
  { id: '2026-12-22c', titre: 'Changer son mot de passe', points: [
    ['Dans Paramètres › Compte, <strong>Mot de passe › Changer</strong>. Votre mot de passe actuel est demandé, et vos autres appareils sont déconnectés.', null],
  ]},
  { id: '2026-12-22b', titre: 'Démonstration sans compte', points: [
    ['L\'écran de connexion propose <strong>Voir la démo</strong> : tout le site avec une famille fictive, pour le présenter sans montrer vos chiffres. Rien n\'y est enregistré et vos données ne sont pas touchées.', null],
  ]},
  { id: '2026-12-22', titre: 'Page Budget : blocs séparés', points: [
    ['Aperçu du mois, revenus, contrôles, graphique sur 6 mois, note et aide sont maintenant des blocs distincts : avec <strong>Modifier la page</strong>, chacun se déplace, se redimensionne ou se retire séparément.', 'plan'],
  ]},
  { id: '2026-12-21b', titre: 'Projets et Objectifs réunis', points: [
    ['Les pages Projets et Objectifs n\'en font plus qu\'une : <strong>Objectifs</strong>. « Mettre de côté » réserve une part du solde d\'un compte courant pour un achat ; « Suivre un montant » mesure la progression d\'un compte, d\'un livret, du PEA ou du patrimoine vers une cible.', 'projets'],
    ['Vos projets et objectifs sont repris tels quels. Si vous aviez masqué l\'une des deux pages, la page réunie reste affichée tant que l\'autre l\'était.', null],
  ]},
  { id: '2026-12-21', titre: 'Notes de mise à jour', points: [
    ['Après chaque mise à jour du site, cette fenêtre résume ce qui a changé. Elle ne s\'affiche qu\'une fois par mise à jour, sur tous vos appareils.', null],
    ['L\'historique complet se relit dans Paramètres › <strong>Notes de mise à jour</strong>.', null],
  ]},
  { id: '2026-12-20', titre: 'Foyer, crédits, assurance-vie et aide', points: [
    ['<strong>Aide</strong> : prise en main en six étapes, guide de chaque page et questions fréquentes, avec recherche (Paramètres › Tutoriel et FAQ).', null],
    ['<strong>Import CSV</strong> : les catégories sont proposées automatiquement (vos règles, puis vos habitudes par commerçant, puis un dictionnaire d\'enseignes). L\'origine de chaque proposition est affichée dans l\'aperçu.', 'budget'],
    ['<strong>Famille</strong> : une ligne du budget peut être rattachée à une personne du foyer, échéancier commun à tous les comptes, argent de poche des enfants et évolution du patrimoine de chacun.', 'famille'],
    ['<strong>Crédits</strong> : la mensualité peut être prélevée automatiquement sur un compte, l\'assurance emprunteur se saisit à part, et la fiche du crédit montre l\'avancement du remboursement.', 'actifs'],
    ['<strong>Assurance-vie</strong> : versements programmés chaque mois, débités du compte choisi et réservés dans le budget.', 'simu_pea'],
    ['<strong>Copies de secours</strong> sur cet appareil, en plus des versions en ligne (Paramètres › Import / Export).', null],
    ['<strong>Bandeau latéral</strong> : l\'ordre des pages se choisit dans Paramètres › Bandeau latéral.', null],
  ]},
];

// Notes à afficher pour une dernière note vue donnée (la plus récente d'abord).
// Jamais vue : seule la dernière, pour ne pas ouvrir tout l'historique d'un coup. Au plus 5.
function nouveautesNonVues(vue) {
  if (!vue) return NOUVEAUTES.slice(0, 1);
  return NOUVEAUTES.filter(n => n.id > vue).slice(0, 5);
}

const nouveauteDate = id => fmtDateFr(id.slice(0, 10));

function nouveautesHtml(liste) {
  const aller = sec => sec
    ? ` <button type="button" class="btn btn-sm" data-action="nouveauteAller" data-section="${sec}">Voir ${ic('chevron-right')}</button>` : '';
  return liste.map(n => `
    <div class="nouv-bloc">
      <div class="nouv-tete"><strong>${n.titre}</strong><span class="nouv-date">${nouveauteDate(n.id)}</span></div>
      <ul class="nouv-points">${n.points.map(([t, sec]) => `<li><span>${t}</span>${aller(sec)}</li>`).join('')}</ul>
    </div>`).join('');
}

// Appelé par onAuthReady (js/auth.js) après le premier rendu et AVANT undoReset(), pour que
// Ctrl+Z ne remette pas la note comme non vue. Retourne true si la fenêtre a été ouverte.
function verifierNouveautes() {
  // Synchro suspendue (données refusées, erreur de chargement) : on ne pourrait pas enregistrer la note comme vue.
  if (!cloudReady || cloudDonneesRejetees || !NOUVEAUTES.length) return false;
  // Compte vierge (ou base qui exige la double authentification) : rien à annoncer, et surtout aucune écriture.
  if (!state.budget.length && !state.actifs.length && !(state.comptes||[]).length) return false;
  if (!state.settings) state.settings = {};
  const aAfficher = nouveautesNonVues(state.settings.nouveautesVues);
  if (!aAfficher.length) return false;
  // Marquée comme vue dès l'ouverture : quelle que soit la façon de fermer (bouton, Échap, clic à côté).
  state.settings.nouveautesVues = NOUVEAUTES[0].id;
  scheduleCloudSave();
  const el = document.getElementById('nouveautesModalContenu');
  if (el) el.innerHTML = nouveautesHtml(aAfficher);
  openModal('modalNouveautes');
  return true;
}

function renderNouveautes() {
  const el = document.getElementById('nouveautesContenu');
  if (el) el.innerHTML = nouveautesHtml(NOUVEAUTES);
}

enregistrerActions({
  nouveauteAller: el => {
    closeModal('modalNouveautes');
    showSection(el.dataset.section, document.querySelector(`.nav-item[data-section="${el.dataset.section}"]`));
  },
  nouveautesHistorique: () => { closeModal('modalNouveautes'); openSettings('nouveautes'); },
});
document.addEventListener('DOMContentLoaded', renderNouveautes);
