// ═══════════════════════════════════════
//  DÉMONSTRATION — bouton « Voir la démo » de l'écran de connexion
//
//  Le jeu de données est CALCULÉ ici, dans le navigateur : rien n'est lu ni écrit dans Supabase, et aucune
//  copie de secours n'est gardée. En mode démo, currentUser reste null et cloudReady reste false : toutes les
//  écritures (js/auth.js, js/sauvegarde-locale.js) sont déjà refusées dans ce cas. Quitter = recharger la page.
//
//  Foyer fictif : Camille (« moi »), Alex et leur enfant Léo, sur les 24 derniers mois, toujours datés par
//  rapport à aujourd'hui. Échéances, virements d'épargne et crédits sont produits par le moteur habituel
//  (runAutoSync) à partir d'un état vieux de 24 mois : la démo suit donc les règles réelles de l'application.
//  Montants et cours sont inventés ; ils sont identiques à chaque ouverture (pas de tirage au hasard).
// ═══════════════════════════════════════
let modeDemo = false;

function demarrerDemo() {
  if (currentUser || modeDemo) return;
  modeDemo = true;
  loadDemo();
  document.body.classList.add('demo', 'authed');
  document.getElementById('authOverlay').classList.add('hidden');
  ['userBadge', 'sidebarUserEmail', 'userBadgeSettings'].forEach(id=>{ const el = document.getElementById(id); if (el) el.textContent = 'Démonstration'; });
  updateCategChips();
  buildYearSelect();
  renderAllInner();
  undoReset();
}
// Recharger la page efface toute trace de la démo (données, filtres, page ouverte).
function quitterDemo() { location.reload(); }

function loadDemo() {
  const MOIS = 24, auj = today(), nowYm = auj.slice(0,7), an = +auj.slice(0,4);
  // il y a k mois : 'AAAA-MM', et une date dans ce mois
  const ymIlYA = k => { const n = an*12 + (+nowYm.slice(5,7)-1) - k; return `${Math.floor(n/12)}-${pad2(n%12+1)}`; };
  const le = (k, jour) => dateEcheance(ymIlYA(k), jour);
  // Variation reproductible entre −1 et 1, propre à chaque série et à chaque mois
  const alea = (serie, k) => { const x = Math.sin(serie*127.1 + (+ymIlYA(k).slice(5,7))*311.7 + k*74.7)*43758.5453; return (x-Math.floor(x))*2-1; };
  // Cours inventé il y a k mois, à partir du cours actuel et d'une tendance mensuelle
  const coursA = (cours, tendance, k) => k===0 ? cours : centimes(cours*Math.pow(1+tendance, -k)*(1+0.025*Math.sin(k*1.3)));

  state = getDefaultState();
  const CC = 'demo_cc', CJ = 'demo_joint', CL = 'demo_leo';

  // ── Foyer et comptes ──
  state.foyer = {membres:[
    {id:'moi', prenom:'Camille', role:'moi'},
    {id:'alex', prenom:'Alex', role:'conjoint'},
    {id:'leo', prenom:'Léo', role:'enfant', naissance:`${an-13}-05-14`},
  ]};
  state.comptes = [
    {id:CC, label:'Compte courant', banque:'Banque A', soldeInitial:2400, horsBudget:false},
    {id:CJ, label:'Compte joint', banque:'Banque B', soldeInitial:900, horsBudget:false,
      joint:{partenaire:'Alex', part:0.55, cle:{mode:'revenus', revMoi:2650, revAutre:2170}, mouvements:[
        {id:'demo_jm1', date:le(2,18), montant:86, type:'avance', label:'Courses payées par Alex', categ:'Alimentation'},
        {id:'demo_jm2', date:le(1,9), montant:140, type:'avance', label:'Billets de train', categ:'Voyage'}]}},
    {id:CL, label:'Compte jeune Léo', banque:'Banque A', soldeInitial:60, horsBudget:false, titulaire:'leo'},
  ];

  // ── Opérations récurrentes : générées à leur date par syncRecurrents ──
  const [aDeb, mDeb] = ymIlYA(MOIS-1).split('-').map(Number);
  const rec = (id, label, type, montant, jour, categ, compteId, extra) => ({id:'demo_r_'+id, label, type, montant, jour, categ, compteId,
    fromYear:aDeb, fromMonth:mDeb, toYear:null, toMonth:null, lastSyncYm:null, ...extra});
  state.recurrents = [
    rec('sal', 'Salaire', 'revenu', 2650, 1, 'Salaire', CC),
    rec('loy1', 'Loyer perçu · T2', 'revenu', 850, 4, 'Loyers perçus', CC),
    rec('loy2', 'Loyer perçu · Studio', 'revenu', 540, 4, 'Loyers perçus', CC),
    rec('vj', 'Virement compte joint', 'virement', 1150, 2, CATEG_TRANSFERT, CC, {compteDestId:CJ}),
    rec('vja', 'Virement Alex', 'revenu', 760, 3, 'Virement reçu', CJ),
    rec('pea', 'Apport PEA', 'virement', 250, 6, CATEG_TRANSFERT, CC, {compteDestId:null, peaDestId:'demo_pea'}),
    rec('poche', 'Argent de poche Léo', 'virement', 25, 5, CATEG_TRANSFERT, CC, {compteDestId:CL, argentPoche:'leo'}),
    rec('copro', 'Charges de copropriété', 'depense', 165, 10, 'Loyer / Logement', CC),
    rec('nav', 'Abonnement transports', 'depense', 84, 3, 'Transport', CC),
    rec('mob', 'Forfait mobile', 'depense', 14.99, 12, 'Abonnement', CC),
    rec('str', 'Streaming vidéo et musique', 'depense', 24.98, 15, 'Abonnement', CC),
    rec('auto', 'Assurance auto', 'depense', 46, 8, 'Assurance', CC),
    rec('bq', 'Cotisation carte', 'depense', 7.5, 20, 'Banque', CC),
    rec('log', 'Loyer résidence principale', 'depense', 1120, 5, 'Loyer / Logement', CJ),
    rec('elec', 'Électricité et gaz', 'depense', 118, 11, 'Loyer / Logement', CJ),
    rec('box', 'Internet', 'depense', 32.99, 14, 'Abonnement', CJ),
    rec('hab', 'Assurance habitation', 'depense', 27, 9, 'Assurance', CJ),
  ];

  // ── Opérations variables ──
  let n = 0;
  const op = (k, jour, compteId, categ, label, montant, type='depense', extra) => {
    const date = le(k, jour);
    if (date<=auj) state.budget.push({id:'demo_o'+(n++), label, categ, montant:centimes(montant), type, date, compteId, ...extra});
  };
  for (let k=MOIS-1; k>=0; k--) {
    const mois = +ymIlYA(k).slice(5,7), v = (serie, base, ampl) => base*(1 + ampl*alea(serie, k));
    [4, 11, 18, 26].forEach((j, i)=>op(k, j, CJ, 'Alimentation', i%2 ? 'Marché' : 'Supermarché', v(i+1, 124, .22)));
    op(k, 7, CC, 'Restaurant', 'Déjeuners au bureau', v(6, 58, .3));
    op(k, 17, CC, 'Restaurant', 'Restaurant entre amis', v(7, 47, .4));
    op(k, 13, CC, 'Bar / Café', 'Café et terrasse', v(8, 26, .5));
    op(k, 16, CC, 'Carburant', 'Station-service', v(9, 58, .3));
    op(k, 21, CC, 'Loisirs', ['Cinéma','Concert','Escalade'][k%3], v(10, 38, .5));
    op(k, 19, CL, 'Loisirs', ['Jeu vidéo','Cinéma','Livre'][k%3], v(11, 17, .4));
    if (k%2) op(k, 23, CC, 'Shopping', 'Vêtements', v(12, 92, .4));
    if (k%3===0) { op(k, 9, CC, 'Santé', 'Médecin et pharmacie', 52); op(k, 24, CC, 'Remboursement', 'Remboursement mutuelle', 38, 'revenu'); }
    if (mois===12) { op(k, 12, CC, 'Prime', 'Prime de fin d\'année', 1800, 'revenu'); op(k, 14, CC, 'Shopping', 'Cadeaux de Noël', 340); }
    if (mois===7) op(k, 15, CC, 'Voyage', 'Vacances d\'été', 1450);
    if (mois===2) op(k, 20, CC, 'Voyage', 'Week-end à la neige', 480);
    if (mois===10) op(k, 15, CC, 'Impôts', 'Taxes foncières', 1730);
    if (mois===9) op(k, 26, CC, 'Impôts', 'Solde de l\'impôt sur le revenu', 420);
  }
  op(1, 22, CC, 'Alimentation', 'Repas de famille', 112, 'depense', {partageJoint:CJ});

  // ── Épargne, biens physiques ── (valeur d'il y a 24 mois ; les virements mensuels sont rejoués)
  const depuis = ymIlYA(MOIS);
  state.actifs = [
    {id:'demo_la', label:'Livret A', category:'liquide', valeur:9800, mensuel:100, jourVersement:3, compteSourceId:CC, lastVersementYm:depuis, loyer:0, taux:1.7, fiscal:'exonere'},
    {id:'demo_ldds', label:'LDDS', category:'liquide', valeur:4200, mensuel:50, jourVersement:3, compteSourceId:CC, lastVersementYm:depuis, loyer:0, taux:1.7, fiscal:'exonere'},
    {id:'demo_pel', label:'PEL', category:'semiliquide', valeur:8600, mensuel:45, jourVersement:8, compteSourceId:CC, lastVersementYm:depuis, loyer:0, taux:2, fiscal:'flat'},
    {id:'demo_laa', label:'Livret A Alex', category:'liquide', valeur:11400, mensuel:0, loyer:0, taux:1.7, fiscal:'exonere', titulaire:'alex'},
    {id:'demo_lal', label:'Livret A Léo', category:'liquide', valeur:1250, mensuel:20, jourVersement:5, compteSourceId:CC, lastVersementYm:depuis, loyer:0, taux:1.7, fiscal:'exonere', titulaire:'leo'},
    {id:'demo_auto', label:'Voiture familiale', category:'physique', subtype:'voiture', achat:19500, valeur:12800, evolPhys:-12, titulaire:'commun'},
    {id:'demo_montre', label:'Montre automatique', category:'physique', subtype:'montre', achat:2600, valeur:3100, evolPhys:4},
  ];
  for (let k=MOIS-1; k>=0; k-=3) if (le(k,1)<=auj) state.priceHistory.push(
    {id:'demo_auto', date:le(k,1), valeur:Math.round(12800*Math.pow(1.0107, k))}, {id:'demo_montre', date:le(k,1), valeur:Math.round(3100*Math.pow(1.0033, -k))});

  // ── Immobilier et dettes ── (capital restant dû d'il y a 24 mois, amorti et prélevé chaque mois)
  state.immoBiens = [
    {id:'demo_t2', label:'T2 en location nue', valeur:182000, acquisition:165000, loyer:850, creditCRD:98000, creditMens:690, tauxCredit:1.45, apprec:1.5, fiscal:'nu', adresse:'Lyon'},
    {id:'demo_studio', label:'Studio meublé', valeur:96000, acquisition:88000, loyer:540, creditCRD:52000, creditMens:395, tauxCredit:1.9, apprec:2, fiscal:'lmnp', adresse:'Rennes'},
  ];
  const credit = (id, label, crd, capitalInitial, mensualite, taux, assurance, echeance, jour, extra) =>
    ({id, label, crd, capitalInitial, mensualite, taux, assurance, echeance, jour, lastAmortYm:depuis, compteId:CC, prelevYm:depuis, ...extra});
  state.passifs = [
    credit('demo_p1', 'Crédit immobilier T2', 109200, 140000, 690, 1.45, 18, `${an+13}-06-01`, 5, {_immoRef:'demo_t2', categPrelev:'Loyer / Logement'}),
    credit('demo_p2', 'Crédit immobilier Studio', 59200, 75000, 395, 1.9, 11, `${an+12}-03-01`, 5, {_immoRef:'demo_studio', categPrelev:'Loyer / Logement'}),
    credit('demo_p3', 'Prêt auto', 7800, 12000, 215, 3.9, 6, `${an+1}-11-01`, 7, {categPrelev:'Banque', titulaire:'commun'}),
  ];
  state.locataires = [
    {id:'demo_l1', bienId:'demo_t2', nom:'M. Bernard', entree:`${an-4}-09-01`, sortie:`${an-2}-06-30`, loyer:810, caution:810, notes:'État des lieux de sortie conforme'},
    {id:'demo_l2', bienId:'demo_t2', nom:'Mme Petit', entree:`${an-2}-07-15`, sortie:'', loyer:850, caution:850, notes:'Bail de 3 ans'},
    {id:'demo_l3', bienId:'demo_studio', nom:'M. Roux', entree:`${an-1}-09-01`, sortie:'', loyer:540, caution:540, notes:'Étudiant, garants : parents'},
  ];
  state.charges = [
    ['t2','taxe_fonciere','Taxe foncière',1150,'annuel'], ['t2','assurance_pno','Assurance propriétaire non occupant',130,'annuel'],
    ['t2','copropriete','Charges de copropriété',105,'mensuel'], ['studio','taxe_fonciere','Taxe foncière',580,'annuel'],
    ['studio','copropriete','Charges de copropriété',60,'mensuel'], ['studio','entretien','Entretien du chauffe-eau',120,'annuel'],
  ].map(([b, type, label, montant, freq], i)=>({id:'demo_ch'+i, bienId:'demo_'+b, type, label, montant, freq, date:`${an-1}-10-15`}));

  // ── Investissements ── titres : [ancienneté en mois, quantité] par achat
  state.settings.fx = {USD:{eur:0.88, date:auj, source:'manuel'}}; // taux fictif : aucun appel réseau
  state.peaComptes = [
    {id:'demo_pea', type:'PEA', nom:'PEA', banque:'Courtier A', plafond:150000, courtagePct:0.5, gardePct:0, dateOuverture:`${an-7}-03-12`},
    {id:'demo_pme', type:'PEA-PME', nom:'PEA-PME Alex', banque:'Banque B', plafond:225000, courtagePct:0.5, gardePct:0.2, dateOuverture:`${an-3}-05-20`, titulaire:'alex'},
    {id:'demo_cto', type:'CTO', nom:'Compte-titres', banque:'Courtier B', plafond:0, courtagePct:0, gardePct:0},
  ];
  const tendances = {};
  const titre = (id, compteId, nom, ticker, cours, tendance, achats, extra={}) => {
    tendances[id] = tendance;
    const usd = extra.devise==='USD';
    return {id, compteId, nom, ticker, devise:'EUR', ter:0, ttf:false, cours, coursDate:auj, coursSource:'Démo', ...extra,
      achats: achats.map(([k, quantite], i)=>{ const prix = coursA(cours, tendance, k);
        return {id:`${id}_a${i}`, date:le(k,10), quantite, prix, frais:centimes(quantite*prix*(usd?0:0.002)), fxFraisPct:usd?0.25:0, ...(usd?{change:0.91}:{})}; })};
  };
  const TITRES = [
    titre('demo_t1', 'demo_pea', 'ETF MSCI World', 'WPEA', 36.4, .007, [[72,180],[48,120],[30,60],[21,28],[15,26],[9,24],[1,45]], {ter:.25, cible:55}),
    titre('demo_t3', 'demo_pea', 'Air Liquide', 'AI', 172, .005, [[60,8],[26,6]], {cible:8}),
    titre('demo_t4', 'demo_pea', 'LVMH', 'MC', 598, -.006, [[34,3]], {ttf:true, cible:5}),
    titre('demo_t5', 'demo_pme', 'ETF PME France', '', 24.6, .003, [[30,70],[12,40]], {ter:.5, cible:7}),
    titre('demo_t6', 'demo_cto', 'Apple', 'AAPL', 246, .011, [[40,8],[16,4]], {devise:'USD', cible:7}),
    titre('demo_t7', 'demo_cto', 'ETF S&P 500', 'SPX', 58.2, .009, [[36,60],[10,25]], {ter:.07, cible:18}),
  ];
  TITRES[1].dividendes = [{id:'demo_d1', date:le(19,20), montant:42.6}, {id:'demo_d2', date:le(7,20), montant:46.2}];
  TITRES[4].dividendes = [{id:'demo_d3', date:le(5,14), montant:2.75}];
  TITRES[5].ventes = [{id:'demo_v1', date:le(4,18), quantite:20, prix:coursA(58.2, .009, 4), frais:1}];
  state.peaTitres = TITRES;
  op(5, 14, CC, 'Dividendes', 'Dividende Apple', 2.75, 'revenu', {_peaDivId:'demo_d3'});
  op(4, 18, null, 'Vente de titres', 'Vente ETF S&P 500', 20*coursA(58.2, .009, 4)-1, 'virement', {compteDestId:CC, _peaVenteId:'demo_v1'});

  // ── Assurance-vie : un contrat de plus de 8 ans (fonds euros + 2 UC) et un contrat récent avec versement programmé ──
  const VL = {demo_s2:[142.5, .006], demo_s3:[98.4, -.001], demo_s5:[31.8, .007]};
  const ligne = (supportId, montant, k) => VL[supportId] ? {supportId, montant, vl:coursA(...VL[supportId], k)} : {supportId, montant};
  const uc = (id, nom, classe) => ({id, nom, kind:'uc', classe, vl:VL[id][0], vlDate:auj, vlSource:'Démo'});
  const mvt = (id, k, type, lignes, extra) => ({id:'demo_m'+id, date:le(k,16), type, lignes:lignes.map(([s, m])=>ligne(s, m, k)), ...extra});
  const av1 = {id:'demo_av1', nom:'Assurance-vie principale', assureur:'Assureur A', dateOuverture:`${an-9}-04-02`, fraisVersementPct:0,
    supports:[{id:'demo_s1', nom:'Fonds euros', kind:'euro', taux:2.6}, uc('demo_s2', 'Fonds actions internationales', 'actions'), uc('demo_s3', 'SCPI de rendement', 'immobilier')],
    mouvements:[
      mvt('1', 100, 'versement', [['demo_s1',6000],['demo_s2',2000]], {brut:8000, frais:0}),
      mvt('2', 60, 'versement', [['demo_s1',1500],['demo_s2',1500],['demo_s3',2000]], {brut:5000, frais:0}),
      mvt('3', 28, 'arbitrage', [['demo_s1',-1000],['demo_s2',1000]], {frais:0}),
      mvt('4', 13, 'rachat', [['demo_s1',900]], {netRecu:900, compteId:CC}),
      ...[5,4,3,2,1].map(a=>({id:'demo_mi'+a, date:`${an-a}-12-31`, type:'interets', ps:centimes((190-a*8)*ASSV_PS), lignes:[{supportId:'demo_s1', montant:190-a*8}]})),
    ]};
  const av2 = {id:'demo_av2', nom:'Assurance-vie en ligne', assureur:'Assureur B', dateOuverture:le(MOIS-1,1), fraisVersementPct:0,
    supports:[{id:'demo_s4', nom:'Fonds euros', kind:'euro', taux:3}, uc('demo_s5', 'ETF actions monde', 'actions')], mouvements:[],
    programme:{montant:80, jour:16, compteId:CC, depuis:ymIlYA(MOIS-1), repartition:[{supportId:'demo_s4', pct:40},{supportId:'demo_s5', pct:60}]}};
  for (let k=MOIS-1; k>=0 && le(k,16)<=auj; k--) {
    av2.mouvements.push(mvt('p'+k, k, 'versement', [['demo_s4',32],['demo_s5',48]], {brut:80, frais:0, programme:true, compteId:CC}));
    av2.programme.dernierYm = ymIlYA(k);
  }
  state.assurancesVie = [av1, av2];
  state.assurancesVie.forEach(c=>c.mouvements.forEach(m=>assvSyncBudget(c, m)));

  // ── Objectifs et projets ──
  state.objectifs = [
    {id:'demo_ob1', label:'Fonds de sécurité', source:'actif', actifId:'demo_la', cible:15000, echeance:ymIlYA(-14), compteId:'', montantManuel:0},
    {id:'demo_ob2', label:'50 000 € en bourse', source:'pea', cible:50000, echeance:ymIlYA(-36), compteId:'', montantManuel:0},
    {id:'demo_ob3', label:'Patrimoine net de 300 000 €', source:'patrimoine', cible:300000, echeance:ymIlYA(-48), compteId:'', montantManuel:0},
  ];
  state.projets = [
    {id:'demo_pr1', label:'Vacances d\'été', compteId:CC, cible:1600, echeance:ymIlYA(-6), mensuel:150, debut:ymIlYA(3), statut:'en_cours',
      mouvements:[{id:'demo_pm1', date:le(1,12), montant:200, note:'Prime'}].filter(m=>m.date<=auj)},
    {id:'demo_pr2', label:'Vélo électrique', compteId:CC, cible:900, echeance:ymIlYA(-10), mensuel:60, debut:ymIlYA(2), mouvements:[], statut:'en_cours'},
  ];
  state.reglesCateg = [{id:'demo_rg1', motif:'SUPERMARCHE', type:'depense', categ:'Alimentation'}, {id:'demo_rg2', motif:'STATION', type:'depense', categ:'Carburant'}];

  viderCaissePea();
  runAutoSync(); // 24 mois d'échéances, de virements d'épargne et d'amortissement
  lastSyncReport = {recurrents:[], versements:[]};
  state.comptes[0].rapprochements = [{id:'demo_rp1', date:le(1,31), solde:getSoldeCompte(CC, le(1,31))}];
  demoBudgetPlan(ymIlYA);
  demoHistoriquePatrimoine(MOIS, k=>le(k,31), (t, k)=>coursA(t.cours, tendances[t.id], k));
}

// Budget mensuel : montants alloués proches des dépenses moyennes des 3 derniers mois.
function demoBudgetPlan(ymIlYA) {
  planMemo = new Map();
  const moy = moyenne3MoisCateg(ymIlYA(0)), alloc = {};
  const ligne = (id, nom, categs, report, montant, personne) => {
    alloc['demo_b_'+id] = montant ?? Math.ceil(categs.reduce((s,c)=>s+(moy[c]||0), 0)/10)*10;
    return {id:'demo_b_'+id, nom, categs, report, ...(personne?{personne}:{})};
  };
  const groupes = [
    {id:'demo_g1', nom:'Charges fixes', lignes:[ligne('log','Logement et crédits',['Loyer / Logement'],'aucun'), ligne('ass','Assurances',['Assurance'],'aucun'),
      ligne('abo','Abonnements',['Abonnement'],'aucun'), ligne('bq','Banque et prêt auto',['Banque'],'aucun'), ligne('imp','Impôts',['Impôts'],'tout',180)]},
    {id:'demo_g2', nom:'Vie courante', lignes:[ligne('ali','Alimentation',['Alimentation'],'surplus'), ligne('tra','Transports',['Transport','Carburant'],'surplus'), ligne('san','Santé',['Santé'],'surplus',30)]},
    {id:'demo_g3', nom:'Loisirs et envies', lignes:[ligne('res','Restaurants et cafés',['Restaurant','Bar / Café'],'aucun'), ligne('loi','Loisirs',['Loisirs'],'surplus',45),
      ligne('leo','Loisirs de Léo',['Loisirs'],'surplus',20,'leo'), ligne('sho','Shopping',['Shopping'],'surplus',80), ligne('voy','Voyages',['Voyage'],'tout',170)]},
  ];
  state.budgetPlan = {groupes, alloc:{[ymIlYA(11)]:alloc}, revenus:{}, notes:{[ymIlYA(0)]:'Exemple de note : prévoir la révision de la voiture le mois prochain.'}};
  planMemo = new Map();
}

// Un point de patrimoine par fin de mois passée, recalculé à partir des mouvements de la démo.
function demoHistoriquePatrimoine(nbMois, finDeMois, coursTitre) {
  for (let k=nbMois-1; k>=1; k--) {
    const date = finDeMois(k), par = {commun:0}, p = {liquide:0, semiliquide:0, immobilier:0, physique:0, passifs:0};
    const ajoute = (classe, valeur, o) => { p[classe] += valeur; const t = titulaireDe(o); par[t] = (par[t]||0) + (classe==='passifs' ? -valeur : valeur); };
    state.comptes.forEach(c=>ajoute('liquide', soldeComptePatrimoine(c, date), c));
    state.actifs.forEach(a=>{
      if (a._immoRef) { ajoute('immobilier', a.valeur*Math.pow(1+(a.taux||0)/100, -k/12), a); return; }
      const connu = state.priceHistory.filter(x=>x.id===a.id && x.date<=date).sort((x,y)=>y.date.localeCompare(x.date))[0];
      ajoute(a.category, connu ? connu.valeur : a.valeur||0, a);
    });
    let portefeuille = 0;
    state.peaTitres.forEach(t=>{ const v = peaCalc(t, date).qty*versEur(coursTitre(t, k), t.devise); portefeuille += v; ajoute('semiliquide', v, peaPoche(t.compteId)); });
    recordPrice('__pea_portefeuille__', centimes(portefeuille), date); // courbe de valeur et performance (js/pea.js, js/performance.js)
    state.assurancesVie.forEach(c=>{
      const rj = assvRejouer(c, date);
      ajoute('semiliquide', c.supports.reduce((s,x)=>s + (x.kind==='uc' ? rj.sup[x.id].parts*(rj.sup[x.id].lastVl||0) : rj.sup[x.id].solde), 0), c);
    });
    // Capital restant dû k mois plus tôt : formule de l'amortissement remontée dans le temps
    state.passifs.forEach(c=>{ let crd = c.crd; for (let i=0; i<k; i++) crd = (crd + creditMensHorsAssurance(c))/(1 + (c.taux||0)/1200); ajoute('passifs', crd, c); });
    Object.keys(p).forEach(x=>{ p[x] = centimes(p[x]); });
    const actifs = centimes(p.liquide + p.semiliquide + p.immobilier + p.physique);
    state.patrimoineHistory.push({date, actifs, net:centimes(actifs - p.passifs), ...p,
      parTitulaire:Object.fromEntries(Object.entries(par).map(([t,v])=>[t, centimes(v)]))});
  }
}
