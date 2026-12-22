// ═══════════════════════════════════════
//  Export / import JSON local (sauvegarde de secours) — avec contrôle d'intégrité
//
//  Format d'export (enveloppe versionnée) :
//    { app, schemaVersion, exportedAt, counts, checksum:{algo, value}, data }
//  - `data` est une copie de l'état SANS la clé API (un secret n'a pas à vivre dans un fichier de sauvegarde) ;
//  - `checksum` est l'empreinte SHA-256 du JSON canonique (clés triées) de `data` : elle détecte un fichier
//    tronqué, corrompu ou modifié à la main, indépendamment de la mise en forme du fichier.
//
//  Import (jamais destructif par surprise) :
//    1. taille et JSON valides ; 2. version du schéma connue ; 3. empreinte vérifiée ;
//    4. validation structurelle de chaque collection ; 5. résumé + confirmation ;
//    6. sauvegarde automatique de l'état actuel (téléchargée) AVANT remplacement.
//  Les anciens exports (état brut, sans enveloppe) restent importables, avec un avertissement.
// ═══════════════════════════════════════
const EXPORT_APP_ID = 'budget-patrimoine';
const STATE_SCHEMA_VERSION = 1;
const IMPORT_MAX_BYTES = 20*1024*1024;

// Les identifiants sont insérés dans des attributs data-onclick="f('ID')" (lus par js/actions.js) : un guillemet
// ou une apostrophe y ajouterait un appel à une autre fonction de l'application (esc() ne protège pas dans ce
// contexte, le navigateur décode l'HTML avant). Ce contrôle s'applique aussi aux données chargées en ligne (js/auth.js).
// uid() ne produit que [a-z0-9] ; les ids de démonstration ou dérivés (…_a, rec_…) n'utilisent que _ . -.
const ID_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

// Champs obligatoires par collection ('?' = facultatif mais, s'il est présent, du bon type).
// Volontairement minimal : on vérifie la forme dont dépend le code, pas le moindre détail métier.
const STATE_SCHEMA = {
  budget:            {id:'id', date:'date', montant:'number', type:['revenu','depense','virement'], rembourse:'string?', detail:'string?',
                      actifSrcId:'id?', actifDestId:'id?', peaSrcId:'id?', peaDestId:'id?', partageJoint:'id?', regulJoint:'id?'},
  actifs:            {id:'id', label:'string', category:['liquide','semiliquide','immobilier','physique'], valeur:'number?'},
  passifs:           {id:'id', label:'string', crd:'number'},
  recurrents:        {id:'id', montant:'number'},
  reglesCateg:       {id:'id', motif:'string'},
  immoBiens:         {id:'id', label:'string', valeur:'number'},
  locataires:        {id:'id', bienId:'string', nom:'string', entree:'string'},
  charges:           {id:'id', bienId:'string', montant:'number'},
  priceHistory:      {id:'id', date:'date', valeur:'number'},
  patrimoineHistory: {date:'date', net:'number'},
  comptes:           {id:'id', label:'string', soldeInitial:'number?'},
  peaComptes:        {id:'id', nom:'string'},
  peaTitres:         {id:'id', compteId:'string', nom:'string'},
  assurancesVie:     {id:'id', nom:'string', fraisVersementPct:'number?', dateOuverture:'date?'},
  objectifs:         {id:'id', label:'string', cible:'number'},
  projets:           {id:'id', label:'string', cible:'number'},
};

// ── Empreinte ──
function canonicalJson(v) {
  if (Array.isArray(v)) return '['+v.map(canonicalJson).join(',')+']';
  if (v && typeof v==='object') {
    return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonicalJson(v[k])).join(',')+'}';
  }
  return JSON.stringify(v);
}
// SHA-256 de secours (crypto.subtle n'existe que dans un contexte sécurisé : https, localhost…).
function sha256Fallback(bytes) {
  const primes = [];
  for (let n=2; primes.length<64; n++) if (primes.every(p=>n%p)) primes.push(n);
  const frac = x => ((x-Math.floor(x))*4294967296)>>>0;
  const K = primes.map(p=>frac(Math.cbrt(p)));
  let H = primes.slice(0,8).map(p=>frac(Math.sqrt(p)));
  const len = bytes.length, padded = new Uint8Array(((len+9+63)>>6)<<6);
  padded.set(bytes); padded[len] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length-8, Math.floor(len*8/4294967296));
  dv.setUint32(padded.length-4, (len*8)>>>0);
  const w = new Uint32Array(64), rotr = (x,n)=>(x>>>n)|(x<<(32-n));
  for (let off=0; off<padded.length; off+=64) {
    for (let i=0;i<16;i++) w[i] = dv.getUint32(off+i*4);
    for (let i=16;i<64;i++) {
      const s0 = rotr(w[i-15],7)^rotr(w[i-15],18)^(w[i-15]>>>3);
      const s1 = rotr(w[i-2],17)^rotr(w[i-2],19)^(w[i-2]>>>10);
      w[i] = (w[i-16]+s0+w[i-7]+s1)>>>0;
    }
    let [a,b,c,d,e,f,g,h] = H;
    for (let i=0;i<64;i++) {
      const t1 = (h+(rotr(e,6)^rotr(e,11)^rotr(e,25))+((e&f)^(~e&g))+K[i]+w[i])>>>0;
      const t2 = ((rotr(a,2)^rotr(a,13)^rotr(a,22))+((a&b)^(a&c)^(b&c)))>>>0;
      h=g; g=f; f=e; e=(d+t1)>>>0; d=c; c=b; b=a; a=(t1+t2)>>>0;
    }
    H = H.map((v,i)=>(v+[a,b,c,d,e,f,g,h][i])>>>0);
  }
  return H.map(v=>v.toString(16).padStart(8,'0')).join('');
}
async function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  if (globalThis.crypto && globalThis.crypto.subtle) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }
  return sha256Fallback(bytes);
}

// ── Validation structurelle ──
function validateStateShape(data) {
  const errors = [];
  if (!data || typeof data!=='object' || Array.isArray(data)) return ['Les données ne sont pas un objet.'];
  const isDate = v => typeof v==='string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(new Date(v+'T00:00:00'));
  Object.entries(STATE_SCHEMA).forEach(([coll, spec])=>{
    if (data[coll]===undefined) return; // collection absente : l'état par défaut la fournira
    if (!Array.isArray(data[coll])) { errors.push(`« ${coll} » doit être une liste.`); return; }
    data[coll].forEach((item, i)=>{
      if (errors.length>=8) return;
      if (!item || typeof item!=='object' || Array.isArray(item)) { errors.push(`${coll}[${i}] n'est pas un objet.`); return; }
      Object.entries(spec).forEach(([field, rule])=>{
        const optional = typeof rule==='string' && rule.endsWith('?');
        const kind = optional ? rule.slice(0,-1) : rule;
        const v = item[field];
        if (v===undefined || v===null) { if (!optional) errors.push(`${coll}[${i}] : champ « ${field} » manquant.`); return; }
        const ok = Array.isArray(kind) ? kind.includes(v)
          : kind==='id' ? (typeof v==='string' && ID_PATTERN.test(v))
          : kind==='string' ? typeof v==='string'
          : kind==='number' ? (typeof v==='number' && isFinite(v))
          : kind==='date' ? isDate(v) : true;
        if (!ok) errors.push(`${coll}[${i}] : champ « ${field} » invalide.`);
      });
    });
  });
  (data.peaTitres||[]).forEach((t, i)=>{
    if (errors.length>=8 || !t || t.achats===undefined) return;
    if (!Array.isArray(t.achats)) { errors.push(`peaTitres[${i}] : « achats » doit être une liste.`); return; }
    t.achats.forEach((a, j)=>{
      const ok = a && typeof a==='object' && typeof a.id==='string' && ID_PATTERN.test(a.id)
        && typeof a.quantite==='number' && isFinite(a.quantite) && typeof a.prix==='number' && isFinite(a.prix);
      if (!ok && errors.length<8) errors.push(`peaTitres[${i}].achats[${j}] invalide.`);
    });
  });
  // Ventes et dividendes (facultatifs) : mêmes exigences d'identifiant et de nombres.
  const num = v => typeof v==='number' && isFinite(v);
  (data.peaTitres||[]).forEach((t, i)=>{
    [['ventes', a=>num(a.quantite) && num(a.prix)], ['dividendes', a=>num(a.montant)]].forEach(([champ, test])=>{
      if (errors.length>=8 || !t || t[champ]===undefined) return;
      if (!Array.isArray(t[champ])) { errors.push(`peaTitres[${i}] : « ${champ} » doit être une liste.`); return; }
      t[champ].forEach((a, j)=>{
        const ok = a && typeof a==='object' && typeof a.id==='string' && ID_PATTERN.test(a.id) && test(a);
        if (!ok && errors.length<8) errors.push(`peaTitres[${i}].${champ}[${j}] invalide.`);
      });
    });
  });
  // Foyer (js/foyer.js) : membres (identifiant, prénom, rôle) et titulaire des comptes, actifs, dettes…
  if (data.foyer!==undefined && errors.length<8) {
    const f = data.foyer;
    const okRole = r => ['moi','conjoint','enfant','autre'].includes(r);
    if (!f || typeof f!=='object' || Array.isArray(f) || (f.membres!==undefined && !Array.isArray(f.membres))) errors.push('foyer : format invalide.');
    else (f.membres||[]).forEach((m, j)=>{
      const ok = m && typeof m==='object' && typeof m.id==='string' && ID_PATTERN.test(m.id) && typeof m.prenom==='string' && okRole(m.role)
        && (m.naissance===undefined || isDate(m.naissance));
      if (!ok && errors.length<8) errors.push(`foyer.membres[${j}] invalide.`);
    });
  }
  ['comptes','actifs','passifs','peaComptes','assurancesVie','immoBiens'].forEach(k=>(data[k]||[]).forEach((o, j)=>{
    if (o && o.titulaire!==undefined && !(typeof o.titulaire==='string' && ID_PATTERN.test(o.titulaire)) && errors.length<8)
      errors.push(`${k}[${j}] : titulaire invalide.`);
  }));
  // Assurance-vie (js/assurance-vie.js) : supports et mouvements, identifiants et nombres lus par les calculs.
  (data.assurancesVie||[]).forEach((c, i)=>{
    if (errors.length>=8 || !c || typeof c!=='object') return;
    const bad = quoi => { if (errors.length<8) errors.push(`assurancesVie[${i}] : ${quoi} invalide.`); };
    const okId = v => typeof v==='string' && ID_PATTERN.test(v);
    if (c.supports!==undefined && !Array.isArray(c.supports)) return bad('« supports »');
    if (c.mouvements!==undefined && !Array.isArray(c.mouvements)) return bad('« mouvements »');
    if (c.programme!==undefined) {
      const p = c.programme;
      const ok = p && typeof p==='object' && num(p.montant) && Array.isArray(p.repartition) && p.repartition.every(r=>r && okId(r.supportId) && num(r.pct))
        && (p.compteId===undefined || typeof p.compteId==='string') && (p.depuis===undefined || /^\d{4}-\d{2}$/.test(p.depuis)) && (p.dernierYm===undefined || /^\d{4}-\d{2}$/.test(p.dernierYm));
      if (!ok) return bad('« programme »');
    }
    (c.supports||[]).forEach((s, j)=>{
      const ok = s && typeof s==='object' && okId(s.id) && typeof s.nom==='string' && ['euro','uc'].includes(s.kind)
        && (s.classe===undefined || typeof s.classe==='string') && (s.vl===undefined || num(s.vl)) && (s.vlDate===undefined || isDate(s.vlDate));
      if (!ok) bad(`supports[${j}]`);
    });
    (c.mouvements||[]).forEach((m, j)=>{
      const ok = m && typeof m==='object' && okId(m.id) && isDate(m.date) && ['versement','rachat','arbitrage','interets','frais'].includes(m.type)
        && Array.isArray(m.lignes) && m.lignes.every(l=>l && okId(l.supportId) && num(l.montant) && (l.vl===undefined || num(l.vl)))
        && ['brut','frais','ps','netRecu'].every(k=>m[k]===undefined || num(m[k])) && (m.compteId===undefined || typeof m.compteId==='string');
      if (!ok) bad(`mouvements[${j}]`);
    });
  });
  // Mouvements ponctuels des projets (js/projets.js) : identifiant, date et montant valides.
  // Champs des projets lus par les calculs : mois AAAA-MM (ou vide), statut, montants, paliers de mensualité.
  const isYm = v => typeof v==='string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
  (data.projets||[]).forEach((p, i)=>{
    if (errors.length>=8 || !p || typeof p!=='object') return;
    const bad = champ => errors.push(`projets[${i}] : champ « ${champ} » invalide.`);
    if (p.debut!==undefined && !isYm(p.debut)) bad('debut');
    if (p.echeance!==undefined && p.echeance!=='' && !isYm(p.echeance)) bad('echeance');
    if (p.mensuel!==undefined && !(num(p.mensuel) && p.mensuel>=0)) bad('mensuel');
    if (p.statut!==undefined && !['en_cours','realise'].includes(p.statut)) bad('statut');
    if (p.compteId!==undefined && typeof p.compteId!=='string') bad('compteId');
    if (p.paliers!==undefined && !(Array.isArray(p.paliers) && p.paliers.every(x=>x && isYm(x.depuis) && num(x.montant) && x.montant>=0))) bad('paliers');
  });
  (data.projets||[]).forEach((p, i)=>{
    if (errors.length>=8 || !p || p.mouvements===undefined) return;
    if (!Array.isArray(p.mouvements)) { errors.push(`projets[${i}] : « mouvements » doit être une liste.`); return; }
    p.mouvements.forEach((m, j)=>{
      const ok = m && typeof m==='object' && typeof m.id==='string' && ID_PATTERN.test(m.id) && isDate(m.date) && num(m.montant);
      if (!ok && errors.length<8) errors.push(`projets[${i}].mouvements[${j}] invalide.`);
    });
  });
  // Compte joint (js/joint.js) : partenaire, part entre 0 et 1, clé, mouvements ; « versé par » des opérations.
  (data.budget||[]).forEach((b, i)=>{
    if (errors.length<8 && b && b.jointPar!==undefined && !['moi','autre','commun'].includes(b.jointPar)) errors.push(`budget[${i}] : champ « jointPar » invalide.`);
  });
  (data.comptes||[]).forEach((c, i)=>{
    if (errors.length>=8 || !c || c.joint===undefined) return;
    const j = c.joint, bad = champ => errors.push(`comptes[${i}].joint : champ « ${champ} » invalide.`);
    if (!j || typeof j!=='object' || Array.isArray(j)) { bad('joint'); return; }
    if (typeof j.partenaire!=='string' || j.partenaire.length>40) bad('partenaire');
    if (!(num(j.part) && j.part>=0 && j.part<=1)) bad('part');
    if (j.cle!==undefined && !(j.cle && typeof j.cle==='object' && !Array.isArray(j.cle) && ['egal','revenus','reste','manuel'].includes(j.cle.mode)
      && ['revMoi','revAutre','chargesMoi','chargesAutre','pourcent','budget'].every(k=>j.cle[k]===undefined || num(j.cle[k])))) bad('cle');
    if (j.mouvements!==undefined && !(Array.isArray(j.mouvements) && j.mouvements.every(m=>m && typeof m==='object' && typeof m.id==='string' && ID_PATTERN.test(m.id)
      && isDate(m.date) && num(m.montant) && m.montant>=0 && ['avance','regul_recu','regul_verse'].includes(m.type)
      && (m.label===undefined || typeof m.label==='string') && (m.categ===undefined || typeof m.categ==='string')))) bad('mouvements');
  });
  (data.peaComptes||[]).forEach((c, i)=>{
    if (c && c.dateOuverture!==undefined && !(typeof c.dateOuverture==='string' && /^\d{4}-\d{2}-\d{2}$/.test(c.dateOuverture))) errors.push(`peaComptes[${i}] : « dateOuverture » invalide.`);
  });
  // Devises : taux figés (€ pour 1 unité) et cibles d'allocation, facultatifs mais numériques s'ils sont présents.
  (data.peaTitres||[]).forEach((t, i)=>{
    if (errors.length>=8 || !t) return;
    if (t.cible!==undefined && !(num(t.cible) && t.cible>=0 && t.cible<=100)) errors.push(`peaTitres[${i}] : « cible » invalide.`);
    if (t.geoChoix!==undefined && !(typeof t.geoChoix==='string' && /^(idx:[a-z_]+|pays:[A-Z]{2})?$/.test(t.geoChoix))) errors.push(`peaTitres[${i}] : « geoChoix » invalide.`);
    ['achats','ventes'].forEach(champ=>(Array.isArray(t[champ])?t[champ]:[]).forEach((a, j)=>{
      if (a && a.change!==undefined && !(num(a.change) && a.change>0) && errors.length<8) errors.push(`peaTitres[${i}].${champ}[${j}] : taux de change invalide.`);
    }));
  });
  if (data.settings && data.settings.fx!==undefined) {
    const fx = data.settings.fx;
    const okFx = fx && typeof fx==='object' && !Array.isArray(fx)
      && Object.values(fx).every(r=>r && typeof r==='object' && num(r.eur) && r.eur>0);
    if (!okFx) errors.push('« settings.fx » (taux de change) invalide.');
  }
  // Budget (plan mensuel) : groupes → lignes, montants numériques par mois.
  if (data.budgetPlan!==undefined && data.budgetPlan!==null) {
    const bp = data.budgetPlan, ymOk = k => /^\d{4}-\d{2}$/.test(k);
    const okLigne = l => l && typeof l==='object' && typeof l.id==='string' && ID_PATTERN.test(l.id) && typeof l.nom==='string'
      && Array.isArray(l.categs) && l.categs.every(c=>typeof c==='string') && (l.report===undefined || ['aucun','surplus','tout'].includes(l.report));
    const okMois = o => o===undefined || (o && typeof o==='object' && !Array.isArray(o) && Object.entries(o).every(([k,v])=>ymOk(k) && v!==null));
    const ok = bp && typeof bp==='object' && Array.isArray(bp.groupes)
      && bp.groupes.every(g=>g && typeof g.id==='string' && ID_PATTERN.test(g.id) && typeof g.nom==='string' && Array.isArray(g.lignes) && g.lignes.every(okLigne))
      && okMois(bp.alloc) && Object.values(bp.alloc||{}).every(m=>m && typeof m==='object' && Object.values(m).every(num))
      && okMois(bp.revenus) && Object.values(bp.revenus||{}).every(num)
      && okMois(bp.notes) && Object.values(bp.notes||{}).every(v=>typeof v==='string');
    if (!ok) errors.push('« budgetPlan » (budget mensuel) invalide.');
  }
  if (data.budgetPrevisionnel!==undefined) {
    const bp = data.budgetPrevisionnel;
    if (!bp || typeof bp!=='object' || Array.isArray(bp) || Object.values(bp).some(v=>typeof v!=='number'||!isFinite(v))) {
      errors.push('« budgetPrevisionnel » invalide.');
    }
  }
  // Catégories personnalisées : {depense:[{nom, couleur, desc}], revenu:[…]} ou null (catégories par défaut).
  if (data.categories!==undefined && data.categories!==null) {
    const c = data.categories, okCat = x => x && typeof x==='object' && typeof x.nom==='string' && x.nom.trim().length>0 && x.nom.length<=40
      && (x.couleur===undefined || /^#[0-9a-f]{6}$/i.test(x.couleur)) && (x.desc===undefined || typeof x.desc==='string');
    if (typeof c!=='object' || Array.isArray(c) || ['depense','revenu'].some(t=>c[t]!==undefined && (!Array.isArray(c[t]) || !c[t].every(okCat)))) {
      errors.push('« categories » invalide.');
    }
  }
  // Rapprochements bancaires (facultatifs) : [{id, date, solde}] par compte.
  (data.comptes||[]).forEach((c, i)=>{
    if (errors.length>=8 || !c || c.rapprochements===undefined) return;
    const ok = Array.isArray(c.rapprochements) && c.rapprochements.every(r=>r && typeof r.id==='string' && ID_PATTERN.test(r.id)
      && typeof r.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) && num(r.solde));
    if (!ok) errors.push(`comptes[${i}] : « rapprochements » invalide.`);
  });
  if (data.settings!==undefined && (!data.settings || typeof data.settings!=='object' || Array.isArray(data.settings))) errors.push('« settings » invalide.');
  if (data.salaire!==undefined && data.salaire!==null && (typeof data.salaire!=='object' || Array.isArray(data.salaire))) errors.push('« salaire » invalide.');
  return errors.slice(0,8);
}

// Ne garde que les clés connues de l'état (une clé inattendue du fichier n'entre jamais dans l'application).
function pickKnownState(data) {
  const base = getDefaultState(), out = {};
  Object.keys(base).forEach(k=>{ out[k] = data[k]!==undefined ? data[k] : base[k]; });
  return out;
}

// ── Export ──
async function buildExportEnvelope() {
  const data = JSON.parse(JSON.stringify(state));            // copie profonde, sans undefined/NaN
  if (data.settings) data.settings.apiKeyAlpha = '';         // le secret ne quitte pas l'application
  const counts = {};
  ['budget','actifs','passifs','comptes','immoBiens','peaTitres','assurancesVie','objectifs','projets'].forEach(k=>{ counts[k] = (data[k]||[]).length; });
  return {
    app: EXPORT_APP_ID,
    schemaVersion: STATE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    counts,
    checksum: {algo:'SHA-256', value: await sha256Hex(canonicalJson(data))},
    data
  };
}
function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj,null,2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 1000);
}
async function exportData() {
  try {
    const envelope = await buildExportEnvelope();
    downloadJson(envelope, `budget-patrimoine-${modeDemo ? 'DEMO-' : ''}${today()}.json`);
    if (!modeDemo) try { localStorage.setItem('lastExportAt', envelope.exportedAt); } catch {}
    updateLastExportInfo();
    notify('Données exportées (empreinte '+envelope.checksum.value.slice(0,8)+'…)');
  } catch (e) {
    console.error(e);
    notify('Échec de l\'export', true);
  }
}
function updateLastExportInfo() {
  const el = document.getElementById('lastExportInfo');
  if (!el) return;
  let iso = null;
  try { iso = localStorage.getItem('lastExportAt'); } catch {}
  el.textContent = iso ? 'Dernier export sur cet appareil : '+new Date(iso).toLocaleString('fr-FR') : 'Aucun export effectué sur cet appareil.';
}

// ── Import ──
function importData(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  if (file.size > IMPORT_MAX_BYTES) { notify('Fichier trop volumineux (20 Mo maximum)', true); return; }
  const reader = new FileReader();
  reader.onload = e => { importFromText(String(e.target.result)).catch(err=>{ console.error(err); notify('Erreur lors de l\'import', true); }); };
  reader.onerror = () => notify('Erreur lecture fichier', true);
  reader.readAsText(file);
}


async function importFromText(text) {
  let parsed;

  try {
    parsed = JSON.parse(text);
  } catch {
    notify('Fichier illisible : ce n’est pas du JSON valide', true);
    return;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    notify('Format invalide', true);
    return;
  }

  let data, verified = false;

  // Format avec enveloppe versionnée
  if (parsed.app === EXPORT_APP_ID && parsed.data) {

    if (typeof parsed.schemaVersion !== 'number' ||
        parsed.schemaVersion > STATE_SCHEMA_VERSION) {
      notify('Ce fichier vient d’une version plus récente de l’application : mettez-la à jour avant d’importer', true);
      return;
    }

    // SHA-256 facultatif : ne bloque jamais l'import
    if (parsed.checksum && typeof parsed.checksum.value === 'string') {
      try {
        const attendu = parsed.checksum.value.toLowerCase();
        const calcule = await sha256Hex(canonicalJson(parsed.data));

        verified = attendu === calcule;

        if (!verified) {
          console.warn('SHA-256 différent : import autorisé.');
        }
      } catch (e) {
        console.warn('Vérification SHA-256 impossible : import autorisé.', e);
      }
    }

    data = parsed.data;

  } else if (Array.isArray(parsed.budget)) {

    // Ancien format brut
    data = parsed;

  } else {
    notify('Format invalide : ce fichier n’est pas une sauvegarde de l’application', true);
    return;
  }

  // Validation structurelle conservée
  const errors = validateStateShape(data);

  if (errors.length) {
    console.error('Import refusé :', errors);
    notify('Fichier invalide : ' + errors[0] +
      (errors.length > 1 ? ` (+${errors.length - 1} autre(s), voir la console)` : ''), true);
    return;
  }

  const n = k => (data[k] || []).length;
  const cur = k => (state[k] || []).length;

  const resume = `${n('budget')} opération(s), ${n('actifs')} actif(s), ${n('passifs')} passif(s), ${n('comptes')} compte(s), ${n('immoBiens')} bien(s), ${n('peaTitres')} position(s)`;

  const msg = `Importer cette sauvegarde ?\n\n${resume}\n${verified
    ? 'Intégrité vérifiée (SHA-256).'
    : 'Attention : empreinte absente ou différente, import autorisé.'}\n\n`
    + `Cela REMPLACE vos données actuelles (${cur('budget')} opération(s), ${cur('actifs')} actif(s)…) et leur copie en ligne.\n`
    + `Une sauvegarde de vos données actuelles sera d'abord téléchargée.`;

  if (!confirm(msg)) {
    notify('Import annulé');
    return;
  }

  // Sauvegarde automatique avant remplacement
  try {
    downloadJson(
      await buildExportEnvelope(),
      `budget-patrimoine-AVANT-IMPORT-${today()}.json`
    );
  } catch (e) {
    console.error(e);
    if (!confirm('La sauvegarde automatique a échoué. Continuer quand même ?')) return;
  }

  // Conservation de la clé API locale
  const cleKeep = state.settings && state.settings.apiKeyAlpha;
  const next = pickKnownState(data);

  next.settings = {
    ...getDefaultState().settings,
    ...(next.settings || {}),
    apiKeyAlpha: cleKeep || (next.settings && next.settings.apiKeyAlpha) || ''
  };

  state = next;
  reprendreApresRejet(); // données en ligne refusées au chargement : celles-ci les remplacent

  runAutoSync();
  renderAll();
  notify('Données importées');
}

