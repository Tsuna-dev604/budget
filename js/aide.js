// ═══════════════════════════════════════
//  AIDE — Paramètres › Aide : prise en main, guide de chaque page et questions fréquentes.
//  Texte rédigé ici (HTML de confiance, aucune donnée utilisateur). La recherche filtre les entrées affichées.
//  À tenir à jour avec le README quand une fonctionnalité change.
// ═══════════════════════════════════════

const AIDE_DEMARRER = [
  ['Créez vos comptes', 'Page <strong>Comptes</strong> › « + Compte » : chaque compte courant avec son solde à une date. Le solde du jour est recalculé à partir des opérations.', 'comptes'],
  ['Ajoutez votre épargne et vos dettes', 'Page <strong>Patrimoine</strong> : livrets, PEL, assurance-vie simple, crypto, biens… et les crédits en cours (capital restant, taux, mensualité, compte de prélèvement).', 'actifs'],
  ['Programmez ce qui revient chaque mois', 'Paramètres › <strong>Opérations récurrentes</strong> : salaires, loyer, abonnements, virements. Ils sont ajoutés aux Opérations le jour prévu, jamais en avance.', null, 'recurrents'],
  ['Importez vos relevés', 'Page <strong>Opérations</strong> › « Import CSV » : export de votre banque, aperçu obligatoire, doublons écartés, catégories proposées automatiquement.', 'budget'],
  ['Faites votre budget', 'Page <strong>Budget</strong> : regroupez vos catégories en lignes, allouez un montant par mois, et suivez le disponible de chaque ligne.', 'plan'],
  ['Regardez la Synthèse', 'Patrimoine, évolution, où va votre argent, points à surveiller (découvert prévu, dépassements). C\'est la page à ouvrir au quotidien.', 'synthese'],
];

// [titre de la page, id de section, [paragraphes]]
const AIDE_PAGES = [
  ['Synthèse', 'synthese', [
    'Vue d\'ensemble : patrimoine (bouton <strong>Net</strong> = actifs − dettes, <strong>Brut</strong> = sans retirer les dettes), variation sur 12 mois, capacité d\'épargne, liquidités et dettes.',
    '« Où va mon argent ? » répartit les dépenses du mois, du trimestre ou de l\'année. « Points à surveiller » signale un découvert prévu à 30 jours, un budget dépassé, une incohérence.',
    'Les paiements récurrents des 30 prochains jours sont listés pour anticiper.'
  ]],
  ['Budget', 'plan', [
    'Le budget est organisé en <strong>groupes</strong> et <strong>lignes</strong> ; une ligne réunit une ou plusieurs catégories. Pour chaque mois : <em>alloué</em> (ce que vous prévoyez), <em>activité</em> (ce qui a été dépensé), <em>disponible</em>.',
    'Un mois sans saisie reprend les montants du dernier mois saisi : une modification vaut pour ce mois et les suivants. Le <strong>report</strong> d\'une ligne choisit ce qui passe au mois suivant (rien, l\'excédent, ou l\'excédent et le dépassement).',
    '<strong>Reste à attribuer</strong> = revenus attendus − alloué − épargne programmée (épargne automatique et versements programmés d\'assurance-vie). Négatif : le budget n\'est pas tenable.',
    'Une ligne peut être <strong>rattachée à une personne</strong> du foyer : elle ne compte que les dépenses des comptes de cette personne ; la ligne « foyer » de la même catégorie compte le reste, sans double compte.',
    'Les contrôles signalent une dépense fixe non couverte, des dépenses hors de toute ligne et un compte joint compté à moitié alors que d\'autres comptes du foyer sont suivis.'
  ]],
  ['Opérations', 'budget', [
    'Toutes les dépenses, revenus et virements. Filtres par période, compte, catégorie, type et personne ; recherche dans le libellé et le détail.',
    'Un <strong>virement</strong> entre deux de vos comptes n\'est ni une dépense ni un revenu : le patrimoine ne change pas. Un <strong>remboursement</strong> (santé, article retourné) peut être rattaché à la dépense qu\'il rembourse au lieu de gonfler les revenus.',
    'Sélection multiple pour changer la catégorie ou le compte de plusieurs opérations, ou les supprimer. Ctrl+Z annule la dernière modification.',
    'Graphiques : flux d\'argent (Sankey), revenus / dépenses / taux d\'épargne sur 12 mois, évolution par catégorie, anomalies de dépenses.'
  ]],
  ['Comptes', 'comptes', [
    'Solde de chaque compte à ce jour (solde initial + opérations). Cliquez un compte dans le bandeau latéral pour son détail.',
    '<strong>Solde prévu</strong> à 30 / 60 / 90 jours : opérations futures, récurrents, épargne programmée, versements d\'assurance-vie, mensualités de crédit, et en option les dépenses courantes estimées. Un découvert prévu est signalé.',
    '<strong>Échéancier</strong> : liste datée de tout ce qui va passer sur vos comptes dans les 30 ou 60 jours ; un virement entre deux comptes suivis tient sur une ligne « A → B ».',
    '<strong>Épargne automatique</strong> : virement mensuel d\'un compte vers un livret, un PEL ou une assurance-vie, exécuté le jour choisi.',
    '<strong>Rapprochement</strong> : saisissez le solde affiché par la banque à une date ; l\'écart avec le solde calculé est affiché. « Corriger » ajoute une opération d\'ajustement (après avoir cherché l\'opération manquante).',
    '« Mois de dépenses couverts » = argent disponible ÷ dépenses mensuelles moyennes. Un livret coché « hors argent disponible » (fiche du livret) n\'y entre pas.'
  ]],
  ['Patrimoine', 'actifs', [
    'Actifs (livrets, PEL, assurance-vie simple, crypto, objets…) et passifs (crédits). Le patrimoine net = comptes + actifs + investissements − dettes.',
    '<strong>Plafonds</strong> : marge restante sur Livret A, LDDS, LEP, Livret Jeune, PEL, CEL, PEA, PEA-PME.',
    '<strong>Cohérence</strong> : vérifie l\'identité comptable, repère les doublons probables et l\'argent crédité sans débit, et les écarts de rapprochement.',
    '<strong>Crédits</strong> : le capital restant dû baisse chaque mois au jour du prélèvement. Avec un compte de prélèvement, la mensualité est débitée automatiquement (catégorie au choix) ; l\'assurance emprunteur se saisit à part. Cliquez le crédit pour voir l\'avancement (barre, fin estimée, intérêts restants, graphique).'
  ]],
  ['Investissements', 'simu_pea', [
    '<strong>PEA / PEA-PME / CTO</strong> : une ligne par titre, qui se déplie pour détailler les achats. Ventes au prix moyen pondéré, dividendes, espèces restées sur le compte-titres.',
    'Performance réelle (TRI et rendement pondéré par le temps), rééquilibrage vers une allocation cible, frais et gain net (du gain brut au net en poche), cap des 5 ans du PEA, exposition géographique, devises au taux BCE.',
    '<strong>Assurance-vie</strong> : un contrat regroupe des supports (fonds euros en euros, unités de compte en parts). Versements (ponctuels ou <strong>programmés</strong> chaque mois), rachats, arbitrages, intérêts, frais ; plus-value, TRI, répartition par classe d\'actifs, date des 8 ans et impôt estimé en cas de rachat.',
    'Cours en ligne : clé Alpha Vantage dans Paramètres › Cours en ligne ; sinon les cours se saisissent à la main.'
  ]],
  ['Immobilier', 'immobilier', [
    'Biens, crédits rattachés (la dette n\'est comptée qu\'une fois dans le patrimoine), loyers, locataires et charges ; rendement brut et net avant / après impôts.'
  ]],
  ['Simulations', 'simulations', [
    'Projections de votre patrimoine selon trois scénarios et décomposition de la croissance. Rien n\'est modifié dans vos données réelles.'
  ]],
  ['Objectifs', 'projets', [
    '<strong>Mettre de côté</strong> : un projet réserve une part du solde d\'un compte courant pour un achat à venir, sans virement (mensualité et ajouts ponctuels). Le solde <strong>libre</strong> de chaque compte est affiché. « Réaliser » peut créer la dépense.',
    '<strong>Suivre un montant</strong> : une cible et une date, mesurées sur un compte, un livret, le PEA / CTO, le patrimoine net ou une saisie manuelle : progression et effort d\'épargne mensuel nécessaire. Rien n\'est réservé ni déplacé.'
  ]],
  ['Famille', 'famille', [
    'Déclarez les membres du foyer (conjoint, enfants) puis le <strong>titulaire</strong> de chaque compte, livret, placement, bien et dette. Un compte joint de titulaire « Commun » compte à 100 %.',
    'Patrimoine, revenus et dépenses par personne, évolution de chacun dans le temps, virements entre vous, épargne des enfants face aux plafonds.',
    '<strong>Échéancier du foyer</strong> : tous les prélèvements et versements prévus, avec la personne concernée.',
    '<strong>Argent de poche</strong> : bouton sur la carte de chaque enfant. Vers un compte de l\'enfant suivi ici, c\'est un virement (ni dépense ni revenu, ses achats sont comptés quand il dépense) ; en espèces ou vers un compte non suivi, c\'est une dépense « Argent de poche ».'
  ]],
  ['Compte joint', 'joint', [
    'Clé de répartition (50/50, prorata des revenus, du reste à vivre, ou pourcentage), contributions de chacun, dépenses communes et montant à <strong>régulariser</strong> entre vous, mois par mois.',
    'Sans foyer déclaré, seule votre part du joint compte dans votre budget et votre patrimoine.'
  ]],
  ['Paramètres', null, [
    '<strong>Apparence</strong> : thème clair / sombre, thèmes graphiques, couleur d\'accent. <strong>Compte</strong> : mot de passe, double authentification. <strong>Catégories</strong> : ajout, renommage, couleur, ordre, suppression avec réaffectation.',
    '<strong>Import / Export</strong> : sauvegarde JSON, versions en ligne, copies de secours locales. <strong>Bandeau latéral</strong> : pages affichées et leur ordre.',
    'Chaque page se réorganise avec « Modifier la page » (déplacer, redimensionner ou masquer les blocs). Le bouton œil masque les montants à l\'écran.'
  ]],
];

// [question, réponse]
const AIDE_FAQ = [
  ['Mes données sont-elles en sécurité ?', 'Elles sont enregistrées dans la base Supabase, sous votre compte uniquement (sécurité par ligne). Activez la double authentification dans Paramètres › Compte. Les imports CSV et la catégorisation automatique se font dans le navigateur : rien n\'est envoyé ailleurs.'],
  ['Comment sauvegarder mes données ?', 'Trois filets : la sauvegarde en ligne automatique après chaque modification, les versions en ligne (une toutes les 2 heures au plus, gardées 7 jours, si la table de versions est installée) et une copie de secours quotidienne dans ce navigateur (7 jours). Exportez aussi un fichier JSON de temps en temps (Paramètres › Import / Export).'],
  ['J\'ai fait une erreur, comment revenir en arrière ?', 'Ctrl+Z (Ctrl+Maj+Z pour rétablir) ou le bouton « Annuler » qui apparaît après une modification : les 20 dernières modifications de la session. Au-delà, restaurez une version en ligne ou une copie de secours.'],
  ['Pourquoi un virement entre mes comptes n\'apparaît pas en dépense ?', 'L\'argent reste chez vous : le compte de départ est débité, celui d\'arrivée crédité, le patrimoine ne change pas. Le compter en dépense fausserait le budget et le taux d\'épargne.'],
  ['Comment fonctionne la catégorisation automatique à l\'import ?', 'Dans l\'ordre : vos règles d\'import, puis vos habitudes (la catégorie que vous donnez le plus souvent au même commerçant), puis un dictionnaire d\'enseignes françaises. La mention sous la catégorie indique son origine. Les commerçants trop vagues (Amazon, PayPal…) restent en « Autre ». Corrigez une ligne et l\'icône étiquette propose d\'en faire une règle.'],
  ['Une opération importée existe déjà, va-t-elle être doublée ?', 'Non : une ligne identique (date, montant, libellé, compte) déjà présente est décochée « Déjà importée », et une ligne qu\'un récurrent ou un crédit a déjà générée ce mois-ci est marquée « Déjà générée ». « Annuler le dernier import » supprime tout le lot.'],
  ['Mes dates CSV sont au format américain (MM/JJ).', 'Le format est détecté automatiquement d\'après les valeurs du fichier ; vous pouvez le forcer dans « Format des dates » de l\'import. La colonne « Détail » facultative garde le motif ou le créancier sous le libellé.'],
  ['Pourquoi mon salaire n\'est-il pas encore dans les opérations ?', 'Un récurrent est ajouté le jour prévu, jamais en avance. Il apparaît déjà dans le solde prévu et l\'échéancier. « Appliquer les échéances » force la synchronisation des mois manqués.'],
  ['Le paiement de mon crédit est-il automatique ?', 'Oui si un compte de prélèvement est renseigné dans la fiche du crédit : la mensualité (et l\'assurance emprunteur) est débitée chaque mois au jour prévu et le capital restant dû baisse. Sans compte, seul le capital restant baisse.'],
  ['Que contient le « Reste à attribuer » du budget ?', 'Les revenus attendus du mois, moins tout ce qui est alloué aux lignes, moins l\'épargne programmée. L\'objectif est d\'arriver à zéro : chaque euro a une destination.'],
  ['Patrimoine net ou brut ?', 'Net = ce que vous possédez moins ce que vous devez. Brut = la valeur de tout ce que vous possédez, sans retirer les dettes. Le bouton Net / Brut de la Synthèse bascule l\'affichage.'],
  ['Comment gérer le budget de toute la famille ?', 'Page Famille : déclarez les membres, attribuez un titulaire à chaque compte et mettez le compte joint en « Commun ». Le budget peut ensuite avoir des lignes par personne, et l\'échéancier montre qui paie quoi.'],
  ['Quelle différence entre argent de poche et virement classique ?', 'L\'argent de poche est un virement mensuel automatique lié à l\'enfant : il apparaît sur sa carte, dans le solde prévu et l\'échéancier. S\'il part en espèces ou sur un compte non suivi, il est compté en dépense « Argent de poche » ; vers un compte suivi de l\'enfant, il reste un virement interne.'],
  ['Comment modifier les contributions au compte joint ?', 'Page Compte joint › Clé de répartition : choisissez la méthode ; les virements mensuels de chacun en découlent. Les versements de l\'autre se saisissent en revenu du joint « versé par » lui ou elle.'],
  ['Comment ajouter une assurance-vie ?', 'Investissements › Assurance-vie › « + Contrat », puis ses supports et un premier versement. Une assurance-vie déjà saisie comme simple actif dans Patrimoine peut être reprise en contrat sans compter deux fois l\'argent.'],
  ['Les impôts calculés sont-ils exacts ?', 'Ce sont des estimations indicatives (assurance-vie, PEA, CTO), pas un conseil fiscal. Vérifiez votre situation avec votre avis d\'imposition ou un conseiller.'],
  ['Pourquoi un livret n\'entre-t-il pas dans l\'argent disponible ?', 'Il est coché « hors argent disponible » dans sa fiche (Patrimoine) : utile pour une épargne bloquée ou destinée à un projet. Il reste compté dans le patrimoine.'],
  ['Comment changer mon mot de passe ?', 'Paramètres › Compte › Mot de passe › Changer. Le mot de passe actuel est nécessaire ; vos autres appareils devront se reconnecter.'],
  ['Comment réordonner ou masquer les pages du menu ?', 'Paramètres › Bandeau latéral : glissez une ligne ou utilisez les flèches. Masquer une page ne supprime aucune donnée.'],
  ['Comment réorganiser une page ?', '« Modifier la page » en haut de la page : déplacez, redimensionnez ou retirez les blocs, « + Ajouter » pour les réafficher.'],
  ['L\'application fonctionne-t-elle sur téléphone ?', 'Oui : le menu se replie, les tableaux défilent dans leur cadre et les paramètres sont accessibles depuis la barre du haut.'],
  ['Les cours de bourse ne se mettent pas à jour.', 'Il faut une clé gratuite Alpha Vantage (Paramètres › Cours en ligne), limitée à 25 appels par jour. Sans clé, saisissez les cours à la main.'],
  ['Plusieurs appareils ou onglets en même temps ?', 'Chaque sauvegarde vérifie que la version en ligne n\'a pas changé. En cas de modification simultanée, rien n\'est écrasé : l\'application propose de recharger ou de télécharger une copie.'],
];

let aideRecherche = '';
function renderAide() {
  const el = document.getElementById('aideContenu');
  if (!el) return;
  const q = normTxt(aideRecherche);
  const ok = (...t) => !q || normTxt(t.join(' ').replace(/<[^>]+>/g, '')).includes(q);
  const aller = (sec, panel) => sec ? `<button type="button" class="btn btn-sm" data-action="aideAller" data-section="${sec}">Ouvrir ${ic('chevron-right')}</button>`
    : panel ? `<button type="button" class="btn btn-sm" data-settings-panel="${panel}">Ouvrir ${ic('chevron-right')}</button>` : '';
  const etapes = AIDE_DEMARRER.filter(e=>ok(e[0], e[1]));
  const pages = AIDE_PAGES.filter(p=>ok(p[0], ...p[2]));
  const faq = AIDE_FAQ.filter(f=>ok(f[0], f[1]));
  el.innerHTML = `
    ${etapes.length ? `<h4 class="aide-h">Prise en main</h4><ol class="aide-etapes">${etapes.map(e=>`
      <li><div><strong>${e[0]}</strong><p>${e[1]}</p></div>${aller(e[2], e[3])}</li>`).join('')}</ol>` : ''}
    ${pages.length ? `<h4 class="aide-h">Guide des pages</h4>${pages.map(p=>`
      <details class="aide-item"${q?' open':''}><summary>${p[0]}</summary>${p[2].map(t=>`<p>${t}</p>`).join('')}${p[1] ? `<div style="margin-top:6px">${aller(p[1])}</div>` : ''}</details>`).join('')}` : ''}
    ${faq.length ? `<h4 class="aide-h">Questions fréquentes</h4>${faq.map(f=>`
      <details class="aide-item"${q?' open':''}><summary>${f[0]}</summary><p>${f[1]}</p></details>`).join('')}` : ''}
    ${!etapes.length && !pages.length && !faq.length ? '<p class="form-hint">Aucun résultat. Essayez un autre mot (budget, virement, crédit, import…).</p>' : ''}`;
}
function aideFiltrer(v) { aideRecherche = String(v||'').slice(0, 80); renderAide(); }
function aideAller(sec) {
  const nav = document.querySelector(`.nav-item[data-section="${sec}"]`);
  showSection(sec, nav);
}
enregistrerActions({
  aideAller: el => aideAller(el.dataset.section),
});
document.addEventListener('DOMContentLoaded', renderAide);
