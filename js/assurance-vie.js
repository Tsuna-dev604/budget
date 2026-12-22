// ═══════════════════════════════════════
//  ASSURANCE-VIE — contrats, supports (fonds euros, unités de compte), mouvements, fiscalité au rachat
//  Page Investissements › Assurance-vie.
//
//  state.assurancesVie[] = contrat {id, nom, assureur, dateOuverture?, fraisVersementPct, supports[], mouvements[]}
//    support   {id, nom, kind:'euro'|'uc', classe (UC : actions, obligations, immobilier, monetaire, diversifie, autre),
//               isin?, ticker?, vl? (valeur liquidative actuelle, UC), vlDate? (AAAA-MM-JJ), vlSource?, taux? (fonds €, info)}
//    mouvement {id, date, type, lignes:[{supportId, montant, vl?}], brut?, frais?, ps?, netRecu?, compteId?}
//      versement : brut versé (frais compris) ; frais d'entrée ; lignes = montant net investi par support
//                  (Σ lignes = brut − frais) ; compteId = compte courant débité (facultatif).
//      rachat    : lignes = montant désinvesti par support (brut du rachat = Σ lignes) ; netRecu = montant reçu
//                  après impôts prélevés à la source (facultatif) ; compteId = compte courant crédité (facultatif).
//      arbitrage : lignes signées (− désinvesti, + investi) ; frais d'arbitrage ; Σ lignes = − frais.
//      interets  : une ligne sur un fonds € = intérêts bruts crédités ; ps = prélèvements sociaux retenus.
//      frais     : lignes = frais de gestion prélevés par support.
//    Une UC compte en parts : parts = montant / VL de la ligne. Un fonds € compte en euros.
//
//  Fiscalité (règles des primes versées depuis le 27/09/2017, taux 2026) : la part de gains d'un rachat est
//  rachat × gains / valeur du contrat. Avant 8 ans : 12,8 % d'impôt ; après 8 ans : abattement annuel
//  4 600 € (9 200 € en couple), puis 7,5 % (12,8 % pour la fraction des primes au-delà de 150 000 €, tous
//  contrats confondus). Prélèvements sociaux 17,2 % sur les gains, déjà prélevés chaque année sur les
//  intérêts des fonds € (on ne les compte pas deux fois). Estimation indicative, pas un conseil fiscal.
//
//  Versements et rachats peuvent être liés à un compte courant : l'opération du Budget porte _avMvtId et
//  ne se modifie que d'ici (même principe que les achats et ventes de titres, js/pea.js).
// ═══════════════════════════════════════
const ASSV_CLASSES = {
  fonds_euro:  {label:'Fonds euros',        couleur:'#22c55e'},
  actions:     {label:'Actions',            couleur:'#5b8def'},
  obligations: {label:'Obligations',        couleur:'#a78bfa'},
  immobilier:  {label:'Immobilier (SCPI…)', couleur:'#f59e0b'},
  monetaire:   {label:'Monétaire',          couleur:'#14b8a6'},
  diversifie:  {label:'Diversifié',         couleur:'#ec4899'},
  autre:       {label:'Autre',              couleur:'#94a3b8'},
};
const ASSV_TYPES = {versement:'Versement', rachat:'Rachat', arbitrage:'Arbitrage', interets:'Intérêts (fonds €)', frais:'Frais de gestion'};
const ASSV_PS = 0.172, ASSV_IR_8ANS = 0.075, ASSV_IR = 0.128, ASSV_SEUIL_PRIMES = 150000;
const ASSV_ABATTEMENT = {seul:4600, couple:9200};
const ASSV_ORDRE = {versement:0, interets:1, arbitrage:2, frais:3, rachat:4}; // même jour : entrées avant sorties

const assvContrats = () => state.assurancesVie || (state.assurancesVie = []);
const assvContrat = id => assvContrats().find(c=>c.id===id);
const assvSupports = c => Array.isArray(c?.supports) ? c.supports : [];
const assvMouvements = c => Array.isArray(c?.mouvements) ? c.mouvements : [];
const assvClasse = s => s.kind==='euro' ? 'fonds_euro' : (ASSV_CLASSES[s.classe] ? s.classe : 'autre');
const assvFoyer = () => state.settings?.assvFoyer==='couple' ? 'couple' : 'seul';
const r2 = v => Math.round(v*100)/100;

// ── Calculs (fonctions pures, testées dans tests/assurance-vie.test.js) ──

// Début de l'horloge fiscale : date d'ouverture, sinon premier versement (estimation signalée).
function assvDebut(c) {
  if (c.dateOuverture) return {date:c.dateOuverture, estimee:false};
  const d = assvMouvements(c).filter(m=>m.type==='versement' && m.date).map(m=>m.date).sort()[0];
  return d ? {date:d, estimee:true} : null;
}
function assvHuitAns(c) {
  const debut = assvDebut(c);
  if (!debut) return null;
  const date = ajouterAns(debut.date, 8);
  return {date, atteint: date <= today(), estimee: debut.estimee, resteTexte: dureeTexte(joursEntre(today(), date))};
}

// Rejoue les mouvements jusqu'à une date (incluse). Retourne l'état de chaque support et du contrat :
//   sup[id] = {solde (€, fonds €) | parts (UC), base (net investi restant), lastVl, lastVlDate, interets}
//   primes (versées), primesRestantes (primes non encore remboursées par les rachats), rachats (bruts),
//   gainsRachetes (part de gains des rachats), psPool (gains ayant déjà supporté les PS : intérêts des fonds €),
//   parRachat[id] = {valeurAvant, gainsAvant, partGains}.
function assvRejouer(c, jusqua) {
  const sup = {};
  assvSupports(c).forEach(s=>{ sup[s.id] = {solde:0, parts:0, base:0, lastVl:null, lastVlDate:null, interets:0}; });
  const mvts = assvMouvements(c).filter(m=>m.date && (!jusqua || m.date<=jusqua))
    .sort((a,b)=>a.date.localeCompare(b.date) || (ASSV_ORDRE[a.type]??9)-(ASSV_ORDRE[b.type]??9));
  const res = {sup, primes:0, primesRestantes:0, rachats:0, netRecu:0, gainsRachetes:0, psPool:0, fraisEntree:0, fraisGestion:0,
    fraisArbitrage:0, interetsBruts:0, psPreleves:0, parRachat:{}};
  const estUc = id => assvSupports(c).find(s=>s.id===id)?.kind==='uc';
  const vlLigne = (l, st) => l.vl>0 ? l.vl : (st.lastVl || 0);
  // Valeur du contrat juste avant un mouvement : VL de ce mouvement quand elle est donnée, sinon la dernière connue.
  const valeurAvant = m => Object.entries(sup).reduce((s,[id,st])=>{
    if (!estUc(id)) return s + st.solde;
    const l = (m.lignes||[]).find(x=>x.supportId===id && x.vl>0);
    return s + st.parts * (l ? l.vl : (st.lastVl || 0));
  }, 0);
  const entrer = (l, montant) => {
    const st = sup[l.supportId]; if (!st || !(montant>0)) return;
    if (estUc(l.supportId)) { const vl = vlLigne(l, st); if (!(vl>0)) return; st.parts += montant/vl; }
    else st.solde += montant;
    st.base += montant;
  };
  // Sortie : la base (net investi) baisse au prorata (prix moyen pondéré) ; garderBase pour les frais.
  const sortir = (l, montant, garderBase) => {
    const st = sup[l.supportId]; if (!st || !(montant>0)) return;
    let part;
    if (estUc(l.supportId)) {
      const vl = vlLigne(l, st); if (!(vl>0) || st.parts<=0) return;
      const p = Math.min(st.parts, montant/vl); part = p/st.parts; st.parts -= p;
      if (st.parts < 1e-9) st.parts = 0;
    } else {
      part = st.solde>0 ? Math.min(1, montant/st.solde) : 1; st.solde -= montant;
    }
    if (!garderBase) st.base -= st.base*part;
  };
  for (const m of mvts) {
    const lignes = Array.isArray(m.lignes) ? m.lignes : [];
    lignes.forEach(l=>{ const st = sup[l.supportId]; if (st && l.vl>0) { st.lastVl = l.vl; st.lastVlDate = m.date; } });
    if (m.type==='versement') {
      res.primes += m.brut||0; res.primesRestantes += m.brut||0; res.fraisEntree += m.frais||0;
      lignes.forEach(l=>entrer(l, l.montant));
    } else if (m.type==='interets') {
      const brut = lignes.reduce((s,l)=>s+(l.montant||0),0), ps = Math.min(m.ps||0, brut);
      res.interetsBruts += brut; res.psPreleves += ps; res.psPool += brut-ps;
      // Intérêts nets crédités : ils augmentent le solde mais pas le net investi (ce sont des gains).
      lignes.forEach(l=>{ const st = sup[l.supportId]; if (st && !estUc(l.supportId)) { const net = (l.montant||0) - ps*(l.montant||0)/(brut||1); st.solde += net; st.interets += net; } });
    } else if (m.type==='arbitrage') {
      res.fraisArbitrage += m.frais||0;
      lignes.filter(l=>l.montant<0).forEach(l=>sortir(l, -l.montant));
      lignes.filter(l=>l.montant>0).forEach(l=>entrer(l, l.montant));
    } else if (m.type==='frais') {
      lignes.forEach(l=>{ res.fraisGestion += l.montant||0; sortir(l, l.montant, true); });
    } else if (m.type==='rachat') {
      const brut = lignes.reduce((s,l)=>s+(l.montant||0),0);
      const V = valeurAvant(m), G = Math.max(0, V - res.primesRestantes);
      const partGains = V>0 ? Math.min(brut, brut*G/V) : 0;
      // Les gains déjà soumis aux PS (intérêts des fonds €) sortent au même prorata.
      if (G>0) res.psPool = Math.max(0, res.psPool - partGains*Math.min(1, res.psPool/G));
      res.primesRestantes = Math.max(0, res.primesRestantes - (brut - partGains));
      res.rachats += brut; res.gainsRachetes += partGains; res.netRecu += m.netRecu>0 ? m.netRecu : brut;
      res.parRachat[m.id] = {valeurAvant:V, gainsAvant:G, partGains};
      lignes.forEach(l=>sortir(l, l.montant));
    }
  }
  return res;
}

// VL retenue pour valoriser une UC aujourd'hui : la plus récente entre celle saisie sur le support et celle du dernier mouvement.
function assvVlActuelle(s, st) {
  const mvtVl = st?.lastVl, mvtDate = st?.lastVlDate || '';
  if (s.vl>0 && (!mvtVl || (s.vlDate||'') >= mvtDate)) return {vl:s.vl, date:s.vlDate||null, source:s.vlSource||'Saisie'};
  return mvtVl ? {vl:mvtVl, date:mvtDate, source:'Dernier mouvement'} : {vl:0, date:null, source:null};
}

// Synthèse d'un contrat à ce jour.
function assvSynthese(c) {
  const rj = assvRejouer(c, today());
  const supports = assvSupports(c).map(s=>{
    const st = rj.sup[s.id];
    const vl = s.kind==='uc' ? assvVlActuelle(s, st) : null;
    const valeur = s.kind==='uc' ? st.parts*vl.vl : st.solde;
    return {s, st, vl, valeur, base:st.base, pv: valeur - st.base, classe:assvClasse(s)};
  });
  const valeur = supports.reduce((s,x)=>s+x.valeur, 0);
  const gains = valeur - rj.primesRestantes;
  // Performance : versements (−), rachats (+), valeur actuelle (+).
  const flux = assvMouvements(c).filter(m=>m.date && m.date<=today()).flatMap(m=>
    m.type==='versement' ? [{date:m.date, montant:-(m.brut||0)}]
    : m.type==='rachat' ? [{date:m.date, montant:(m.lignes||[]).reduce((s,l)=>s+(l.montant||0),0)}] : []);
  if (valeur>0) flux.push({date:today(), montant:valeur});
  flux.sort((a,b)=>a.date.localeCompare(b.date));
  const plusValue = valeur + rj.rachats - rj.primes;
  return {c, rj, supports, valeur, gains, plusValue, perfPct: rj.primes>0 ? plusValue/rj.primes*100 : null,
    tri: xirr(flux), huitAns: assvHuitAns(c), sansVl: supports.filter(x=>x.s.kind==='uc' && x.st.parts>0 && !(x.vl.vl>0))};
}

// Impôt si l'on rachetait `montant` aujourd'hui (tout le contrat par défaut).
//   abattementDispo : abattement restant pour l'année (après 8 ans) ; primesTotales : primes restantes, tous contrats.
function assvImpotRachat(syn, montant, abattementDispo, primesTotales) {
  const V = syn.valeur, G = Math.max(0, syn.gains);
  const R = Math.min(montant ?? V, V);
  if (!(V>0) || !(R>0)) return {rachat:0, partGains:0, ir:0, ps:0, total:0, abattement:0, net:0, taux75:0};
  const partGains = R*G/V;
  const psBase = Math.max(0, partGains - (G>0 ? syn.rj.psPool*Math.min(1, partGains/G) : 0));
  const ps = psBase*ASSV_PS;
  let ir = 0, abattement = 0, taux75 = 0;
  if (syn.huitAns?.atteint) {
    abattement = Math.min(partGains, Math.max(0, abattementDispo||0));
    const base = partGains - abattement;
    taux75 = primesTotales>ASSV_SEUIL_PRIMES ? ASSV_SEUIL_PRIMES/primesTotales : 1; // fraction des gains à 7,5 %
    ir = base*(taux75*ASSV_IR_8ANS + (1-taux75)*ASSV_IR);
  } else {
    ir = partGains*ASSV_IR;
  }
  return {rachat:R, partGains, psBase, ir, ps, total:ir+ps, abattement, net:R-ir-ps, taux75};
}

// Totaux pour le patrimoine (js/patrimoine.js) et la barre latérale.
function getTotalAssuranceVie() {
  return assvContrats().reduce((s,c)=>s + assvSynthese(c).valeur, 0);
}
const assvValeurContrat = id => { const c = assvContrat(id); return c ? assvSynthese(c).valeur : 0; };
function assvPrimesTotales() { return assvContrats().reduce((s,c)=>s + assvRejouer(c, today()).primesRestantes, 0); }

// Répartition par classe (un contrat, ou tous). Retourne [{cle, label, couleur, valeur, pct}], triée.
function assvRepartition(syns) {
  const map = {};
  syns.forEach(sy=>sy.supports.forEach(x=>{ if (x.valeur>0.005) map[x.classe] = (map[x.classe]||0) + x.valeur; }));
  const total = Object.values(map).reduce((s,v)=>s+v, 0);
  return Object.entries(map).map(([cle, valeur])=>({cle, label:ASSV_CLASSES[cle].label, couleur:ASSV_CLASSES[cle].couleur, valeur, pct: total ? valeur/total*100 : 0}))
    .sort((a,b)=>b.valeur-a.valeur);
}

// ── Liens avec les comptes courants (Budget) ──
const assvOpLiee = id => state.budget.find(b=>b._avMvtId===id);
function assvSyncBudget(c, m) {
  const existante = assvOpLiee(m.id);
  const lie = (m.type==='versement' || m.type==='rachat') && m.compteId && state.comptes.some(x=>x.id===m.compteId);
  if (!lie) { if (existante) state.budget = state.budget.filter(b=>b!==existante); return; }
  const data = m.type==='versement'
    ? {label:`Versement ${c.nom}`, categ:'Assurance-vie', montant:r2(m.brut||0), type:'virement', date:m.date, compteId:m.compteId, compteDestId:null}
    : {label:`Rachat ${c.nom}`, categ:'Assurance-vie', montant:r2(m.netRecu>0 ? m.netRecu : (m.lignes||[]).reduce((s,l)=>s+(l.montant||0),0)),
       type:'virement', date:m.date, compteId:null, compteDestId:m.compteId};
  if (existante) Object.assign(existante, data, {_avMvtId:m.id}); else state.budget.push({id:uid(), ...data, _avMvtId:m.id});
}
// Contrat supprimé : les opérations passées sur les comptes restent (l'argent a bien circulé), déliées.
function assvDelier(c) {
  const ids = new Set(assvMouvements(c).map(m=>m.id));
  state.budget.forEach(b=>{ if (ids.has(b._avMvtId)) delete b._avMvtId; });
}

// ═══════════════════════════════════════
//  CONTRATS
// ═══════════════════════════════════════
function openAssvContrat(id) {
  const c = id ? assvContrat(id) : null;
  document.getElementById('assvContratTitle').textContent = c ? 'Modifier le contrat' : 'Nouveau contrat d\'assurance-vie';
  document.getElementById('acEditId').value = c?.id || '';
  document.getElementById('acNom').value = c?.nom || '';
  document.getElementById('acAssureur').value = c?.assureur || '';
  document.getElementById('acOuverture').value = c?.dateOuverture || '';
  document.getElementById('acFraisVersement').value = c ? (c.fraisVersementPct||0) : '0';
  foyerChamp('acTitulaire', c?.titulaire);
  document.getElementById('acDeleteBtn').style.display = c ? 'inline-block' : 'none';
  openModal('modalAssvContrat');
}
function saveAssvContrat() {
  const id = document.getElementById('acEditId').value;
  const nom = document.getElementById('acNom').value.trim();
  const assureur = document.getElementById('acAssureur').value.trim();
  const dateOuverture = document.getElementById('acOuverture').value;
  const fraisVersementPct = Math.max(0, parseFloat(document.getElementById('acFraisVersement').value)||0);
  if (!nom) { notify('Nom du contrat requis', true); return; }
  if (dateOuverture && dateOuverture > today()) { notify('La date d\'ouverture ne peut pas être dans le futur', true); return; }
  if (fraisVersementPct >= 100) { notify('Frais sur versement invalides', true); return; }
  let c = id ? assvContrat(id) : null;
  if (c) Object.assign(c, {nom, assureur, fraisVersementPct});
  else { c = {id:uid(), nom, assureur, fraisVersementPct, supports:[], mouvements:[]}; assvContrats().push(c); }
  if (dateOuverture) c.dateOuverture = dateOuverture; else delete c.dateOuverture;
  foyerAppliquer(c, 'acTitulaire');
  closeModal('modalAssvContrat');
  notify(id ? 'Contrat modifié' : 'Contrat ajouté — ajoutez maintenant ses supports');
  renderAll();
  if (!id) openAssvSupport(c.id);
}
function deleteAssvContrat(idParam) {
  const id = idParam || document.getElementById('acEditId').value;
  const c = assvContrat(id);
  if (!c || !confirm(`Supprimer le contrat « ${c.nom} », ses supports et tous ses mouvements ?\n\nLes versements et rachats déjà passés sur vos comptes restent dans les Opérations.`)) return;
  assvDelier(c);
  state.assurancesVie = assvContrats().filter(x=>x.id!==id);
  closeModal('modalAssvContrat');
  notify('Contrat supprimé');
  renderAll();
}

// ═══════════════════════════════════════
//  SUPPORTS
// ═══════════════════════════════════════
function openAssvSupport(contratId, supportId) {
  const c = assvContrat(contratId);
  if (!c) return;
  const s = supportId ? assvSupports(c).find(x=>x.id===supportId) : null;
  document.getElementById('assvSupportTitle').textContent = s ? 'Modifier le support' : `Nouveau support — ${c.nom}`;
  document.getElementById('asContratId').value = c.id;
  document.getElementById('asEditId').value = s?.id || '';
  document.getElementById('asKind').value = s?.kind || (assvSupports(c).some(x=>x.kind==='euro') ? 'uc' : 'euro');
  document.getElementById('asNom').value = s?.nom || '';
  document.getElementById('asClasse').value = s?.classe || 'actions';
  document.getElementById('asIsin').value = s?.isin || '';
  document.getElementById('asTicker').value = s?.ticker || '';
  document.getElementById('asVl').value = s?.vl>0 ? s.vl : '';
  document.getElementById('asVlDate').value = s?.vlDate || today();
  document.getElementById('asTaux').value = s?.taux ?? '';
  document.getElementById('asDeleteBtn').style.display = s ? 'inline-block' : 'none';
  assvSupportKindChange();
  openModal('modalAssvSupport');
}
function assvSupportKindChange() {
  const uc = document.getElementById('asKind').value==='uc';
  document.querySelectorAll('#modalAssvSupport .as-uc').forEach(el=>{ el.style.display = uc ? '' : 'none'; });
  document.querySelectorAll('#modalAssvSupport .as-euro').forEach(el=>{ el.style.display = uc ? 'none' : ''; });
  const nom = document.getElementById('asNom');
  if (!uc && !nom.value) nom.value = 'Fonds euros';
}
function saveAssvSupport() {
  const c = assvContrat(document.getElementById('asContratId').value);
  if (!c) return;
  const id = document.getElementById('asEditId').value;
  const kind = document.getElementById('asKind').value==='uc' ? 'uc' : 'euro';
  const nom = document.getElementById('asNom').value.trim();
  if (!nom) { notify('Nom du support requis', true); return; }
  const data = {nom, kind};
  if (kind==='uc') {
    data.classe = ASSV_CLASSES[document.getElementById('asClasse').value] ? document.getElementById('asClasse').value : 'autre';
    data.isin = document.getElementById('asIsin').value.trim().toUpperCase();
    data.ticker = document.getElementById('asTicker').value.trim().toUpperCase();
    const vl = parseFloat(document.getElementById('asVl').value);
    const vlDate = document.getElementById('asVlDate').value || today();
    if (vlDate > today()) { notify('La date de la valeur liquidative ne peut pas être dans le futur', true); return; }
    if (vl>0) { data.vl = vl; data.vlDate = vlDate; }
  } else {
    const taux = parseFloat(document.getElementById('asTaux').value);
    if (isFinite(taux)) data.taux = taux;
  }
  if (!Array.isArray(c.supports)) c.supports = [];
  const s = id ? c.supports.find(x=>x.id===id) : null;
  if (s) {
    if (s.kind!==kind && assvMouvements(c).some(m=>(m.lignes||[]).some(l=>l.supportId===s.id))) {
      notify('Ce support a déjà des mouvements : son type (fonds € / UC) ne peut plus changer', true); return;
    }
    const vlSaisie = data.vl!==undefined && (data.vl!==s.vl || data.vlDate!==s.vlDate);
    ['classe','isin','ticker','vl','vlDate','taux'].forEach(k=>delete s[k]);
    Object.assign(s, data);
    if (data.vl!==undefined) s.vlSource = vlSaisie ? 'Saisie manuelle' : (s.vlSource || 'Saisie manuelle');
    else delete s.vlSource;
  } else {
    c.supports.push({id:uid(), ...data, ...(data.vl!==undefined ? {vlSource:'Saisie manuelle'} : {})});
  }
  closeModal('modalAssvSupport');
  notify(id ? 'Support modifié' : 'Support ajouté');
  renderAll();
}
function deleteAssvSupport() {
  const c = assvContrat(document.getElementById('asContratId').value);
  const id = document.getElementById('asEditId').value;
  if (!c || !id) return;
  if (assvMouvements(c).some(m=>(m.lignes||[]).some(l=>l.supportId===id))) {
    notify('Ce support a des mouvements : supprimez-les d\'abord (ou arbitrez son encours vers un autre support)', true); return;
  }
  if (!confirm('Supprimer ce support ?')) return;
  c.supports = assvSupports(c).filter(s=>s.id!==id);
  closeModal('modalAssvSupport');
  renderAll();
}
async function assvRafraichirVl(contratId, supportId) {
  const s = assvSupports(assvContrat(contratId)).find(x=>x.id===supportId);
  if (!s) return;
  if (!s.ticker) { notify('Aucun ticker pour ce support : saisissez la valeur liquidative à la main (crayon)', true); return; }
  try {
    const r = await fetchStockPrice(s.ticker, 'EUR');
    Object.assign(s, {vl:r.price, vlDate:r.date || today(), vlSource:`Alpha Vantage (${r.symbole}${r.cached?', cache':''})`});
    notify(`${s.nom} : ${fmt(r.price)} (séance du ${fmtDateFr(s.vlDate)})`);
    renderAll();
  } catch (e) { notify(messageErreurCours(e, s.ticker, 'EUR'), true); }
}

// ═══════════════════════════════════════
//  MOUVEMENTS
// ═══════════════════════════════════════
let assvMvtCtx = null; // {contratId, mvtId}
function openAssvMvt(contratId, type, mvtId) {
  const c = assvContrat(contratId);
  if (!c) return;
  if (!assvSupports(c).length) { notify('Ajoutez d\'abord un support (fonds euros ou unité de compte) à ce contrat', true); openAssvSupport(c.id); return; }
  const m = mvtId ? assvMouvements(c).find(x=>x.id===mvtId) : null;
  assvMvtCtx = {contratId:c.id, mvtId:m?.id || null};
  document.getElementById('amType').value = m?.type || type || 'versement';
  document.getElementById('amType').disabled = !!m;
  document.getElementById('amDate').value = m?.date || today();
  document.getElementById('amBrut').value = m?.brut ?? '';
  document.getElementById('amFrais').value = m?.frais ?? '';
  document.getElementById('amFrais').dataset.saisi = m ? '1' : '';
  document.getElementById('amFrais2').value = m?.type==='arbitrage' ? (m.frais ?? '') : '';
  document.getElementById('amPs').value = m?.ps ?? '';
  document.getElementById('amNetRecu').value = m?.netRecu ?? '';
  document.getElementById('amCompte').innerHTML = '<option value="">— Aucun compte suivi ici —</option>'
    + state.comptes.map(x=>`<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
  document.getElementById('amCompte').value = m?.compteId || '';
  document.getElementById('amDeleteBtn').style.display = m ? 'inline-block' : 'none';
  assvMvtRenderLignes(m);
  assvMvtTypeChange(true);
  openModal('modalAssvMvt');
}
// Lignes du formulaire : une par support (fonds € seuls pour les intérêts).
function assvMvtRenderLignes(m) {
  const c = assvContrat(assvMvtCtx.contratId);
  const type = m?.type || document.getElementById('amType').value;
  const rj = assvRejouer(c, today());
  const arb = type==='arbitrage';
  const supports = assvSupports(c).filter(s=>type!=='interets' || s.kind==='euro');
  const ligne = s => (m?.lignes||[]).find(l=>l.supportId===s.id);
  document.getElementById('amLignes').innerHTML = supports.length ? `<table class="assv-lignes">
    <thead><tr><th>Support</th>${arb?'<th class="num">Désinvesti (€)</th><th class="num">Investi (€)</th>':'<th class="num">Montant (€)</th>'}<th class="num">VL (UC)</th></tr></thead>
    <tbody>${supports.map(s=>{
      const l = ligne(s), st = rj.sup[s.id];
      const vl = l?.vl ?? (s.kind==='uc' ? (assvVlActuelle(s, st).vl || '') : '');
      const val = s.kind==='uc' ? st.parts*(assvVlActuelle(s, st).vl||0) : st.solde;
      const montant = v => v>0 ? r2(v) : '';
      return `<tr data-support="${esc(s.id)}">
        <td>${esc(s.nom)}<div class="assv-sub">${s.kind==='uc'?esc(ASSV_CLASSES[assvClasse(s)].label):'Fonds euros'} · encours ${fmt(val)}</div></td>
        ${arb ? `<td class="num"><input type="number" step="0.01" min="0" class="am-out" value="${l && l.montant<0 ? montant(-l.montant) : ''}"></td>
                 <td class="num"><input type="number" step="0.01" min="0" class="am-in" value="${l && l.montant>0 ? montant(l.montant) : ''}"></td>`
              : `<td class="num"><input type="number" step="0.01" min="0" class="am-montant" value="${l ? montant(l.montant) : ''}"></td>`}
        <td class="num">${s.kind==='uc' ? `<input type="number" step="0.0001" min="0" class="am-vl" value="${vl}">` : '<span class="assv-sub">—</span>'}</td>
      </tr>`;}).join('')}</tbody></table>` : '<div class="form-hint">Ce contrat n\'a pas de fonds euros.</div>';
}
function assvMvtTypeChange(init) {
  const type = document.getElementById('amType').value;
  const vis = (cls, on) => document.querySelectorAll(`#modalAssvMvt .${cls}`).forEach(el=>{ el.style.display = on ? '' : 'none'; });
  vis('am-versement', type==='versement');
  vis('am-rachat', type==='rachat');
  vis('am-interets', type==='interets');
  vis('am-frais-arb', type==='arbitrage');
  vis('am-compte', type==='versement' || type==='rachat');
  document.getElementById('amCompteLabel').textContent = type==='rachat' ? 'Crédité sur le compte' : 'Payé depuis le compte';
  document.getElementById('assvMvtTitle').textContent = (assvMvtCtx?.mvtId ? 'Modifier : ' : '') + ASSV_TYPES[type] + ' — ' + (assvContrat(assvMvtCtx?.contratId)?.nom||'');
  if (init!==true) assvMvtRenderLignes(null);
  assvMvtMaj();
}
// Lit le formulaire → {type, date, lignes, brut, frais, ps, netRecu, compteId}.
function assvMvtLire() {
  const c = assvContrat(assvMvtCtx.contratId);
  const type = document.getElementById('amType').value;
  const num = id => { const v = parseFloat(document.getElementById(id).value); return isFinite(v) ? v : 0; };
  const lignes = [...document.querySelectorAll('#amLignes tr[data-support]')].map(tr=>{
    const s = assvSupports(c).find(x=>x.id===tr.dataset.support);
    const v = sel => { const el = tr.querySelector(sel); const n = el ? parseFloat(el.value) : NaN; return isFinite(n) ? n : 0; };
    const montant = type==='arbitrage' ? r2(v('.am-in') - v('.am-out')) : r2(v('.am-montant'));
    const l = {supportId:s.id, montant};
    if (s.kind==='uc') { const vl = v('.am-vl'); if (vl>0) l.vl = vl; }
    return l;
  }).filter(l=>l.montant!==0);
  return {type, date:document.getElementById('amDate').value, lignes, brut:r2(num('amBrut')), frais:r2(num(type==='arbitrage' ? 'amFrais2' : 'amFrais')),
    ps:r2(num('amPs')), netRecu:r2(num('amNetRecu')), compteId:document.getElementById('amCompte').value || null};
}
// Contrôles et aide au remplissage, à chaque saisie.
function assvMvtMaj(el) {
  if (!assvMvtCtx) return;
  const c = assvContrat(assvMvtCtx.contratId);
  const f = assvMvtLire();
  const info = document.getElementById('amInfo');
  const fraisEl = document.getElementById('amFrais');
  if (el && el.id==='amFrais') fraisEl.dataset.saisi = '1';
  if (f.type==='versement') {
    if (fraisEl.dataset.saisi!=='1') { fraisEl.value = f.brut>0 ? r2(f.brut*(c.fraisVersementPct||0)/100) : ''; f.frais = r2(parseFloat(fraisEl.value)||0); }
    const net = r2(f.brut - f.frais), reparti = r2(f.lignes.reduce((s,l)=>s+l.montant,0));
    // Un seul support : il reçoit tout le versement net.
    const inputs = document.querySelectorAll('#amLignes .am-montant');
    if (inputs.length===1 && net>0 && (!el || el.id==='amBrut' || el.id==='amFrais')) { inputs[0].value = net; return assvMvtMaj(inputs[0]); }
    info.innerHTML = f.brut>0 ? `Net investi : <strong>${fmt(net)}</strong> · réparti : ${fmt(reparti)}${Math.abs(net-reparti)>0.01 ? ` · <span style="color:var(--red)">reste ${fmt(net-reparti)} à répartir</span>` : ' ✓'}` : '';
  } else if (f.type==='rachat') {
    const brut = r2(f.lignes.reduce((s,l)=>s+l.montant,0));
    if (brut>0) {
      const syn = assvSynthese(c), prim = assvPrimesTotales();
      const est = assvImpotRachat(syn, brut, ASSV_ABATTEMENT[assvFoyer()], prim);
      info.innerHTML = `Rachat brut : <strong>${fmt(brut)}</strong> · dont gains ≈ ${fmt(est.partGains)} · impôt estimé ≈ ${fmt(est.total)}`
        + ` (${syn.huitAns?.atteint ? 'contrat de plus de 8 ans, abattement '+fmt(est.abattement,0) : 'contrat de moins de 8 ans'}) · net ≈ ${fmt(est.net)}`;
    } else info.innerHTML = '';
  } else if (f.type==='arbitrage') {
    const out = f.lignes.filter(l=>l.montant<0).reduce((s,l)=>s-l.montant,0), inn = f.lignes.filter(l=>l.montant>0).reduce((s,l)=>s+l.montant,0);
    const ecart = r2(out - f.frais - inn);
    info.innerHTML = out>0 ? `Désinvesti ${fmt(out)} − frais ${fmt(f.frais)} = ${fmt(out-f.frais)} à réinvestir · investi ${fmt(inn)}${Math.abs(ecart)>0.01 ? ` · <span style="color:var(--red)">écart ${fmt(ecart)}</span>` : ' ✓'}` : '';
  } else if (f.type==='interets') {
    const brut = f.lignes.reduce((s,l)=>s+l.montant,0);
    info.innerHTML = brut>0 ? `Intérêts bruts ${fmt(brut)} − prélèvements sociaux ${fmt(f.ps)} = <strong>${fmt(brut-f.ps)}</strong> crédités${f.ps===0?' · pensez aux prélèvements sociaux (17,2 % des intérêts), retenus chaque année sur les fonds euros':''}` : '';
  } else info.innerHTML = '';
}
function saveAssvMvt() {
  const c = assvContrat(assvMvtCtx?.contratId);
  if (!c) return;
  const f = assvMvtLire();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) { notify('Date invalide', true); return; }
  if (f.date > today()) { notify('Un mouvement ne peut pas être daté dans le futur', true); return; }
  if (!f.lignes.length) { notify('Indiquez au moins un montant sur un support', true); return; }
  if (f.type!=='arbitrage' && f.lignes.some(l=>l.montant<0)) { notify('Montants négatifs refusés', true); return; }
  const ucSansVl = f.lignes.find(l=>assvSupports(c).find(s=>s.id===l.supportId)?.kind==='uc' && !(l.vl>0));
  if (ucSansVl) { notify('Indiquez la valeur liquidative (VL) de chaque unité de compte concernée', true); return; }
  const m = {id: assvMvtCtx.mvtId || uid(), date:f.date, type:f.type, lignes:f.lignes};
  if (f.type==='versement') {
    if (!(f.brut>0)) { notify('Montant versé requis', true); return; }
    if (f.frais<0 || f.frais>=f.brut) { notify('Frais sur versement invalides', true); return; }
    if (Math.abs(f.brut - f.frais - f.lignes.reduce((s,l)=>s+l.montant,0)) > 0.01) { notify('La répartition doit égaler le versement net de frais', true); return; }
    Object.assign(m, {brut:f.brut, frais:f.frais});
  } else if (f.type==='arbitrage') {
    if (!f.lignes.some(l=>l.montant<0) || !f.lignes.some(l=>l.montant>0)) { notify('Un arbitrage désinvestit au moins un support et en investit au moins un autre', true); return; }
    if (Math.abs(f.lignes.reduce((s,l)=>s+l.montant,0) + f.frais) > 0.01) { notify('Investi = désinvesti − frais d\'arbitrage', true); return; }
    if (f.frais>0) m.frais = f.frais;
  } else if (f.type==='interets') {
    const brut = f.lignes.reduce((s,l)=>s+l.montant,0);
    if (f.ps<0 || f.ps>brut) { notify('Prélèvements sociaux invalides', true); return; }
    if (f.ps>0) m.ps = f.ps;
  } else if (f.type==='rachat') {
    const brut = f.lignes.reduce((s,l)=>s+l.montant,0);
    if (f.netRecu<0 || f.netRecu>brut+0.01) { notify('Le montant reçu ne peut pas dépasser le rachat brut', true); return; }
    if (f.netRecu>0) m.netRecu = f.netRecu;
  }
  if ((f.type==='versement' || f.type==='rachat') && f.compteId) m.compteId = f.compteId;
  // Le contrat ne peut pas sortir plus que ce qu'il contient, à la date du mouvement comme ensuite.
  const essai = {...c, mouvements: assvMouvements(c).filter(x=>x.id!==m.id).concat(m)};
  const erreur = assvVerifierEncours(essai);
  if (erreur) { notify(erreur, true); return; }
  c.mouvements = essai.mouvements;
  assvSyncBudget(c, m);
  closeModal('modalAssvMvt');
  notify(assvMvtCtx.mvtId ? 'Mouvement modifié' : `${ASSV_TYPES[m.type]} enregistré`);
  assvMvtCtx = null;
  renderAll();
}
// Vérifie qu'aucun support ne devient négatif en rejouant les mouvements dans l'ordre. Retourne un message ou null.
function assvVerifierEncours(c) {
  const dates = [...new Set(assvMouvements(c).map(m=>m.date))].sort();
  for (const d of dates) {
    const rj = assvRejouer(c, d);
    for (const s of assvSupports(c)) {
      const st = rj.sup[s.id];
      if (s.kind==='euro' && st.solde < -0.01) return `« ${s.nom} » deviendrait négatif le ${fmtDateFr(d)} : montant supérieur à l'encours`;
    }
  }
  // UC : on ne peut pas sortir plus de parts qu'on n'en détient.
  const parts = {};
  const mvts = [...assvMouvements(c)].sort((a,b)=>a.date.localeCompare(b.date) || (ASSV_ORDRE[a.type]??9)-(ASSV_ORDRE[b.type]??9));
  for (const m of mvts) for (const l of (m.lignes||[])) {
    const s = assvSupports(c).find(x=>x.id===l.supportId);
    if (!s || s.kind!=='uc' || !(l.vl>0)) continue;
    const sens = m.type==='versement' || (m.type==='arbitrage' && l.montant>0) ? 1 : -1;
    parts[s.id] = (parts[s.id]||0) + sens*Math.abs(l.montant)/l.vl;
    if (parts[s.id] < -1e-6) return `« ${s.nom} » : le ${fmtDateFr(m.date)}, plus de parts sorties que détenues (${fmtQte(Math.abs(l.montant)/l.vl)} demandées)`;
  }
  return null;
}
function deleteAssvMvt() {
  const c = assvContrat(assvMvtCtx?.contratId);
  const id = assvMvtCtx?.mvtId;
  if (!c || !id) return;
  const op = assvOpLiee(id);
  const essai = {...c, mouvements: assvMouvements(c).filter(m=>m.id!==id)};
  const erreur = assvVerifierEncours(essai);
  if (erreur) { notify('Suppression impossible : ' + erreur.charAt(0).toLowerCase() + erreur.slice(1), true); return; }
  if (!confirm('Supprimer ce mouvement ?' + (op ? `\n\nL'opération liée de ${fmt(op.montant)} sur « ${compteLabel(op.compteId || op.compteDestId)} » sera aussi retirée.` : ''))) return;
  c.mouvements = essai.mouvements;
  if (op) state.budget = state.budget.filter(b=>b!==op);
  closeModal('modalAssvMvt');
  assvMvtCtx = null;
  renderAll();
}

// Reprise d'une assurance-vie saisie comme simple actif (Patrimoine) : un contrat avec un fonds euros crédité
// de la valeur actuelle. L'actif est retiré pour ne pas compter deux fois le même argent.
const assvActifsARepren = () => state.actifs.filter(a=>a.category==='semiliquide' && /assurance[\s-]*vie|\bav\b/i.test(a.label||''));
function assvReprendreActif(actifId) {
  const a = state.actifs.find(x=>x.id===actifId);
  if (!a) return;
  const valeur = r2(a.valeur||0);
  if (!confirm(`Créer le contrat « ${a.label} » à partir de cet actif ?\n\n`
    + `• Un support « Fonds euros » reçoit ${fmt(valeur)} (versement de reprise daté d'aujourd'hui).\n`
    + `• L'actif est retiré de Patrimoine, pour ne pas compter cet argent deux fois.`
    + (a.mensuel>0 ? `\n• Son épargne automatique (${fmt(a.mensuel)}/mois) n'est pas reprise : saisissez désormais les versements dans le contrat.` : '')
    + `\n\nEnsuite, répartissez l'encours entre vos supports réels par un arbitrage, et corrigez la date d'ouverture (horloge des 8 ans).`)) return;
  const sid = uid();
  const c = {id:uid(), nom:a.label, assureur:'', fraisVersementPct:0, supports:[{id:sid, nom:'Fonds euros', kind:'euro'}], mouvements:[]};
  if (valeur>0) c.mouvements.push({id:uid(), date:today(), type:'versement', brut:valeur, frais:0, reprise:true, lignes:[{supportId:sid, montant:valeur}]});
  assvContrats().push(c);
  state.actifs = state.actifs.filter(x=>x.id!==a.id);
  notify('Contrat créé : complétez la date d\'ouverture et les supports');
  renderAll();
  openAssvContrat(c.id);
}

// ═══════════════════════════════════════
//  RENDU — Investissements › Assurance-vie
// ═══════════════════════════════════════
let chartAssvClasses = null;
const assvOuverts = new Set(); // journaux de mouvements dépliés
const signeCouleur = v => v>=0 ? 'var(--green)' : 'var(--red)';
const signe = (v, f=fmt) => (v>=0?'+':'') + f(v);

function setAssvFoyer(v) {
  if (!state.settings) state.settings = {};
  state.settings.assvFoyer = v==='couple' ? 'couple' : 'seul';
  renderAll();
}

function renderAssuranceVie() {
  const wrap = document.getElementById('assvContent');
  if (!wrap) return;
  const contrats = assvContrats();
  const syns = contrats.map(assvSynthese);
  const valeur = syns.reduce((s,x)=>s+x.valeur, 0);
  const primes = syns.reduce((s,x)=>s+x.rj.primesRestantes, 0);
  const plusValue = syns.reduce((s,x)=>s+x.plusValue, 0), verse = syns.reduce((s,x)=>s+x.rj.primes, 0);
  const fluxTous = contrats.flatMap(c=>assvMouvements(c).filter(m=>m.date && m.date<=today()).flatMap(m=>
    m.type==='versement' ? [{date:m.date, montant:-(m.brut||0)}] : m.type==='rachat' ? [{date:m.date, montant:(m.lignes||[]).reduce((s,l)=>s+(l.montant||0),0)}] : []));
  if (valeur>0) fluxTous.push({date:today(), montant:valeur});
  const tri = xirr(fluxTous.sort((a,b)=>a.date.localeCompare(b.date)));
  // Impôt si tout était racheté aujourd'hui : un seul abattement annuel pour le foyer, contrats de plus de 8 ans d'abord.
  const primTot = assvPrimesTotales();
  let abatt = ASSV_ABATTEMENT[assvFoyer()];
  const impots = {};
  [...syns].sort((a,b)=>(b.huitAns?.atteint?1:0)-(a.huitAns?.atteint?1:0)).forEach(sy=>{
    const r = assvImpotRachat(sy, undefined, abatt, primTot); impots[sy.c.id] = r; abatt -= r.abattement;
  });
  const impotTotal = Object.values(impots).reduce((s,r)=>s+r.total, 0);
  const reprises = assvActifsARepren();

  const kpis = `<div class="kpi-grid kpi-grid-auto">
    <div class="card card-sm"><div class="card-title">Valeur des contrats</div><div class="card-value blue">${fmt(valeur)}</div><div class="card-sub">${contrats.length} contrat${contrats.length>1?'s':''} · fonds € + unités de compte</div></div>
    <div class="card card-sm"><div class="card-title">Versements nets</div><div class="card-value gold">${fmt(primes)}</div><div class="card-sub" title="Primes versées, moins la part de capital des rachats : base de la fiscalité">primes restant investies</div></div>
    <div class="card card-sm"><div class="card-title">Plus-value</div><div class="card-value" style="color:${signeCouleur(plusValue)}">${signe(plusValue)}</div><div class="card-sub">${verse>0?signe(plusValue/verse*100, v=>fmtPct(v,1))+' des versements · ':''}frais déduits</div></div>
    <div class="card card-sm"><div class="card-title">Rendement annualisé</div><div class="card-value" style="color:${tri===null?'var(--text3)':signeCouleur(tri)}">${tri===null?'—':signe(tri*100, v=>fmtPct(v,1))}</div><div class="card-sub">TRI : dates des versements et rachats</div></div>
    <div class="card card-sm"><div class="card-title">Impôt si rachat total</div><div class="card-value" style="color:var(--red)">${impotTotal>0?'−'+fmt(impotTotal):fmt(0)}</div><div class="card-sub">estimation · net ${fmt(valeur-impotTotal,0)}</div></div>
  </div>`;

  const repart = assvRepartition(syns);
  const repartHtml = `<div class="card" style="margin-bottom:16px">
    <div class="card-header" style="flex-wrap:wrap;gap:8px"><span class="card-title">Répartition par classe d'actifs</span>
      <span class="card-sub" style="margin:0">Tous contrats · ${fmt(valeur)}</span></div>
    ${repart.length ? `<div class="assv-repart">
      <div class="chart-wrap" style="height:200px"><canvas id="chartAssvClasses"></canvas></div>
      <div>${repart.map(r=>`<div class="geo-row" style="cursor:default"><span class="geo-row-name"><span class="flux-dot" style="background:${r.couleur}"></span> ${esc(r.label)}</span>
        <span class="geo-row-bar"><span style="width:${r.pct}%;background:${r.couleur}"></span></span><span class="geo-row-val">${fmtPct(r.pct,1)}</span></div>
        <div class="assv-sub" style="text-align:right;margin:-4px 6px 4px">${fmt(r.valeur)}</div>`).join('')}</div>
    </div>` : '<div class="form-hint">Ajoutez des supports et des versements pour voir la répartition.</div>'}
  </div>`;

  const reprisesHtml = reprises.length ? `<div class="card card-sm assv-reprise">${ic('info','ic-info')} <div><strong>Assurance-vie saisie dans Patrimoine</strong> :
    ${reprises.map(a=>`« ${esc(a.label)} » (${fmt(a.valeur||0)}) <button type="button" class="btn btn-sm" data-action="assvReprendre" data-id="${esc(a.id)}">Convertir en contrat détaillé</button>`).join(' ')}
    <div class="assv-sub">Elle reste comptée telle quelle dans le patrimoine tant qu'elle n'est pas convertie.</div></div></div>` : '';

  const foyer = assvFoyer();
  const parametres = `<div class="assv-foyer">Abattement après 8 ans :
    <div class="segmented" style="display:inline-flex">
      <button type="button" class="recap-toggle${foyer==='seul'?' active':''}" data-action="assvFoyer" data-v="seul">Personne seule · 4 600 €</button>
      <button type="button" class="recap-toggle${foyer==='couple'?' active':''}" data-action="assvFoyer" data-v="couple">Couple · 9 200 €</button>
    </div></div>`;

  const liste = contrats.length ? syns.map(sy=>assvContratHtml(sy, impots[sy.c.id])).join('')
    : `<div class="empty-state"><div class="empty-state-icon">${ic('shield')}</div><div class="empty-state-title">Aucun contrat d'assurance-vie</div>
       <div class="empty-state-text">Créez un contrat, ajoutez ses supports (fonds euros, ETF, fonds obligataires, SCPI…), puis vos versements.</div>
       <button class="btn btn-gold" type="button" data-action="assvNouveau" style="margin-top:14px">+ Contrat</button></div>`;

  wrap.innerHTML = reprisesHtml + (contrats.length ? kpis + repartHtml + parametres : '') + liste
    + (contrats.length ? `<p class="form-hint" style="margin-top:12px">${ic('info')} Fiscalité estimée selon les règles des versements faits depuis le 27/09/2017 : avant 8 ans 12,8 % ; après 8 ans abattement annuel puis 7,5 % (12,8 % pour la part des primes au-delà de 150 000 €, tous contrats) ; prélèvements sociaux 17,2 %, déjà retenus chaque année sur les intérêts des fonds euros. Estimation indicative, pas un conseil fiscal ; l'abattement est annuel et partagé entre vos contrats.</p>` : '');

  if (chartAssvClasses) { chartAssvClasses.destroy(); chartAssvClasses = null; }
  const cv = document.getElementById('chartAssvClasses');
  if (cv && repart.length && typeof Chart!=='undefined') {
    chartAssvClasses = new Chart(cv.getContext('2d'), {type:'doughnut',
      data:{labels:repart.map(r=>r.label), datasets:[{data:repart.map(r=>r2(r.valeur)), backgroundColor:repart.map(r=>r.couleur), borderWidth:0}]},
      options:{responsive:true, maintainAspectRatio:false, cutout:'62%', plugins:{legend:{display:false},
        tooltip:{callbacks:{label:ctx=>`${ctx.label} : ${fmt(ctx.parsed)}`}}}}});
  }
}

function assvContratHtml(sy, imp) {
  const c = sy.c, h = sy.huitAns;
  const repart = assvRepartition([sy]);
  const mono = 'font-family:var(--font-mono)';
  const lignes = sy.supports.map(x=>{
    const s = x.s, pct = sy.valeur>0 ? x.valeur/sy.valeur*100 : 0;
    const uc = s.kind==='uc';
    return `<tr>
      <td class="highlight">${esc(s.nom)}<div class="assv-sub"><span class="flux-dot" style="background:${ASSV_CLASSES[x.classe].couleur}"></span> ${esc(ASSV_CLASSES[x.classe].label)}${s.isin?' · '+esc(s.isin):''}${s.ticker?' · '+esc(s.ticker):''}${!uc && s.taux!==undefined?` · taux ${fmtPct(s.taux)}`:''}</div></td>
      <td class="num" style="${mono}">${uc ? fmtQte(x.st.parts) : '—'}</td>
      <td class="num" style="${mono}" title="${uc && x.vl.date ? 'VL du '+fmtDateFr(x.vl.date)+' · '+esc(x.vl.source||'') : ''}">${uc ? (x.vl.vl>0 ? fmt(x.vl.vl, x.vl.vl<100 ? 4 : 2) : '<span class="badge badge-red">VL ?</span>') : '—'}${uc && x.vl.date ? `<div class="assv-sub">${fmtDateFr(x.vl.date)}</div>` : ''}</td>
      <td class="num gold">${fmt(x.base)}</td>
      <td class="num blue">${fmt(x.valeur)}</td>
      <td class="num ${x.pv>=0?'green':'red'}">${uc ? signe(x.pv) : (x.st.interets>0 ? '+'+fmt(x.st.interets) : '—')}${uc && x.base>0 ? `<div class="assv-sub">${signe(x.pv/x.base*100, v=>fmtPct(v,1))}</div>` : (!uc && x.st.interets>0 ? '<div class="assv-sub">intérêts nets</div>' : '')}</td>
      <td class="num" style="${mono}">${fmtPct(pct,1)}</td>
      <td><div class="row-actions">
        ${uc ? `<button class="icon-btn" data-action="assvVl" data-c="${esc(c.id)}" data-s="${esc(s.id)}" title="Actualiser la VL (API, ticker requis)">${ic('refresh')}</button>` : ''}
        <button class="icon-btn" data-action="assvSupport" data-c="${esc(c.id)}" data-s="${esc(s.id)}" title="Modifier le support / la VL">${ic('pencil')}</button>
      </div></td></tr>`;
  }).join('') || `<tr><td colspan="8" style="text-align:center;color:var(--text3);padding:14px">Aucun support. <a href="#" data-action="assvSupport" data-c="${esc(c.id)}">Ajouter un fonds euros ou une unité de compte</a></td></tr>`;

  const ouvert = assvOuverts.has(c.id);
  const mvts = [...assvMouvements(c)].sort((a,b)=>b.date.localeCompare(a.date) || (ASSV_ORDRE[b.type]??9)-(ASSV_ORDRE[a.type]??9));
  const nomSup = id => assvSupports(c).find(s=>s.id===id)?.nom || '?';
  const detailMvt = m => {
    const l = m.lignes||[];
    if (m.type==='arbitrage') return `${l.filter(x=>x.montant<0).map(x=>esc(nomSup(x.supportId))).join(', ')} → ${l.filter(x=>x.montant>0).map(x=>esc(nomSup(x.supportId))).join(', ')}${m.frais?` · frais ${fmt(m.frais)}`:''}`;
    const parts = l.map(x=>`${esc(nomSup(x.supportId))} ${fmt(Math.abs(x.montant))}${x.vl?` <span class="assv-sub">(${fmtQte(Math.abs(x.montant)/x.vl)} parts à ${fmt(x.vl,2)})</span>`:''}`).join(' · ');
    const op = assvOpLiee(m.id);
    const extra = m.type==='versement' ? (m.frais?` · frais ${fmt(m.frais)}`:'') + (m.reprise?' · <span class="badge badge-gray">reprise du solde</span>':'') + (m.programme?' · <span class="badge badge-gray">programmé</span>':'')
      : m.type==='interets' ? (m.ps?` · PS ${fmt(m.ps)}`:'')
      : m.type==='rachat' ? (sy.rj.parRachat[m.id] ? ` · dont gains ${fmt(sy.rj.parRachat[m.id].partGains)}` : '') + (m.netRecu?` · reçu ${fmt(m.netRecu)}`:'') : '';
    return parts + extra + (op ? ` · <span class="badge badge-blue">${esc(compteLabel(op.compteId || op.compteDestId))}</span>` : '');
  };
  const montantMvt = m => m.type==='versement' ? `<span class="green">+${fmt(m.brut||0)}</span>`
    : m.type==='rachat' ? `<span class="red">−${fmt((m.lignes||[]).reduce((s,l)=>s+l.montant,0))}</span>`
    : m.type==='interets' ? `<span class="green">+${fmt((m.lignes||[]).reduce((s,l)=>s+l.montant,0)-(m.ps||0))}</span>`
    : m.type==='frais' ? `<span class="red">−${fmt((m.lignes||[]).reduce((s,l)=>s+l.montant,0))}</span>`
    : (m.frais ? `<span class="red">−${fmt(m.frais)}</span>` : '<span class="assv-sub">interne</span>');
  const journal = ouvert ? `<div class="table-wrap" style="margin-top:8px"><table class="assv-journal"><thead><tr><th>Date</th><th>Mouvement</th><th>Détail</th><th class="num">Montant</th><th></th></tr></thead><tbody>
    ${mvts.map(m=>`<tr><td style="white-space:nowrap">${fmtDateFr(m.date)}</td><td>${esc(ASSV_TYPES[m.type]||m.type)}</td><td class="assv-detail">${detailMvt(m)}</td><td class="num">${montantMvt(m)}</td>
      <td><button class="icon-btn" data-action="assvMvt" data-c="${esc(c.id)}" data-m="${esc(m.id)}" title="Modifier / supprimer">${ic('pencil')}</button></td></tr>`).join('')
      || '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:14px">Aucun mouvement</td></tr>'}
  </tbody></table></div>` : '';

  const huit = h ? (h.atteint
      ? `${ic('check','ic-ok')} 8 ans atteints le ${fmtDateFr(h.date)} : abattement annuel sur les gains, puis 7,5 %`
      : `${ic('calendar')} 8 ans le <strong>${fmtDateFr(h.date)}</strong> (${h.resteTexte}) : avant, gains taxés à 12,8 % + 17,2 %`)
      + (h.estimee ? ` · <a href="#" data-action="assvEditer" data-id="${esc(c.id)}">date estimée d'après le premier versement : renseigner la date d'ouverture</a>` : '')
    : '';
  const fisc = imp && imp.rachat>0 ? `<div class="assv-fisc">
      <div class="pl-row"><span>Si rachat total aujourd'hui · gains</span><span>${fmt(imp.partGains)}</span></div>
      ${imp.abattement>0?`<div class="pl-row"><span>Abattement (${assvFoyer()==='couple'?'couple':'personne seule'})</span><span>−${fmt(imp.abattement)}</span></div>`:''}
      <div class="pl-row"><span>Impôt sur le revenu${h?.atteint ? (imp.taux75<1 ? ` (7,5 % / 12,8 % au-delà de 150 000 € de primes)` : ' (7,5 %)') : ' (12,8 %)'}</span><span>−${fmt(imp.ir)}</span></div>
      <div class="pl-row"><span title="Sur les gains n'ayant pas déjà supporté les prélèvements sociaux (intérêts des fonds euros exclus)">Prélèvements sociaux (17,2 % de ${fmt(imp.psBase)})</span><span>−${fmt(imp.ps)}</span></div>
      <div class="pl-row pl-row-total"><span>Net en poche</span><span>${fmt(imp.net)}</span></div></div>` : '';

  return `<div class="immo-card" data-acc="assv:${esc(c.id)}">
    <div class="immo-card-header" style="flex-wrap:wrap;gap:10px">
      <div><div class="immo-prop-title">${ic('shield')} ${esc(c.nom)}</div>
        <div class="assv-sub" style="margin-top:4px">${c.assureur?esc(c.assureur)+' · ':''}${c.dateOuverture?'ouvert le '+fmtDateFr(c.dateOuverture)+' · ':''}frais sur versement ${fmtPct(c.fraisVersementPct||0)}</div></div>
      <div class="assv-actions">
        <button class="btn btn-sm btn-gold" type="button" data-action="assvMvt" data-c="${esc(c.id)}" data-t="versement">+ Versement</button>
        <button class="btn btn-sm" type="button" data-action="assvMvt" data-c="${esc(c.id)}" data-t="rachat">Rachat</button>
        <button class="btn btn-sm" type="button" data-action="assvMvt" data-c="${esc(c.id)}" data-t="arbitrage">Arbitrage</button>
        <button class="btn btn-sm" type="button" data-action="assvMvt" data-c="${esc(c.id)}" data-t="interets">Intérêts</button>
        <button class="btn btn-sm" type="button" data-action="assvMvt" data-c="${esc(c.id)}" data-t="frais">Frais</button>
        <button class="btn btn-sm" type="button" data-action="assvProg" data-c="${esc(c.id)}" title="Versement automatique chaque mois">${ic('repeat')} Programmer</button>
        <button class="icon-btn" type="button" data-action="assvSupport" data-c="${esc(c.id)}" title="Ajouter un support">${ic('plus')}</button>
        <button class="icon-btn" type="button" data-action="assvEditer" data-id="${esc(c.id)}" title="Modifier le contrat">${ic('pencil')}</button>
      </div>
    </div>
    <div class="immo-metrics m6">
      <div class="immo-metric"><div class="immo-metric-label">Valeur</div><div class="immo-metric-val" style="color:var(--blue)">${fmt(sy.valeur)}</div></div>
      <div class="immo-metric" title="Primes versées moins la part de capital des rachats"><div class="immo-metric-label">Versements nets</div><div class="immo-metric-val" style="color:var(--gold)">${fmt(sy.rj.primesRestantes)}</div></div>
      <div class="immo-metric"><div class="immo-metric-label">Gains latents</div><div class="immo-metric-val" style="color:${signeCouleur(sy.gains)}">${signe(sy.gains)}</div></div>
      <div class="immo-metric" title="Valeur + rachats − versements : tous frais déduits"><div class="immo-metric-label">Plus-value totale</div><div class="immo-metric-val" style="color:${signeCouleur(sy.plusValue)}">${signe(sy.plusValue)}</div>${sy.perfPct!==null?`<div class="assv-sub">${signe(sy.perfPct, v=>fmtPct(v,1))} des versements</div>`:''}</div>
      <div class="immo-metric" title="Taux de rendement interne : tient compte des dates des versements et des rachats"><div class="immo-metric-label">TRI /an</div><div class="immo-metric-val" style="color:${sy.tri===null?'var(--text3)':signeCouleur(sy.tri)}">${sy.tri===null?'—':signe(sy.tri*100, v=>fmtPct(v,1))}</div></div>
      <div class="immo-metric" title="Frais d'entrée, de gestion et d'arbitrage enregistrés"><div class="immo-metric-label">Frais payés</div><div class="immo-metric-val" style="color:var(--text2)">${fmt(sy.rj.fraisEntree + sy.rj.fraisGestion + sy.rj.fraisArbitrage)}</div></div>
    </div>
    ${repart.length ? `<div class="assv-barre" title="Répartition du contrat">${repart.map(r=>`<span style="width:${r.pct}%;background:${r.couleur}" title="${esc(r.label)} : ${fmtPct(r.pct,1)} · ${esc(fmt(r.valeur))}"></span>`).join('')}</div>
      <div class="assv-legende">${repart.map(r=>`<span><span class="flux-dot" style="background:${r.couleur}"></span> ${esc(r.label)} ${fmtPct(r.pct,0)}</span>`).join('')}</div>` : ''}
    ${sy.sansVl.length ? `<div class="form-hint" style="color:var(--red)">${ic('alert','ic-warn')} Valeur liquidative inconnue pour ${sy.sansVl.map(x=>'« '+esc(x.s.nom)+' »').join(', ')} : ce support est compté pour 0.</div>` : ''}
    ${huit ? `<div class="form-hint" style="margin:6px 0 10px">${huit}</div>` : ''}
    ${assvProgrammeValide(c) ? `<div class="form-hint" style="margin:0 0 10px">${ic('repeat')} Versement programmé : <strong>${fmt(c.programme.montant)}</strong>/mois le ${c.programme.jour||1}${c.programme.compteId ? ` depuis « ${esc(compteLabel(c.programme.compteId))} »` : ''}
      · ${c.programme.repartition.map(r=>`${esc(assvSupports(c).find(x=>x.id===r.supportId)?.nom||'?')} ${fmtPct(r.pct,0)}`).join(', ')}
      ${c.programme.erreur ? ` · <span style="color:var(--red)">en attente : ${esc(c.programme.erreur)} (saisissez-la avec le crayon du support)</span>` : ''}</div>` : ''}
    <div class="table-wrap"><table>
      <thead><tr><th>Support</th><th class="num">Parts</th><th class="num">VL</th><th class="num">Net investi</th><th class="num">Valeur</th><th class="num">+/−</th><th class="num">Part</th><th></th></tr></thead>
      <tbody>${lignes}</tbody></table></div>
    ${fisc}
    <button type="button" class="btn btn-sm" style="margin-top:10px" data-action="assvJournal" data-id="${esc(c.id)}">${ic(ouvert?'chevron-down':'chevron-right')} Mouvements (${mvts.length})</button>
    ${journal}
  </div>`;
}

// ═══════════════════════════════════════
//  VERSEMENTS PROGRAMMÉS — contrat.programme = {montant, jour, compteId?, repartition:[{supportId, pct}],
//  depuis:'AAAA-MM', dernierYm?:'AAAA-MM'}. Chaque mois, au jour choisi, un versement est créé (frais du
//  contrat, répartition en %, VL du moment pour les UC) et, si un compte est choisi, le compte est débité
//  (opération liée _avMvtId, comme un versement saisi à la main). Rattrape au plus 24 mois.
// ═══════════════════════════════════════
function assvProgrammeValide(c) {
  const p = c && c.programme;
  return !!(p && p.montant>0 && Array.isArray(p.repartition) && p.repartition.some(r=>r.pct>0) && /^\d{4}-\d{2}$/.test(p.depuis||''));
}
// Lignes d'un versement programmé : net de frais réparti selon les %, VL actuelle pour les UC.
// Retourne {lignes} ou {erreur} si une UC n'a pas de valeur liquidative connue.
function assvLignesProgramme(c, net) {
  const rep = c.programme.repartition.filter(r=>r.pct>0 && assvSupports(c).some(s=>s.id===r.supportId));
  const tot = rep.reduce((s,r)=>s+r.pct, 0);
  if (!tot) return {erreur:'aucun support'};
  const rj = assvRejouer(c, today());
  let reste = net;
  const lignes = rep.map((r, i)=>{
    const s = assvSupports(c).find(x=>x.id===r.supportId);
    const montant = i===rep.length-1 ? r2(reste) : r2(net*r.pct/tot);
    reste -= montant;
    const l = {supportId:s.id, montant};
    if (s.kind==='uc') l.vl = assvVlActuelle(s, rj.sup[s.id]).vl;
    return l;
  });
  const sansVl = lignes.find(l=>'vl' in l && !(l.vl>0));
  return sansVl ? {erreur:`VL inconnue pour « ${assvSupports(c).find(s=>s.id===sansVl.supportId)?.nom} »`} : {lignes};
}
function syncVersementsAssv() {
  let changed = false;
  const now = today(), nowYm = now.slice(0,7);
  assvContrats().forEach(c=>{
    if (!assvProgrammeValide(c)) return;
    const p = c.programme;
    let ym = p.dernierYm ? nextYm(p.dernierYm) : p.depuis, n = 0;
    while (ym <= nowYm && n++ < 24) {
      const date = dateEcheance(ym, p.jour||1);
      if (date > now) break;
      const frais = r2(p.montant*(c.fraisVersementPct||0)/100);
      const r = assvLignesProgramme(c, r2(p.montant - frais));
      if (r.erreur) { if (p.erreur!==r.erreur) { p.erreur = r.erreur; changed = true; } break; } // repris au prochain passage
      const m = {id:uid(), date, type:'versement', brut:r2(p.montant), frais, lignes:r.lignes, programme:true};
      if (p.compteId && state.comptes.some(x=>x.id===p.compteId)) m.compteId = p.compteId;
      if (!Array.isArray(c.mouvements)) c.mouvements = [];
      c.mouvements.push(m);
      assvSyncBudget(c, m);
      p.dernierYm = ym; delete p.erreur;
      changed = true;
      ym = nextYm(ym);
    }
  });
  return changed;
}
// Prochains versements programmés débitant un compte (js/prevision.js) : [{date, compteId, montant, label}].
function assvVersementsFuturs(fin) {
  const out = [], debut = today();
  assvContrats().forEach(c=>{
    if (!assvProgrammeValide(c) || !c.programme.compteId) return;
    const p = c.programme;
    let ym = p.dernierYm ? nextYm(p.dernierYm) : p.depuis;
    for (let i=0; i<6 && ym<=fin.slice(0,7); i++, ym=nextYm(ym)) {
      const date = dateEcheance(ym, p.jour||1);
      if (date>debut && date<=fin) out.push({date, compteId:p.compteId, montant:p.montant, label:`Versement ${c.nom}`});
    }
  });
  return out;
}

function openAssvProgramme(contratId) {
  const c = assvContrat(contratId);
  if (!c) return;
  if (!assvSupports(c).length) { notify('Ajoutez d\'abord un support à ce contrat', true); openAssvSupport(c.id); return; }
  const p = c.programme || {};
  document.getElementById('apContratId').value = c.id;
  document.getElementById('assvProgTitle').textContent = `Versement programmé — ${c.nom}`;
  document.getElementById('apMontant').value = p.montant || '';
  document.getElementById('apJour').value = p.jour || 5;
  document.getElementById('apDepuis').value = p.depuis || nextYm(today().slice(0,7));
  document.getElementById('apCompte').innerHTML = '<option value="">— Aucun compte suivi ici —</option>'
    + state.comptes.map(x=>`<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
  document.getElementById('apCompte').value = p.compteId && state.comptes.some(x=>x.id===p.compteId) ? p.compteId : '';
  const pct = id => (p.repartition||[]).find(r=>r.supportId===id)?.pct ?? (assvSupports(c).length===1 ? 100 : '');
  document.getElementById('apLignes').innerHTML = assvSupports(c).map(s=>`<div class="ap-ligne" data-support="${esc(s.id)}">
    <span>${esc(s.nom)} <span class="assv-sub">${s.kind==='uc' ? esc(ASSV_CLASSES[assvClasse(s)].label) : 'Fonds euros'}</span></span>
    <input type="number" min="0" max="100" step="1" class="ap-pct" value="${pct(s.id)}" aria-label="Part de ${esc(s.nom)} en %"><span>%</span></div>`).join('');
  document.getElementById('apArreterBtn').style.display = c.programme ? 'inline-block' : 'none';
  document.getElementById('apInfo').textContent = c.programme?.dernierYm ? `Dernier versement programmé : ${MOIS_LONG[+c.programme.dernierYm.slice(5)]} ${c.programme.dernierYm.slice(0,4)}` : '';
  openModal('modalAssvProg');
}
function saveAssvProgramme() {
  const c = assvContrat(document.getElementById('apContratId').value);
  if (!c) return;
  const montant = r2(parseFloat(document.getElementById('apMontant').value)||0);
  const jour = clampJourMois(document.getElementById('apJour').value);
  const depuis = document.getElementById('apDepuis').value;
  const compteId = document.getElementById('apCompte').value || '';
  const repartition = [...document.querySelectorAll('#apLignes .ap-ligne')].map(el=>({supportId:el.dataset.support, pct:Math.max(0, parseFloat(el.querySelector('.ap-pct').value)||0)})).filter(r=>r.pct>0);
  const tot = repartition.reduce((s,r)=>s+r.pct, 0);
  if (!(montant>0)) { notify('Montant mensuel requis', true); return; }
  if (!/^\d{4}-\d{2}$/.test(depuis)) { notify('Mois de début requis', true); return; }
  if (Math.abs(tot-100) > 0.01) { notify(`La répartition doit faire 100 % (actuellement ${fmtPct(tot,0)})`, true); return; }
  const prev = c.programme || {};
  c.programme = {montant, jour, depuis, repartition};
  if (compteId) c.programme.compteId = compteId;
  // Même départ : on garde le dernier mois versé (pas de doublon) ; départ changé : on repart de là.
  if (prev.dernierYm && prev.depuis===depuis) c.programme.dernierYm = prev.dernierYm;
  else if (prev.dernierYm && depuis <= prev.dernierYm) c.programme.dernierYm = prev.dernierYm;
  closeModal('modalAssvProg');
  syncVersementsAssv();
  notify('Versement programmé enregistré');
  renderAll();
}
function arreterAssvProgramme() {
  const c = assvContrat(document.getElementById('apContratId').value);
  if (!c || !confirm('Arrêter le versement programmé ? Les versements déjà faits sont conservés.')) return;
  delete c.programme;
  closeModal('modalAssvProg');
  renderAll();
}

// Bascule Bourse / Assurance-vie de la page Investissements (mémorisée sur l'appareil).
function setInvMode(mode) {
  const av = mode==='av';
  document.getElementById('simu_pea')?.classList.toggle('inv-mode-av', av);
  document.querySelectorAll('[data-inv-mode]').forEach(b=>b.classList.toggle('active', b.dataset.invMode===(av?'av':'bourse')));
  try { localStorage.setItem('invMode', av ? 'av' : 'bourse'); } catch {}
  if (av) renderAssuranceVie(); else if (typeof renderPeaPortefeuille==='function' && document.body.classList.contains('authed')) renderPeaPortefeuille();
}
document.addEventListener('DOMContentLoaded', ()=>{
  let m = null; try { m = localStorage.getItem('invMode'); } catch {}
  if (m==='av') setInvMode('av');
});

// Saisie dans la fenêtre de mouvement : totaux et contrôles mis à jour à chaque frappe.
document.addEventListener('input', e=>{ if (e.target.closest && e.target.closest('#modalAssvMvt') && e.target.matches('input')) assvMvtMaj(e.target); });

enregistrerActions({
  assvNouveau:   () => openAssvContrat(),
  assvEditer:    el => openAssvContrat(el.dataset.id),
  assvSupport:   el => openAssvSupport(el.dataset.c, el.dataset.s),
  assvVl:        el => assvRafraichirVl(el.dataset.c, el.dataset.s),
  assvMvt:       el => openAssvMvt(el.dataset.c, el.dataset.t, el.dataset.m),
  assvJournal:   el => { if (assvOuverts.has(el.dataset.id)) assvOuverts.delete(el.dataset.id); else assvOuverts.add(el.dataset.id); renderAssuranceVie(); },
  assvFoyer:     el => setAssvFoyer(el.dataset.v),
  assvReprendre: el => assvReprendreActif(el.dataset.id),
  assvProg:      el => openAssvProgramme(el.dataset.c),
  invMode:       el => setInvMode(el.dataset.invMode),
});
