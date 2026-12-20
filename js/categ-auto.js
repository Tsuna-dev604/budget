// ═══════════════════════════════════════
//  CATÉGORISATION AUTOMATIQUE (import CSV) — trois niveaux, le premier qui répond gagne :
//    1. vos règles d'import (state.reglesCateg, js/import-csv.js) ;
//    2. vos habitudes : la catégorie que vous donnez le plus souvent au même commerçant dans vos opérations ;
//    3. un dictionnaire d'enseignes françaises courantes (ci-dessous).
//  Tout reste dans le navigateur : aucun libellé n'est envoyé ailleurs. Le résultat n'est qu'une proposition
//  affichée dans l'aperçu de l'import ; une ligne sans réponse sûre reste en « Autre ».
// ═══════════════════════════════════════

// [mots-clés (minuscules, sans accents, mots entiers), catégories candidates (la première qui existe chez
// vous est retenue)]. L'ordre compte : les cas particuliers (station-service d'un supermarché) passent avant.
// Les marchands trop vagues (Amazon, PayPal, virements entre particuliers) sont volontairement absents.
const CATEG_DICO_DEPENSE = [
  [['totalenergies electricite','totalenergies gaz','total direct energie','total energie gaz'], ['Loyer / Logement','Logement','Maison']],
  [['carrefour station','station u','station leclerc','e.leclerc station','leclerc carburant','intermarche station','auchan carburant',
    'total','totalenergies','esso','bp','shell','avia','dyneff','agip','eni station','carburant'], ['Carburant','Transport']],
  [['carrefour','leclerc','e.leclerc','intermarche','auchan','lidl','aldi','casino','geant casino','monoprix','monop','franprix',
    'super u','hyper u','u express','systeme u','netto','leader price','grand frais','picard','biocoop','naturalia','la vie claire',
    'cora','supermarche match','spar','vival','g20','proxi','coccinelle','carrefour market','carrefour city','carrefour express','bio c bon',
    'boulangerie','boucherie','primeur','fromagerie','marche'], ['Alimentation','Courses']],
  [['mcdonald','mc donald','mcdo','burger king','kfc','quick','subway','five guys','domino','pizza hut','deliveroo','uber eats',
    'ubereats','just eat','restaurant','brasserie','pizzeria','sushi','kebab','creperie','flunch','buffalo grill','hippopotamus',
    'courtepaille','la boucherie','o tacos','big fernand','pret a manger','paul','brioche doree','columbus cafe'], ['Restaurant']],
  [['starbucks','cafe','bar','pub','tabac','bar tabac'], ['Bar / Café']],
  [['sncf','ouigo','tgv','ter','ratp','navigo','transilien','tisseo','tcl','star rennes','keolis','transdev','blablacar','flixbus',
    'uber','bolt','heetch','g7','taxi','lime','velib','vinci autoroutes','sanef','aprr','asf','autoroute','peage','indigo','parking',
    'onepark','saemes','effia'], ['Transport']],
  [['air france','easyjet','ryanair','transavia','vueling','volotea','lufthansa','booking','airbnb','expedia','hotel','ibis',
    'novotel','campanile','b&b hotel','accor','gites de france','abritel','club med','pierre et vacances'], ['Voyage']],
  [['netflix','spotify','deezer','disney plus','disney+','canal+','canal plus','amazon prime','prime video','apple.com/bill',
    'itunes','google storage','google one','youtube premium','icloud','microsoft 365','adobe','dropbox','chatgpt','openai',
    'anthropic','claude.ai','basic fit','basic-fit','fitness park','keep cool','on air','salle de sport','sfr','free mobile',
    'freebox','free telecom','orange','sosh','bouygues','b&you','red by sfr','la poste mobile','prixtel','nrj mobile'], ['Abonnement']],
  [['edf','engie','totalenergies electricite','ekwateur','enercoop','grdf','enedis','veolia','suez','saur','eau de','loyer',
    'foncia','nexity','citya','syndic','quittance','orpi','century 21','leroy merlin','castorama','brico depot','bricomarche',
    'mr bricolage','ikea','conforama','maisons du monde'], ['Loyer / Logement','Logement','Maison']],
  [['pharmacie','pharma','doctolib','medecin','docteur','dentiste','orthodontiste','kine','kinesitherapeute','osteopathe',
    'laboratoire','labo','biologie','cabinet medical','clinique','hopital','ophtalmo','opticien','optic','krys','afflelou',
    'atol','generale d optique','audition'], ['Santé']],
  [['axa','maif','macif','matmut','maaf','gmf','mma','allianz','groupama','generali','direct assurance','l olivier','leocare',
    'lovys','luko','alan','harmonie mutuelle','mgen','malakoff','ag2r','april','swisslife','assurance','mutuelle'], ['Assurance']],
  [['dgfip','impots.gouv','impot','impots','tresor public','finances publiques','taxe fonciere','taxe habitation','amende','antai'],
    ['Impôts','Impôts et taxes','Impots','Taxes']],
  [['frais bancaires','cotisation carte','commission intervention','agios','frais tenue de compte','cotis','offre groupee',
    'frais de tenue','interets debiteurs'], ['Banque']],
  [['fnac','darty','boulanger','cultura','decathlon','go sport','intersport','zara','h&m','hm','uniqlo','primark','kiabi',
    'celio','jules','etam','sephora','nocibe','marionnaud','zalando','vinted','shein','temu','aliexpress','action','gifi',
    'la foir fouille','galeries lafayette','printemps','fnac darty','cdiscount','ldlc','apple store','micromania'],
    ['Shopping']],
  [['cinema','ugc','pathe','gaumont','mk2','cgr','kinepolis','steam','playstation','psn','xbox','nintendo','epic games',
    'ticketmaster','fnac spectacles','see tickets','billetreduc','musee','bowling','escape game','parc asterix','disneyland',
    'futuroscope','piscine'], ['Loisirs']],
  [['pressing','laverie','blanchisserie'], ['Pressing']],
];
const CATEG_DICO_REVENU = [
  [['salaire','paie','remuneration','traitement'], ['Salaire']],
  [['dividende','dividendes','coupon'], ['Dividendes']],
  [['cpam','ameli','assurance maladie','mutuelle','remboursement','rembt','remb','avoir','dgfip','impots.gouv','tresor public',
    'harmonie mutuelle','mgen','alan'], ['Remboursement']],
  [['caf','allocations familiales','france travail','pole emploi','apl'], ['Aides','Allocations','Prestations sociales']],
  [['loyer','quittance'], ['Loyers perçus']],
  [['prime','interessement','participation'], ['Prime']],
];

// Mots-clés précompilés : recherche par mots entiers dans le texte normalisé (« bar » ne trouve pas « barbecue »).
const categDicoRegex = liste => liste.map(([mots, cats])=>({
  re: new RegExp(`(?:^|[^a-z0-9])(?:${mots.map(m=>m.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')})(?=$|[^a-z0-9])`),
  cats,
}));
const CATEG_DICO_RE = {depense: categDicoRegex(CATEG_DICO_DEPENSE), revenu: categDicoRegex(CATEG_DICO_REVENU)};

// Catégorie de l'utilisateur correspondant à un nom candidat (casse et accents ignorés), ou null.
function categExistante(type, noms) {
  const list = (type==='depense' ? CATEG_DEPENSE : CATEG_REVENU).filter(c=>c!==CATEG_REPLI);
  for (const n of noms) { const c = list.find(x=>normTxt(x)===normTxt(n)); if (c) return c; }
  return null;
}
function categDico(texte, type) {
  const n = ' ' + normTxt(texte).replace(/[*'’]/g, ' ') + ' ';
  for (const e of CATEG_DICO_RE[type] || []) if (e.re.test(n)) { const c = categExistante(type, e.cats); if (c) return c; }
  return null;
}

// Clé « commerçant » d'une opération : créancier SEPA ou premiers mots distinctifs (csvSuggestMotif).
const categCle = (label, detail) => normTxt(csvSuggestMotif(label, detail));

// Habitudes : clé|type → {catégorie: nombre}, sur les opérations déjà classées (hors « Autre »,
// virements et opérations générées automatiquement, dont la catégorie ne vient pas d'un choix).
function categIndexHistorique() {
  const idx = new Map();
  (state.budget||[]).forEach(b=>{
    if (!b.categ || b.categ===CATEG_REPLI || b.type==='virement' || b._recId || b._creditId || b._versementActif || b._peaAchatId || b._avMvtId) return;
    const cle = categCle(b.label, b.detail);
    if (cle.length < 2) return;
    const k = `${b.type}|${cle}`;
    const m = idx.get(k) || {};
    m[b.categ] = (m[b.categ]||0) + 1;
    idx.set(k, m);
  });
  return idx;
}
// Catégorie majoritaire si elle est nette (au moins 60 % des opérations de ce commerçant).
function categHistorique(label, detail, type, idx) {
  const m = idx.get(`${type}|${categCle(label, detail)}`);
  if (!m) return null;
  const list = type==='depense' ? CATEG_DEPENSE : CATEG_REVENU;
  const tri = Object.entries(m).filter(([c])=>list.includes(c)).sort((a,b)=>b[1]-a[1]);
  if (!tri.length) return null;
  const total = tri.reduce((s,[,n])=>s+n, 0);
  return tri[0][1] / total >= 0.6 ? tri[0][0] : null;
}

// {categ, source: 'regle' | 'habitude' | 'dico' | null}
function categSuggeree(label, detail, type, idx) {
  const texte = `${label} ${detail||''}`;
  const n = normTxt(texte);
  const list = type==='depense' ? CATEG_DEPENSE : CATEG_REVENU;
  const r = (state.reglesCateg||[]).find(x=>x.type===type && normTxt(x.motif) && n.includes(normTxt(x.motif)));
  if (r && list.includes(r.categ)) return {categ:r.categ, source:'regle'};
  const h = idx && categHistorique(label, detail, type, idx);
  if (h) return {categ:h, source:'habitude'};
  const d = categDico(texte, type);
  if (d) return {categ:d, source:'dico'};
  return {categ:CATEG_REPLI, source:null};
}
const CATEG_SOURCE_LIBELLE = {
  regle:    ['règle', 'Classée par une de vos règles d\'import'],
  habitude: ['habitude', 'Catégorie que vous donnez le plus souvent à ce commerçant'],
  dico:     ['suggestion', 'Enseigne reconnue : catégorie proposée, à vérifier'],
};
