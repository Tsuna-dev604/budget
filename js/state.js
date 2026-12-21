// ═══════════════════════════════════════
//  État global (state) et constantes (catégories, couleurs)
// ═══════════════════════════════════════
// Source UNIQUE de la forme par défaut de l'état — réutilisée par auth.js (nouvel
// utilisateur / fusion des données cloud) et import-export.js (import JSON), pour
// qu'un champ ajouté ici (ex. `objectifs`) ne soit jamais oublié ailleurs (§28).
// Déclaration hissée (function statement) : utilisable ci-dessous avant sa définition textuelle.
function getDefaultState() {
  return { budget:[],actifs:[],passifs:[],salaire:null,recurrents:[],reglesCateg:[],immoBiens:[],locataires:[],charges:[],priceHistory:[],patrimoineHistory:[],comptes:[],peaComptes:[],peaTitres:[],assurancesVie:[],foyer:{membres:[]},objectifs:[],projets:[],budgetPrevisionnel:{},budgetPlan:null,categories:null,settings:{apiKeyAlpha:'',cacheTtlMin:15,navHidden:[],migrationsFaites:['fusion-objectifs-2026-12']} };
}
let state = getDefaultState();

// Listes de catégories ACTIVES. Elles sont modifiables dans Paramètres › Catégories (state.categories,
// js/categories.js) : applyCategories() les remplit EN PLACE à chaque rendu, de sorte que toutes les
// références existantes (CATEG_FILTER_GROUPS, formulaires…) restent valides. Valeurs ci-dessous = défaut.
const CATEG_DEPENSE = ['Alimentation','Restaurant','Bar / Café','Transport','Carburant','Pressing','Abonnement','Banque','Assurance','Impôts','Loyer / Logement','Santé','Loisirs','Voyage','Shopping','Virement','Épargne','Autre'];
const CATEG_REVENU  = ['Salaire','Freelance','Loyers perçus','Dividendes','Virement reçu','Prime','Remboursement','Autre'];

const DEFAULT_CATEG_DEPENSE = [...CATEG_DEPENSE], DEFAULT_CATEG_REVENU = [...CATEG_REVENU];
const CATEG_COLORS = {
  'Alimentation':'#4caf78','Restaurant':'#e8c97a','Bar / Café':'#c9a84c',
  'Transport':'#4c8fc9','Carburant':'#6ba3d6','Pressing':'#9b59b6',
  'Abonnement':'#e74c3c','Banque':'#8e44ad','Assurance':'#2980b9','Impôts':'#795548',
  'Loyer / Logement':'#c0392b','Santé':'#27ae60','Loisirs':'#f39c12',
  'Voyage':'#16a085','Shopping':'#d35400','Virement':'#7f8c8d',
  'Épargne':'#2ecc71','Autre':'#95a5a6',
  'Salaire':'#4caf78','Freelance':'#e8c97a','Loyers perçus':'#c9a84c',
  'Dividendes':'#4c8fc9','Virement reçu':'#9b59b6','Prime':'#27ae60',
  'Remboursement':'#f39c12'
};

// Couleur d'une catégorie, ou undefined. hasOwnProperty : une catégorie libre nommée « constructor »
// ou « toString » ne doit pas renvoyer une fonction du prototype dans un attribut style.
const DEFAULT_CATEG_COLORS = {...CATEG_COLORS};
const categColor = c => Object.prototype.hasOwnProperty.call(CATEG_COLORS, c) ? CATEG_COLORS[c]
  : Object.prototype.hasOwnProperty.call(DEFAULT_CATEG_COLORS, c) ? DEFAULT_CATEG_COLORS[c] : undefined;

let currentBudgetMonth = 'all';
let opActifId = null;
