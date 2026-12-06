// ═══════════════════════════════════════
//  PEA & CTO : comptes-titres, frais, fiscalité, portefeuille réel
//
//  Modèle à 2 niveaux :
//   - une POSITION (state.peaTitres[]) = un titre dans un compte : nom, ticker, devise,
//     TER, TTF, cours actuel, et la liste de ses ACHATS ;
//   - un ACHAT (position.achats[]) = {id, date, quantite, prix, frais, fxFraisPct}.
//  Le niveau 1 affiche quantité totale, PRU moyen, valeur et rendement de la position ;
//  un clic déroule le détail des achats (prix / dates différents), où l'on peut en ajouter.
// ═══════════════════════════════════════
let chartPeaTitres = null;
const TTF_RATE = 0.004; // Taxe sur les Transactions Financières (actions FR > 1 Md€ cap.)
let peaExpanded = new Set(); // positions dépliées (niveau 2)

function compteTypeLabel(t) {
  return {PEA:'PEA', 'PEA-PME':'PEA-PME', CTO:'CTO'}[t]||esc(t);
}

// ── Accès tolérants (une ancienne ligne sans `achats` reste lisible avant migration) ──
function peaAchats(t) { return Array.isArray(t.achats) ? t.achats : []; }
function peaVentes(t) { return Array.isArray(t.ventes) ? t.ventes : []; }
function peaDividendes(t) { return Array.isArray(t.dividendes) ? t.dividendes : []; }
function peaQte(t) {
  if (!Array.isArray(t.achats)) return t.quantite||0;
  return peaCalc(t).qty;
}

// Rejoue les achats et ventes d'une position dans l'ordre chronologique (achats avant ventes le même jour).
// Méthode du prix moyen pondéré (PMP, règle fiscale française pour les titres) : une vente retire du prix de
// revient la quantité vendue × PMP ; la plus-value réalisée = produit net de la vente − ce coût.
// jusqua (AAAA-MM-JJ, facultatif) : état à cette date ; ignorerVenteId : pour valider une vente en modification.
// Retourne {qty, base (prix de revient restant, frais inclus), baseBrute (hors frais), realise, parVente:{id: pv}}.
function peaCalc(t, jusqua, ignorerVenteId) {
  const ev = [];
  peaAchats(t).forEach(a=>{ const c = peaAchatCout(t, a); ev.push({date:a.date||'', k:0, q:a.quantite||0, cout:c.investi, brut:c.brut}); });
  peaVentes(t).forEach(v=>{ if (v.id!==ignorerVenteId) ev.push({date:v.date||'', k:1, q:v.quantite||0, produit:peaVenteProduit(t, v), id:v.id}); });
  ev.sort((a,b)=>a.date.localeCompare(b.date) || a.k-b.k);
  let qty=0, base=0, baseBrute=0, realise=0;
  const parVente = {};
  for (const e of ev) {
    if (jusqua && e.date > jusqua) break;
    if (e.k===0) { qty += e.q; base += e.cout; baseBrute += e.brut; continue; }
    const qS = Math.min(e.q, qty);
    const part = qty>0 ? qS/qty : 0;
    const coutSorti = base*part;
    const pv = (e.q>0 ? e.produit*qS/e.q : 0) - coutSorti;
    base -= coutSorti; baseBrute -= baseBrute*part; qty -= qS; realise += pv;
    parVente[e.id] = pv;
  }
  if (qty < 1e-9) { qty = 0; base = 0; baseBrute = 0; }
  return {qty, base, baseBrute, realise, parVente};
}
// Frais annuels proportionnels (droits de garde, TER) courus depuis l'achat : taux × prix de revient brut des
// titres détenus, jour après jour (les cours passés ne sont pas connus : estimation, signalée comme telle).
// Retourne {total, flux:[{date, montant}]} : un montant au 31 décembre de chaque année (date usuelle de
// prélèvement des droits de garde) et le prorata de l'année en cours, daté d'aujourd'hui.
function peaFraisCourus(t, pctAnnuel, jusqua) {
  const taux = (pctAnnuel||0)/100, fin = jusqua || today();
  if (!(taux>0)) return {total:0, flux:[]};
  const ev = [];
  peaAchats(t).forEach(a=>{ if (a.date) ev.push({date:a.date, k:0, q:a.quantite||0, brut:peaAchatCout(t, a).brut}); });
  peaVentes(t).forEach(v=>{ if (v.date) ev.push({date:v.date, k:1, q:v.quantite||0}); });
  ev.sort((a,b)=>a.date.localeCompare(b.date) || a.k-b.k);
  const jours = (a, b) => Math.round((new Date(b+'T00:00:00') - new Date(a+'T00:00:00'))/86400000);
  const flux = [];
  let qty = 0, base = 0, cur = null, acc = 0;
  const avancer = jusque => {           // accumule de cur (inclus) à jusque (exclu), en coupant à chaque 1er janvier
    while (cur && cur < jusque) {
      const an = +cur.slice(0,4), borne = `${an+1}-01-01`;
      const stop = borne < jusque ? borne : jusque;
      acc += base*taux*jours(cur, stop)/365.25;
      if (stop===borne) { if (acc>0.005) flux.push({date:`${an}-12-31`, montant:acc}); acc = 0; }
      cur = stop;
    }
  };
  for (const e of ev) {
    if (e.date > fin) break;
    avancer(e.date);
    if (!cur) cur = e.date;
    if (e.k===0) { qty += e.q; base += e.brut; }
    else if (qty>0) { const part = Math.min(e.q, qty)/qty; base -= base*part; qty -= Math.min(e.q, qty); }
  }
  avancer(fin);
  if (acc>0.005) flux.push({date:fin, montant:acc});
  return {total:flux.reduce((s,f)=>s+f.montant, 0), flux};
}
function peaCoursActuel(t) {
  if (t.cours!==null && t.cours!==undefined) return t.cours;
  if (!Array.isArray(t.achats)) return t.prix||0;
  const dernier = [...t.achats].sort((a,b)=>(b.date||'').localeCompare(a.date||''))[0];
  return dernier ? dernier.prix : 0; // sans cours renseigné : dernier prix d'achat
}
// Devises (js/devises.js) : taux figé sur l'achat / la vente, sinon taux courant.
const peaTaux = (t, op) => (!t.devise || t.devise==='EUR') ? 1 : (op && op.change>0 ? op.change : (tauxEur(t.devise) || 1));
const peaVenteProduit = (t, v) => (v.quantite||0)*(v.prix||0)*peaTaux(t, v) - (v.frais||0);
const peaCoursEur = t => versEur(peaCoursActuel(t), t.devise);
const peaValeurEur = t => peaQte(t)*peaCoursEur(t);
// Position en devise sans taux connu : valeurs non converties (signalé dans l'interface).
const peaTauxManquant = t => !!t.devise && t.devise!=='EUR' && estDeviseConnue(t.devise) && !tauxEur(t.devise);
function fmtQte(q) { return String(Number((q||0).toFixed(4))); }

// Migration : anciennes lignes plates (une ligne = un achat) → positions regroupées par compte + ticker/nom.
function migratePeaPositions() {
  const list = state.peaTitres || [];
  if (!list.some(t=>!Array.isArray(t.achats))) return false;
  const positions = [], index = {};
  list.forEach(t=>{
    if (Array.isArray(t.achats)) { positions.push(t); return; }
    const key = (t.compteId||'')+'|'+((t.ticker||t.nom||'').trim().toUpperCase());
    const achat = {id:t.id, date:t.date||today(), quantite:t.quantite||0, prix:t.prix||0, frais:t.frais||0, fxFraisPct:t.fxFraisPct||0};
    let p = index[key];
    if (!p) {
      p = {id:t.id, compteId:t.compteId, nom:t.nom, ticker:t.ticker||'', devise:t.devise||'EUR', ter:t.ter||0, ttf:!!t.ttf,
           cours:(t.cours===undefined?null:t.cours), coursDate:t.coursDate||null, coursSource:t.coursSource||null, achats:[achat]};
      index[key] = p; positions.push(p);
    } else {
      p.achats.push(achat);
      if (t.ttf) p.ttf = true;
      if ((t.ter||0) > p.ter) p.ter = t.ter;
      if ((p.cours===null||p.cours===undefined) && t.cours!==null && t.cours!==undefined) { p.cours=t.cours; p.coursDate=t.coursDate||null; p.coursSource=t.coursSource||null; }
    }
  });
  state.peaTitres = positions;
  return true;
}

// ── Ancienneté & fiscalité PEA ──
// Début de l'horloge fiscale d'un PEA : la loi compte depuis le premier versement. Sans date d'ouverture
// renseignée sur le compte, on prend le premier achat (estimation, signalée dans l'interface).
function peaDebutFiscal(compte) {
  if (!compte) return null;
  if (compte.dateOuverture) return {date:compte.dateOuverture, estimee:false};
  const dates = [];
  state.peaTitres.filter(t=>t.compteId===compte.id).forEach(t=>peaAchats(t).forEach(a=>{ if (a.date) dates.push(a.date); }));
  if (!dates.length) return null;
  return {date:dates.reduce((min,d)=>d<min?d:min, dates[0]), estimee:true};
}
function peaAncienneteAns(compteId) {
  const debut = peaDebutFiscal(state.peaComptes.find(c=>c.id===compteId));
  if (!debut) return 0;
  return (new Date() - new Date(debut.date+'T00:00:00')) / (1000*60*60*24*365.25);
}
function getCompteFiscalInfo(compte) {
  // Taux 2026 (voir FISCALITE, js/utils.js) : PFU 31,4 % ; PEA > 5 ans : prélèvements sociaux seuls (18,6 %).
  const pfu = FISCALITE.flat314, ps = FISCALITE.ps186;
  if (!compte) return {rate:pfu.rate, kind:pfu.kind, label:'—'};
  if (compte.type==='CTO') return {rate:pfu.rate, kind:pfu.kind, label:'Flat tax (PFU) 31,4 % dès le 1er €'};
  // PEA / PEA-PME
  const anciennete = peaAncienneteAns(compte.id);
  if (anciennete>=5) return {rate:ps.rate, kind:ps.kind, label:`PS 18,6 % seuls (PEA > 5 ans, ancienneté ${anciennete.toFixed(1)} ans)`};
  return {rate:pfu.rate, kind:pfu.kind, label:`Flat tax 31,4 % (PEA < 5 ans, ancienneté ${anciennete.toFixed(1)} ans — clôture = perte des avantages)`};
}

function togglePcPlafondField() {
  const type = document.getElementById('pcType').value;
  document.getElementById('pcPlafondWrap').style.display = type==='CTO'?'none':'block';
  document.getElementById('pcOuvertureWrap').style.display = type==='CTO'?'none':'block';
  document.getElementById('pcPlafond').value = type==='PEA-PME'?225000:150000;
}

function populatePeaCompteSelect() {
  const sel = document.getElementById('ptCompteId');
  if (!sel) return;
  sel.innerHTML = state.peaComptes.map(c=>`<option value="${c.id}">${esc(c.nom)} (${compteTypeLabel(c.type)})</option>`).join('')
    || '<option value="">— Aucun compte —</option>';
}

function toggleFxFraisField() {
  const devise = document.getElementById('ptDevise').value;
  const etrangere = devise!=='EUR' && estDeviseConnue(devise);
  document.getElementById('ptFxFraisWrap').style.display = etrangere?'grid':'none';
  document.getElementById('ptPrixLabel').textContent = `Prix d'achat unitaire${devise!=='EUR'&&devise!=='autre'?' ('+devise+')':''}`;
  if (etrangere) { document.getElementById('ptChangeLabel').textContent = `Taux de change (€ pour 1 ${devise})`; fxPrefill('pt'); }
}
// Pré-remplit le taux de change d'un formulaire (pt = position, pa = achat, pv = vente) :
// taux du jour immédiatement, puis taux BCE de la date saisie s'il est disponible.
async function fxPrefill(prefix) {
  const devise = prefix==='pt' ? document.getElementById('ptDevise').value
    : (state.peaTitres.find(x=>x.id===document.getElementById(prefix==='pa'?'paTitreId':'pvTitreId').value)||{}).devise;
  const champ = document.getElementById(prefix+'Change');
  if (!champ || !devise || devise==='EUR' || !estDeviseConnue(devise)) return;
  if (champ.dataset.saisi==='1') return; // saisi à la main : on ne l'écrase pas
  const courant = tauxEur(devise);
  if (courant) champ.value = courant;
  const date = document.getElementById(prefix+'Date').value;
  if (!date || date===today()) return;
  const historique = await tauxBCEaDate(devise, date);
  if (historique && champ.dataset.saisi!=='1' && document.getElementById(prefix+'Date').value===date) {
    champ.value = historique;
    if (prefix==='pv') updatePeaVenteInfo();
  }
}
document.addEventListener('input', e=>{ if (/^(pt|pa|pv)Change$/.test(e.target.id)) e.target.dataset.saisi = '1'; });
const lireTaux = id => { const v = parseFloat(document.getElementById(id).value); return v>0 ? Math.round(v*1e6)/1e6 : undefined; };
// Prépare les champs devise d'un formulaire achat / vente.
function fxFormInit(prefix, t, op) {
  const etrangere = t.devise && t.devise!=='EUR' && estDeviseConnue(t.devise);
  const champ = document.getElementById(prefix+'Change');
  champ.dataset.saisi = op && op.change ? '1' : '';
  champ.value = op && op.change ? op.change : '';
  document.getElementById(prefix+'FxWrap').style.display = etrangere ? (prefix==='pa'?'grid':'block') : 'none';
  document.getElementById(prefix+'PrixLabel').textContent = (prefix==='pv'?'Prix unitaire':'Prix d\'achat unitaire') + (t.devise && t.devise!=='EUR' && t.devise!=='autre' ? ` (${t.devise})` : (prefix==='pv'?' (€)':''));
  if (etrangere) { document.getElementById(prefix+'ChangeLabel').textContent = `Taux de change (€ pour 1 ${t.devise})`; if (!op || !op.change) fxPrefill(prefix); }
}

// ═══════════════════════════════════════
//  COMPTES PEA / CTO
// ═══════════════════════════════════════
function openAddPeaCompte() {
  document.getElementById('peaCompteModalTitle').textContent = 'Nouveau Compte';
  document.getElementById('pcEditId').value = '';
  document.getElementById('pcType').value = 'PEA';
  document.getElementById('pcNom').value = '';
  document.getElementById('pcBanque').value = '';
  document.getElementById('pcPlafond').value = '150000';
  document.getElementById('pcCourtagePct').value = '0.5';
  document.getElementById('pcGardePct').value = '0';
  document.getElementById('pcDateOuverture').value = '';
  document.getElementById('pcDeleteBtn').style.display = 'none';
  togglePcPlafondField();
  openModal('modalPeaCompte');
}
function openEditPeaCompte(id) {
  const c = state.peaComptes.find(x=>x.id===id);
  if (!c) return;
  document.getElementById('peaCompteModalTitle').textContent = 'Modifier le compte';
  document.getElementById('pcEditId').value = c.id;
  document.getElementById('pcType').value = c.type||'PEA';
  document.getElementById('pcNom').value = c.nom;
  document.getElementById('pcBanque').value = c.banque||'';
  document.getElementById('pcPlafond').value = c.plafond||150000;
  document.getElementById('pcCourtagePct').value = c.courtagePct!==undefined?c.courtagePct:0.5;
  document.getElementById('pcGardePct').value = c.gardePct!==undefined?c.gardePct:0;
  document.getElementById('pcDateOuverture').value = c.dateOuverture||'';
  document.getElementById('pcDeleteBtn').style.display = 'inline-block';
  togglePcPlafondField();
  document.getElementById('pcPlafond').value = c.plafond||150000;
  openModal('modalPeaCompte');
}
function savePeaCompte() {
  const editId  = document.getElementById('pcEditId').value;
  const type    = document.getElementById('pcType').value;
  const nom     = document.getElementById('pcNom').value.trim();
  const banque  = document.getElementById('pcBanque').value.trim();
  const plafond = type==='CTO' ? 0 : (parseFloat(document.getElementById('pcPlafond').value)||150000);
  const courtagePct = parseFloat(document.getElementById('pcCourtagePct').value)||0;
  const gardePct = parseFloat(document.getElementById('pcGardePct').value)||0;
  const dateOuverture = type==='CTO' ? '' : document.getElementById('pcDateOuverture').value;
  if (!nom){notify('Nom du compte requis',true);return;}
  if (dateOuverture && dateOuverture > today()){notify('La date d\'ouverture ne peut pas être dans le futur',true);return;}
  if (editId) {
    const c = state.peaComptes.find(x=>x.id===editId);
    if (c) { Object.assign(c,{type,nom,banque,plafond,courtagePct,gardePct}); if (dateOuverture) c.dateOuverture = dateOuverture; else delete c.dateOuverture; }
  } else {
    const c = {id:uid(),type,nom,banque,plafond,courtagePct,gardePct};
    if (dateOuverture) c.dateOuverture = dateOuverture;
    state.peaComptes.push(c);
  }
  closeModal('modalPeaCompte');
  notify(editId?'Compte modifié':'Compte ajouté');
  renderAll();
}
function deletePeaCompte(idParam) {
  const id = idParam || document.getElementById('pcEditId').value;
  if (!id) return;
  if (!confirm('Supprimer ce compte et toutes ses positions ?')) return;
  state.peaComptes = state.peaComptes.filter(c=>c.id!==id);
  state.peaTitres.filter(t=>t.compteId===id).forEach(peaDelierBudget);
  state.peaTitres  = state.peaTitres.filter(t=>t.compteId!==id);
  closeModal('modalPeaCompte');
  notify('Compte supprimé');
  renderAll();
}

// ═══════════════════════════════════════
//  POSITIONS (niveau 1)
// ═══════════════════════════════════════
function openAddPeaTitre(compteId) {
  if (!state.peaComptes.length) {
    notify('Créez d\'abord un compte PEA ou CTO',true);
    openAddPeaCompte();
    return;
  }
  document.getElementById('peaTitreModalTitle').textContent = 'Nouvelle position';
  document.getElementById('ptEditId').value = '';
  populatePeaCompteSelect();
  if (compteId) document.getElementById('ptCompteId').value = compteId;
  ['ptNom','ptTicker','ptQte','ptPrix','ptCours'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('ptFrais').value = '0';
  document.getElementById('ptFxFrais').value = '0.25';
  document.getElementById('ptTer').value = '0';
  document.getElementById('ptTtf').checked = false;
  document.getElementById('ptDevise').value = 'EUR';
  document.getElementById('ptDate').value = today();
  document.getElementById('ptCoursMeta').textContent = '';
  document.getElementById('ptAchatFields').style.display = 'block'; // 1er achat saisi avec la position
  document.getElementById('ptChange').value = ''; document.getElementById('ptChange').dataset.saisi = '';
  document.getElementById('ptCompteSource').innerHTML = peaCompteOptions('', ACHAT_SANS_COMPTE);
  toggleFxFraisField();
  openModal('modalPeaTitre');
}
function openEditPeaTitre(id) {
  const t = state.peaTitres.find(x=>x.id===id);
  if (!t) return;
  document.getElementById('peaTitreModalTitle').textContent = 'Modifier la position';
  document.getElementById('ptEditId').value = t.id;
  populatePeaCompteSelect();
  document.getElementById('ptCompteId').value = t.compteId||'';
  document.getElementById('ptNom').value = t.nom;
  document.getElementById('ptTicker').value = t.ticker||'';
  document.getElementById('ptDevise').value = t.devise||'EUR';
  document.getElementById('ptTer').value = t.ter||0;
  document.getElementById('ptTtf').checked = !!t.ttf;
  document.getElementById('ptCours').value = (t.cours===null||t.cours===undefined)?'':t.cours;
  document.getElementById('ptCoursMeta').textContent = t.coursDate ? `Dernière MàJ cours : ${t.coursDate}${t.coursSource?' · '+t.coursSource:''}` : '';
  document.getElementById('ptAchatFields').style.display = 'none'; // les achats se gèrent dans le détail de la position
  toggleFxFraisField();
  openModal('modalPeaTitre');
}
function savePeaTitre() {
  const editId   = document.getElementById('ptEditId').value;
  const compteId = document.getElementById('ptCompteId').value;
  const nom      = document.getElementById('ptNom').value.trim();
  const ticker   = document.getElementById('ptTicker').value.trim().toUpperCase();
  const devise   = document.getElementById('ptDevise').value;
  const ter      = parseFloat(document.getElementById('ptTer').value)||0;
  const ttf      = document.getElementById('ptTtf').checked;
  const coursRaw = document.getElementById('ptCours').value;
  const cours    = coursRaw!=='' ? parseFloat(coursRaw) : null;
  if (!compteId){notify('Sélectionnez un compte',true);return;}
  if (!nom){notify('Nom du titre requis',true);return;}

  if (editId) {
    const t = state.peaTitres.find(x=>x.id===editId);
    if (t) Object.assign(t,{compteId,nom,ticker,devise,ter,ttf,cours});
  } else {
    const quantite = parseFloat(document.getElementById('ptQte').value)||0;
    const prix     = parseFloat(document.getElementById('ptPrix').value)||0;
    if (quantite<=0||prix<=0){notify('Quantité et prix d\'achat requis',true);return;}
    const pos = {id:uid(), compteId, nom, ticker, devise, ter, ttf, cours, coursDate:null, coursSource:null, achats:[{
      id:uid(), date:document.getElementById('ptDate').value||today(), quantite, prix,
      frais:parseFloat(document.getElementById('ptFrais').value)||0,
      fxFraisPct:parseFloat(document.getElementById('ptFxFrais').value)||0
    }]};
    if (devise!=='EUR' && estDeviseConnue(devise)) { const ch = lireTaux('ptChange'); if (ch) pos.achats[0].change = ch; }
    state.peaTitres.push(pos);
    peaSyncAchat(pos, pos.achats[0], document.getElementById('ptCompteSource').value || null);
    peaExpanded.add(pos.id);
  }
  closeModal('modalPeaTitre');
  notify(editId?'Position modifiée':'Position ajoutée');
  renderAll();
}
function deletePeaTitre(id) {
  if (!confirm('Supprimer cette position et tous ses achats, ventes et dividendes ?')) return;
  const t = state.peaTitres.find(x=>x.id===id);
  if (t) peaDelierBudget(t);
  state.peaTitres = state.peaTitres.filter(t=>t.id!==id);
  peaExpanded.delete(id);
  renderAll();
}
function togglePeaPosition(id) {
  if (peaExpanded.has(id)) peaExpanded.delete(id); else peaExpanded.add(id);
  renderPeaComptesList();
}

// ═══════════════════════════════════════
//  ACHATS (niveau 2)
// ═══════════════════════════════════════
function openAddPeaAchat(posId) {
  const t = state.peaTitres.find(x=>x.id===posId);
  if (!t) return;
  document.getElementById('peaAchatModalTitle').textContent = 'Nouvel achat';
  document.getElementById('paTitreId').value = posId;
  document.getElementById('paEditId').value = '';
  document.getElementById('paTitreLabel').textContent = t.nom + (t.ticker?` · ${t.ticker}`:'');
  document.getElementById('paDate').value = today();
  document.getElementById('paQte').value = '';
  const c = peaCoursActuel(t);
  document.getElementById('paPrix').value = c>0 ? c : ''; // pré-rempli avec le cours connu, modifiable
  document.getElementById('paFrais').value = '0';
  document.getElementById('paFxFrais').value = '0.25';
  document.getElementById('paDeleteBtn').style.display = 'none';
  document.getElementById('paCompte').innerHTML = peaCompteOptions('', ACHAT_SANS_COMPTE);
  fxFormInit('pa', t, null);
  openModal('modalPeaAchat');
}
function openEditPeaAchat(posId, achatId) {
  const t = state.peaTitres.find(x=>x.id===posId);
  const a = t && peaAchats(t).find(x=>x.id===achatId);
  if (!a) return;
  document.getElementById('peaAchatModalTitle').textContent = 'Modifier l\'achat';
  document.getElementById('paTitreId').value = posId;
  document.getElementById('paEditId').value = achatId;
  document.getElementById('paTitreLabel').textContent = t.nom + (t.ticker?` · ${t.ticker}`:'');
  document.getElementById('paDate').value = a.date||today();
  document.getElementById('paQte').value = a.quantite;
  document.getElementById('paPrix').value = a.prix;
  document.getElementById('paFrais').value = a.frais||0;
  document.getElementById('paFxFrais').value = a.fxFraisPct!==undefined ? a.fxFraisPct : 0.25;
  document.getElementById('paDeleteBtn').style.display = 'inline-block';
  const opA = peaOpLiee('_peaAchatId', a.id);
  document.getElementById('paCompte').innerHTML = peaCompteOptions(opA ? opA.compteId : '', ACHAT_SANS_COMPTE);
  fxFormInit('pa', t, a);
  openModal('modalPeaAchat');
}
function savePeaAchat() {
  const posId   = document.getElementById('paTitreId').value;
  const editId  = document.getElementById('paEditId').value;
  const t = state.peaTitres.find(x=>x.id===posId);
  if (!t) return;
  const quantite = parseFloat(document.getElementById('paQte').value)||0;
  const prix     = parseFloat(document.getElementById('paPrix').value)||0;
  if (quantite<=0||prix<=0){notify('Quantité et prix d\'achat requis',true);return;}
  const achat = {
    id: editId||uid(),
    date: document.getElementById('paDate').value||today(),
    quantite, prix,
    frais: parseFloat(document.getElementById('paFrais').value)||0,
    fxFraisPct: parseFloat(document.getElementById('paFxFrais').value)||0
  };
  if (t.devise && t.devise!=='EUR' && estDeviseConnue(t.devise)) { const ch = lireTaux('paChange'); if (ch) achat.change = ch; }
  if (!Array.isArray(t.achats)) t.achats = [];
  if (editId) {
    const idx = t.achats.findIndex(x=>x.id===editId);
    if (idx>=0) t.achats[idx] = achat;
  } else {
    t.achats.push(achat);
  }
  peaSyncAchat(t, achat, document.getElementById('paCompte').value || null);
  peaExpanded.add(posId);
  closeModal('modalPeaAchat');
  notify(editId?'Achat modifié':'Achat ajouté');
  renderAll();
}
function deletePeaAchat(posId, achatId) {
  const t = state.peaTitres.find(x=>x.id===posId);
  if (!t) return;
  const dernier = peaAchats(t).length<=1;
  if (!confirm(dernier ? 'C\'est le dernier achat : la position sera supprimée. Continuer ?' : 'Supprimer cet achat ?')) return;
  t.achats = peaAchats(t).filter(a=>a.id!==achatId);
  state.budget = state.budget.filter(b=>b._peaAchatId!==achatId); // le débit lié disparaît avec l'achat
  if (!t.achats.length) { peaDelierBudget(t); state.peaTitres = state.peaTitres.filter(x=>x.id!==posId); peaExpanded.delete(posId); }
  closeModal('modalPeaAchat');
  renderAll();
}

// ═══════════════════════════════════════
//  CALCULS : coût d'un achat, agrégat d'une position
// ═══════════════════════════════════════
function peaAchatCout(t, a) {
  const brutDevise = (a.quantite||0)*(a.prix||0);
  const brut = brutDevise*peaTaux(t, a); // en euros
  const fx = (t.devise && t.devise!=='EUR') ? brut*((a.fxFraisPct||0)/100) : 0;
  const ttf = t.ttf ? brut*TTF_RATE : 0;
  const courtage = a.frais||0;
  return {brutDevise, brut, fx, ttf, courtage, frais:courtage+fx+ttf, investi:brut+courtage+fx+ttf};
}
function peaPositionRow(t) {
  const compte = state.peaComptes.find(c=>c.id===t.compteId);
  const coursActuel = peaCoursActuel(t), coursEur = peaCoursEur(t);
  const achats = [...peaAchats(t)].sort((a,b)=>(b.date||'').localeCompare(a.date||'')).map(a=>{
    const c = peaAchatCout(t,a);
    const valeur = a.quantite*coursEur;
    const pv = valeur - c.investi;
    return {a, ...c, valeur, pv, pvPct:c.investi>0?pv/c.investi*100:0};
  });
  const sum = k => achats.reduce((s,x)=>s+x[k],0);
  // Quantité et prix de revient après ventes (PMP) : voir peaCalc().
  const calc = peaCalc(t);
  const quantite = calc.qty, montantBrut = calc.baseBrute, investi = calc.base;
  const totalAchete = sum('investi');
  const fxFrais = sum('fx'), ttfFrais = sum('ttf'), fraisCourtage = sum('courtage');
  const fraisVentes = peaVentes(t).reduce((s,v)=>s+(v.frais||0),0);
  const totalFrais = sum('frais') + fraisVentes;
  const valeur = quantite*coursEur;
  const pv = valeur - investi;
  const pvPct = investi>0 ? pv/investi*100 : 0;
  const dividendes = peaDividendes(t).reduce((s,d)=>s+(d.montant||0),0);
  const fiscal = getCompteFiscalInfo(compte);
  const impotEstime = Math.max(0,pv)*fiscal.rate;
  const garde = peaFraisCourus(t, compte?.gardePct), terCumul = peaFraisCourus(t, t.ter).total;
  return {t, compte, achats, quantite, montantBrut, fxFrais, ttfFrais, fraisCourtage, fraisVentes, totalFrais, investi, totalAchete,
    realise: calc.realise, parVente: calc.parVente, dividendes, solde: quantite===0 && peaVentes(t).length>0,
    pruBrut: quantite>0?montantBrut/quantite:0, pruNet: quantite>0?investi/quantite:0,
    coursActuel, coursEur, tauxManquant: peaTauxManquant(t), valeur, terAnnuel:valeur*((t.ter||0)/100), terCumul,
    gardeCumul:garde.total, gardeFlux:garde.flux, gardeAnnuel:valeur*((compte?.gardePct||0)/100), pv, pvPct, fiscal, impotEstime,
    pvNetteFiscale: pv - (pv>0?impotEstime:0)};
}

// ═══════════════════════════════════════
//  RENDU
// ═══════════════════════════════════════
function renderPeaAchatsDetail(r) {
  const t = r.t;
  const mono = 'font-family:var(--font-mono)';
  const lignes = r.achats.map(x=>`
    <tr>
      <td>${esc(x.a.date||'—')}</td>
      <td style="${mono}">${fmtQte(x.a.quantite)}</td>
      <td style="${mono}" title="${t.devise!=='EUR'&&x.a.change?'Taux : '+x.a.change+' € / '+t.devise:''}">${fmtDevise(x.a.prix, t.devise)}</td>
      <td style="${mono};color:var(--red)">${fmt(x.courtage)}</td>
      <td style="${mono};color:var(--red)">${t.devise!=='EUR'?fmt(x.fx):'—'}</td>
      <td style="${mono};color:var(--red)">${t.ttf?fmt(x.ttf):'—'}</td>
      <td class="gold">${fmt(x.investi)}</td>
      <td class="blue">${fmt(x.valeur)}</td>
      <td class="${x.pv>=0?'green':'red'}">${x.pv>=0?'+':''}${fmt(x.pv)}</td>
      <td class="${x.pvPct>=0?'green':'red'}">${x.pvPct>=0?'+':''}${fmtPct(x.pvPct,1)}</td>
      <td><div class="row-actions">
        <button class="icon-btn" onclick="openEditPeaAchat('${t.id}','${x.a.id}')" title="Modifier l'achat">${ic('pencil')}</button>
        <button class="icon-btn del" onclick="deletePeaAchat('${t.id}','${x.a.id}')" title="Supprimer l'achat">${ic('x')}</button>
      </div></td>
    </tr>`).join('');
  return `<tr><td colspan="13" style="padding:4px 12px 14px;background:transparent">
    <div style="background:var(--bg4);border-radius:8px;padding:12px 14px">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
        <span class="card-title">Achats — ${esc(t.nom)} (${r.achats.length})</span>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn" style="padding:6px 12px;font-size:10px" onclick="openPeaVente('${t.id}')" ${r.quantite>0?'':'disabled'}>${ic('arrow-down-right')} Vente</button>
          <button class="btn" style="padding:6px 12px;font-size:10px" onclick="openPeaDividende('${t.id}')">${ic('banknote')} Dividende</button>
          <button class="btn btn-gold" style="padding:6px 12px;font-size:10px" onclick="openAddPeaAchat('${t.id}')">+ Achat</button>
        </div>
      </div>
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Qté</th><th>Prix</th><th>Courtage</th><th>Change</th><th>TTF</th><th>Investi</th><th>Valeur</th><th>+/−</th><th>%</th><th></th></tr></thead>
        <tbody>${lignes}</tbody>
      </table></div>
      ${(peaVentes(t).length || peaDividendes(t).length) ? `
      <div class="card-title" style="margin:14px 0 6px">Ventes &amp; dividendes</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Date</th><th>Type</th><th>Détail</th><th>Montant</th><th>+/− réalisée</th><th></th></tr></thead>
        <tbody>${peaMouvementsRows([t], r.parVente, false)}</tbody>
      </table></div>` : ''}
      ${r.achats.length>1 && peaVentes(t).length ? '<p class="form-hint" style="margin-top:8px">Après une vente, la valeur et la plus-value par achat ci-dessus portent sur les quantités achetées ; le total de la position suit la méthode du prix moyen pondéré.</p>' : ''}
    </div>
  </td></tr>`;
}

function renderPeaComptesList() {
  const container = document.getElementById('peaComptesList');
  if (!state.peaComptes.length) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);font-family:var(--font-mono)">Aucun compte. Cliquez sur "+ Ajouter un compte" pour commencer.</div>';
    return;
  }
  container.innerHTML = state.peaComptes.map(c=>{
    const rows = state.peaTitres.filter(t=>t.compteId===c.id).map(peaPositionRow).sort((a,b)=>b.valeur-a.valeur);
    const investi = rows.reduce((s,r)=>s+r.investi,0);
    const valeur  = rows.reduce((s,r)=>s+r.valeur,0);
    const pv      = valeur-investi;
    const pvPct   = investi>0?(pv/investi*100):0;
    // Plafond légal = versements (pas le prix de revient, qui inclut le produit des ventes réinvesti) : js/plafonds.js
    const versements = c.plafond>0 ? peaVersements(c.id) : 0;
    const plafondPct = c.plafond>0?Math.min(100,versements/c.plafond*100):0;
    const terAnnuelTotal = rows.reduce((s,r)=>s+r.terAnnuel,0);
    const gardeCumul = rows.reduce((s,r)=>s+r.gardeCumul,0), gardeAnnuel = rows.reduce((s,r)=>s+r.gardeAnnuel,0);
    const cinqAns = c.type!=='CTO' ? peaCinqAns(c) : null;
    const especes = peaEspeces(c.id);
    const tri = triCompte(c.id);
    const mono = 'font-family:var(--font-mono)';
    const body = rows.length ? rows.map(r=>{
      const open = peaExpanded.has(r.t.id);
      return `
      <tr style="cursor:pointer" onclick="togglePeaPosition('${r.t.id}')" title="Cliquer pour voir / ajouter des achats">
        <td style="width:22px;color:var(--text3)">${ic(open?'chevron-down':'chevron-right')}</td>
        <td class="highlight" style="min-width:170px">${esc(r.t.nom)}<div style="font-family:var(--font-mono);font-size:9px;color:var(--text3)">${r.t.ticker?esc(r.t.ticker)+' · ':''}${r.t.devise!=='EUR'?esc(r.t.devise)+' · ':''}${r.achats.length} achat${r.achats.length>1?'s':''}${peaVentes(r.t).length?` · ${peaVentes(r.t).length} vente${peaVentes(r.t).length>1?'s':''}`:''}${r.dividendes>0?` · div. ${fmt(r.dividendes,0)}`:''}${r.solde?' · <span class="badge badge-gray">Soldée</span>':''}</div></td>
        <td style="${mono}">${fmtQte(r.quantite)}</td>
        <td style="${mono}">${fmt(r.pruBrut)}</td>
        <td style="${mono};color:var(--gold)" title="Courtage ${fmt(r.fraisCourtage)} + Change ${fmt(r.fxFrais)} + TTF ${fmt(r.ttfFrais)}">${fmt(r.pruNet)}</td>
        <td style="${mono};color:var(--red)" title="Courtage ${fmt(r.fraisCourtage)} · Change ${fmt(r.fxFrais)} · TTF ${fmt(r.ttfFrais)} · Frais de vente ${fmt(r.fraisVentes)}${r.gardeCumul>0?` · Droits de garde (estimés) ${fmt(r.gardeCumul)}`:''}${r.terCumul>0?`\nFrais de l'ETF (TER) ≈ ${fmt(r.terCumul)} depuis l'achat : déjà déduits du cours, non comptés ici`:''}">${fmt(r.totalFrais + r.gardeCumul)}</td>
        <td class="gold">${fmt(r.investi)}</td>
        <td style="${mono}" title="${r.t.devise!=='EUR'?'≈ '+fmt(r.coursEur)+' au taux du jour':''}">${fmtDevise(r.coursActuel, r.t.devise)}${r.tauxManquant?` <span class="badge badge-red" title="Taux ${esc(r.t.devise)} inconnu : valeur non convertie">taux ?</span>`:''}</td>
        <td class="blue">${fmt(r.valeur)}</td>
        <td class="${r.pv>=0?'green':'red'}">${r.pv>=0?'+':''}${fmt(r.pv)}</td>
        <td class="${r.pvPct>=0?'green':'red'}">${r.pvPct>=0?'+':''}${fmtPct(r.pvPct,1)}</td>
        <td style="${mono};color:var(--red)">${r.pv>0?'−'+fmt(r.impotEstime):'—'}</td>
        <td><div class="row-actions">
          <button class="icon-btn" onclick="event.stopPropagation();fetchPeaTitreCours('${r.t.id}')" title="Actualiser le cours (API)">${ic('refresh')}</button>

          <button class="icon-btn" onclick="event.stopPropagation();openEditPeaTitre('${r.t.id}')" title="Modifier la position / le cours">${ic('pencil')}</button>
          <button class="icon-btn del" onclick="event.stopPropagation();deletePeaTitre('${r.t.id}')" title="Supprimer la position">${ic('x')}</button>
        </div></td>
      </tr>${open?renderPeaAchatsDetail(r):''}`;
    }).join('') : '<tr><td colspan="13" style="text-align:center;color:var(--text3);padding:16px">Aucune position dans ce compte</td></tr>';

    return `<div class="immo-card" data-acc="pea:${c.id}">
      <div class="immo-card-header">
        <div>
          <div class="immo-prop-title">${ic('briefcase')} ${esc(c.nom)} <span class="badge ${c.type==='CTO'?'badge-blue':'badge-gold'}" style="margin-left:6px">${compteTypeLabel(c.type)}</span></div>
          ${c.banque?`<div style="font-family:var(--font-mono);font-size:11px;color:var(--text3);margin-top:4px">${ic('bank')} ${esc(c.banque)} · Courtage ${fmtPct(c.courtagePct||0)} · Garde ${fmtPct(c.gardePct||0)}/an</div>`:''}
        </div>
        <div style="display:flex;gap:6px;align-items:center">
          <button class="btn" style="padding:6px 12px;font-size:10px" onclick="openAddPeaTitre('${c.id}')">+ Position</button>
          <button class="icon-btn" onclick="openTransfert(null,{dst:'p:${c.id}'})" title="Virement d'espèces depuis ou vers un autre compte">${ic('transfer')}</button>
          <button class="icon-btn" onclick="openEditPeaCompte('${c.id}')" title="Modifier le compte">${ic('pencil')}</button>
          <button class="icon-btn del" onclick="deletePeaCompte('${c.id}')" title="Supprimer le compte">${ic('x')}</button>
        </div>
      </div>
      <div class="immo-metrics m7">
        <div class="immo-metric"><div class="immo-metric-label">Investi</div><div class="immo-metric-val" style="color:var(--gold)">${fmt(investi)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Valeur</div><div class="immo-metric-val" style="color:var(--blue)">${fmt(valeur)}</div></div>
        <div class="immo-metric" title="Argent présent sur le compte-titres et non investi : virements entrants, ventes et dividendes non rapatriés, moins les achats payés avec. Compté dans le patrimoine. Pour l'augmenter : virement vers « ${esc(c.nom)} (espèces) ».">
          <div class="immo-metric-label">Espèces</div><div class="immo-metric-val">${fmt(especes)}</div>
          <div style="font-size:10px;color:var(--text3);margin-top:2px">total ${fmt(valeur+especes,0)} · <a href="#" onclick="event.preventDefault();openTransfert(null,{dst:'p:${c.id}'})">+ verser</a></div></div>
        <div class="immo-metric"><div class="immo-metric-label">+/−</div><div class="immo-metric-val" style="color:${pv>=0?'var(--green)':'var(--red)'}">${pv>=0?'+':''}${fmt(pv)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Perf.</div><div class="immo-metric-val" style="color:${pvPct>=0?'var(--green)':'var(--red)'}">${pvPct>=0?'+':''}${fmtPct(pvPct,1)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label" title="Taux de rendement interne : tient compte des dates des achats, ventes et dividendes">TRI /an</div><div class="immo-metric-val" style="color:${tri===null?'var(--text3)':tri>=0?'var(--green)':'var(--red)'}">${tri===null?'—':(tri>=0?'+':'')+fmtPct(tri*100,1)}</div></div>
        <div class="immo-metric" title="Frais de gestion des ETF (TER) : prélevés chaque jour par le fonds sur sa valeur, ils sont déjà inclus dans le cours et donc dans le +/− affiché. Ce n'est pas une perte à ajouter."><div class="immo-metric-label">Frais ETF (TER)</div><div class="immo-metric-val" style="color:var(--text2)">${terAnnuelTotal>0?'≈ '+fmt(terAnnuelTotal,0)+'/an':'—'}</div><div style="font-size:10px;color:var(--text3);margin-top:2px">${terAnnuelTotal>0?'déjà inclus dans le cours':'aucun ETF avec TER'}</div></div>
      </div>
      ${gardeAnnuel>0||gardeCumul>0?`<div class="form-hint" style="margin:-4px 0 6px">${ic('coins')} Droits de garde (${fmtPct(c.gardePct||0)}/an) : ≈ <strong>${fmt(gardeAnnuel,0)}/an</strong> au niveau actuel, ≈ ${fmt(gardeCumul)} depuis le premier achat (estimés sur le prix de revient ; comptés dans la colonne « Frais totaux » et le TRI).</div>`:''}
      ${cinqAns?`<div class="form-hint" style="margin:-4px 0 10px">${ic('calendar')} ${cinqAns.atteint
        ? `PEA de plus de 5 ans (depuis le ${fmtDateFr(cinqAns.dateCinqAns)}) : les gains retirés ne supportent que les prélèvements sociaux (18,6 %).`
        : `Cap des 5 ans le <strong>${fmtDateFr(cinqAns.dateCinqAns)}</strong> (${cinqAns.resteTexte}) : avant, un retrait clôture le plan et les gains sont taxés à 31,4 %.`}${cinqAns.estimee?` <a href="#" onclick="event.preventDefault();openEditPeaCompte('${c.id}')">Date estimée d'après le premier achat : renseigner la date d'ouverture</a>`:''}</div>`:''}
      ${c.plafond?`<div style="margin-bottom:10px">
        <div class="fire-label"><span>Versements (plafond)</span><span>${fmt(versements,0)} / ${fmt(c.plafond,0)}</span></div>
        <div class="fire-bar-wrap"><div class="fire-bar" style="width:${plafondPct}%"></div></div>
      </div>`:''}
      <div class="table-wrap">
        <table>
          <thead><tr><th></th><th>Titre</th><th>Qté</th><th>PRU brut</th><th>PRU net</th><th>Frais totaux</th><th>Investi</th><th>Cours actuel</th><th>Valeur</th><th>+/−</th><th>%</th><th>Impôt est.</th><th></th></tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>
    </div>`;
  }).join('');
}

function renderPeaPortefeuille() {
  const toutes = (state.peaTitres||[]).map(peaPositionRow);
  const rows = toutes.filter(r=>r.quantite>0); // positions soldées : hors répartition, mais comptées dans le réalisé
  const totalInvesti = rows.reduce((s,r)=>s+r.investi,0);
  const totalValeur  = rows.reduce((s,r)=>s+r.valeur,0);
  const totalRealise = toutes.reduce((s,r)=>s+r.realise,0);
  const totalDiv     = toutes.reduce((s,r)=>s+r.dividendes,0);
  const totalAchete  = toutes.reduce((s,r)=>s+r.totalAchete,0);
  const signe = v => (v>=0?'+':'')+fmt(v);
  const colorer = (el, v) => { el.className = 'card-value '+(v>=0?'green':'red'); };

  document.getElementById('pkpi-investi').textContent = fmt(totalInvesti);
  document.getElementById('pkpi-valeur').textContent  = fmt(totalValeur);
  const pvTotal = totalValeur-totalInvesti;
  const pvEl = document.getElementById('pkpi-pv');
  pvEl.textContent = signe(pvTotal); colorer(pvEl, pvTotal);
  const pvSub = document.getElementById('pkpi-perf-sub');
  if (pvSub) pvSub.textContent = totalInvesti>0 ? `${pvTotal>=0?'+':''}${fmtPct(pvTotal/totalInvesti*100,1)} · brute de fiscalité` : 'Brute de fiscalité';
  const realEl = document.getElementById('pkpi-realise');
  if (realEl) { realEl.textContent = signe(totalRealise); colorer(realEl, totalRealise); }
  const divEl = document.getElementById('pkpi-dividendes');
  if (divEl) divEl.textContent = fmt(totalDiv);
  const divSub = document.getElementById('pkpi-dividendes-sub');
  if (divSub) {
    const an = String(currentYear());
    const cetteAnnee = (state.peaTitres||[]).reduce((s,t)=>s+peaDividendes(t).filter(d=>(d.date||'').startsWith(an)).reduce((a,d)=>a+(d.montant||0),0),0);
    divSub.textContent = `dont ${fmt(cetteAnnee)} en ${an}`;
  }
  // Performance totale = (latente + réalisée + dividendes) / tout ce qui a été investi (achats, frais inclus).
  const perfEl = document.getElementById('pkpi-perf');
  const totalGarde = toutes.reduce((s,r)=>s+r.gardeCumul,0);
  const gainTotal = pvTotal + totalRealise + totalDiv - totalGarde;
  const perfPct = totalAchete>0 ? gainTotal/totalAchete*100 : 0;
  perfEl.textContent = (perfPct>=0?'+':'')+fmtPct(perfPct,1);
  perfEl.title = `Gain total : ${signe(gainTotal)} sur ${fmt(totalAchete)} investis depuis le début${totalGarde>0?` (droits de garde estimés déduits : ${fmt(totalGarde)})`:''}`;
  colorer(perfEl, perfPct);

  // Un instantané par jour de la valeur totale du portefeuille — base de l'historique.
  recordPrice('__pea_portefeuille__', totalValeur, today());

  // Donut allocation par position (tous comptes confondus)
  if (chartPeaTitres){chartPeaTitres.destroy();chartPeaTitres=null;}
  const ctx = document.getElementById('chartPeaTitres');
  const palette = [cssVar('--gold','#5b8def'),'#22c55e','#f59e0b','#8b7cf6','#06b6d4','#ec4899','#84cc16','#ef4444','#14b8a6','#f97316'];
  if (ctx && rows.length) {
    chartPeaTitres = new Chart(ctx.getContext('2d'),{
      type:'doughnut',
      data:{labels:rows.map(r=>r.t.nom),datasets:[{data:rows.map(r=>r.valeur),backgroundColor:rows.map((_,i)=>palette[i%palette.length]),borderWidth:0}]},
      options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:false},tooltip:{callbacks:{label:ctx=>` ${ctx.label}: ${fmt(ctx.raw)}`}}},cutout:'62%'}
    });
  }
  document.getElementById('peaTitresList').innerHTML = rows.length ? rows.map((r,i)=>`
    <div class="alloc-row">
      <div><span class="alloc-dot" style="background:${palette[i%palette.length]}"></span>${esc(r.t.nom)}</div>
      <div style="font-family:var(--font-mono);font-size:12px">${fmtPct(totalValeur>0?r.valeur/totalValeur*100:0,0)} <span style="color:var(--text3);margin-left:8px">${fmt(r.valeur)}</span></div>
    </div>`).join('') : '<div style="color:var(--text3);font-size:13px">Aucune position</div>';

  document.getElementById('peaTitresBreakdown').innerHTML = rows.length ? rows.map(r=>`
    <div class="alloc-row">
      <div>
        <div style="color:var(--text)">${esc(r.t.nom)}</div>
        <div style="color:var(--text3);font-family:var(--font-mono);font-size:10px">${fmtQte(r.quantite)} × ${fmtDevise(r.coursActuel, r.t.devise)}</div>
      </div>
      <div style="text-align:right">
        <div style="font-family:var(--font-mono);color:${r.pv>=0?'var(--green)':'var(--red)'}">${r.pv>=0?'+':''}${fmt(r.pv)}</div>
        <div style="font-family:var(--font-mono);font-size:10px;color:${r.pvPct>=0?'var(--green)':'var(--red)'}">${r.pvPct>=0?'+':''}${fmtPct(r.pvPct,1)}</div>
      </div>
    </div>`).join('') : '<div style="color:var(--text3);font-size:13px">Aucune position pour le moment</div>';

  renderPeaComptesList();
  renderInvAv();
  renderPeaHistorique();
  renderPeaEvolution();
  renderPeaMouvements(toutes);
  renderPerformance();     // js/performance.js
  renderInvFrais();        // js/inv-frais.js
  renderInvGeo();          // js/inv-geo.js
  renderReequilibrage();
}

// ── Sous-onglets de la page Investissements ──
function showInvTab(id, el) {
  showSubTab('simu_pea', id, el);
  // Un graphique Chart.js créé dans un onglet masqué reste vide : on le redessine une fois l'onglet visible.
  if (id==='inv-frais') renderInvFrais();
}

// ── Assurance-vie, PEL, crypto & autres investissements non cotés ──
// Ces lignes vivent dans state.actifs (catégorie 'semiliquide') : affichées ici aussi, sans duplication.
function renderInvAv() {
  const tbody = document.getElementById('invAvTbody');
  if (!tbody) return;
  const items = state.actifs.filter(a=>a.category==='semiliquide');
  tbody.innerHTML = items.length ? items.map(a=>{
    const rNet = taxNet(a.taux||0, a.fiscal||'exonere');
    return `<tr>
      <td class="highlight">${esc(a.label)}</td>
      <td class="gold">${fmt(a.valeur)}</td>
      <td style="color:var(--green);font-family:var(--font-mono)">${a.mensuel>0?'+'+fmt(a.mensuel)+'/m':'—'}</td>
      <td>${fmtPct(a.taux||0)}</td>
      <td>${fiscalLabel(a.fiscal||'exonere')}</td>
      <td class="green">${fmtPct(rNet)}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:16px">Aucune ligne — ajoutez une assurance-vie, un PEL ou un autre investissement depuis Patrimoine</td></tr>';
}

// ── Historique de la valeur du portefeuille PEA/CTO ──
function renderPeaHistorique() {
  const wrap = document.getElementById('peaHistoWrap');
  if (!wrap) return;
  const hist = (state.priceHistory||[]).filter(p=>p.id==='__pea_portefeuille__').sort((a,b)=>a.date.localeCompare(b.date));
  if (hist.length < 2) {
    wrap.innerHTML = `
      <div class="empty-state">
        <div class="empty-state-icon">${ic('history')}</div>
        <div class="empty-state-title">L'historique se construit</div>
        <div class="empty-state-text">Chaque ouverture de cette page enregistre la valeur du jour de votre portefeuille. Revenez régulièrement pour suivre son évolution réelle.</div>
      </div>`;
    return;
  }
  const ordered = [...hist].reverse(); // plus récent en premier
  const rows = ordered.map((p,i)=>{
    const prev = ordered[i+1];
    const variation = prev ? p.valeur - prev.valeur : null;
    return `<tr>
      <td>${new Date(p.date+'T00:00:00').toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'numeric'})}</td>
      <td class="blue">${fmt(p.valeur)}</td>
      <td class="${variation===null?'':(variation>=0?'green':'red')}">${variation===null?'—':(variation>=0?'+':'')+fmt(variation)}</td>
    </tr>`;
  }).join('');
  wrap.innerHTML = `
    <div class="table-wrap" style="max-height:420px;overflow-y:auto">
      <table>
        <thead><tr><th>Date</th><th>Valeur du portefeuille</th><th>Variation</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

// ═══════════════════════════════════════
//  VENTES & DIVIDENDES
//  position.ventes[]     = {id, date, quantite, prix, frais}
//  position.dividendes[] = {id, date, montant}  (montant net perçu)
//  Facultativement crédités sur un compte courant :
//    - vente    → virement entrant (compteId null, compteDestId = compte) : ni revenu ni dépense,
//                 le compte monte de ce que les titres valaient → patrimoine net cohérent ;
//    - dividende → revenu « Dividendes » du Budget.
//  L'opération de Budget liée porte _peaVenteId / _peaDivId et ne se modifie que depuis ici.
// ═══════════════════════════════════════
function togglePeaToolsMenu(e) { toggleSimpleMenu(e, 'peaToolsMenu'); }

const peaOpLiee = (champ, id) => state.budget.find(b=>b[champ]===id);
function peaCompteOptions(selected, aucun='— Reste sur le compte-titres (espèces) —') {
  return `<option value="">${aucun}</option>`
    + state.comptes.map(c=>`<option value="${esc(c.id)}"${c.id===selected?' selected':''}>${esc(c.label)}</option>`).join('');
}
// Crée, met à jour ou retire l'opération de Budget liée à un mouvement.
function peaSyncBudget(champ, id, compteId, op) {
  const existante = peaOpLiee(champ, id);
  if (!compteId) { if (existante) state.budget = state.budget.filter(b=>b!==existante); return; }
  const data = {...op, [champ]:id};
  if (existante) Object.assign(existante, data); else state.budget.push({id:uid(), ...data});
}
// Achat payé depuis un compte courant : débit lié (virement sortant « Achat de titres »), tenu à jour.
const ACHAT_SANS_COMPTE = '— Espèces du compte-titres / virement déjà saisi —';
function peaSyncAchat(t, a, compteId) {
  peaSyncBudget('_peaAchatId', a.id, compteId, {label:`Achat ${t.nom}`, categ:'Achat de titres',
    montant:Math.round(peaAchatCout(t, a).investi*100)/100, type:'virement', date:a.date, compteId, compteDestId:null});
}
// Position supprimée : les opérations déjà passées sur les comptes restent (l'argent a bien été versé),
// mais redeviennent des opérations ordinaires, modifiables dans le Budget.
function peaDelierBudget(t) {
  const ids = new Set([...peaVentes(t).map(v=>v.id), ...peaDividendes(t).map(d=>d.id), ...peaAchats(t).map(a=>a.id)]);
  state.budget.forEach(b=>{
    if (ids.has(b._peaAchatId)) delete b._peaAchatId;
    if (ids.has(b._peaVenteId)) delete b._peaVenteId;
    if (ids.has(b._peaDivId)) delete b._peaDivId;
  });
}

function openPeaVente(posId, venteId) {
  const t = state.peaTitres.find(x=>x.id===posId);
  if (!t) return;
  const v = venteId ? peaVentes(t).find(x=>x.id===venteId) : null;
  const op = v ? peaOpLiee('_peaVenteId', v.id) : null;
  document.getElementById('pvModalTitle').textContent = v ? 'Modifier la vente' : 'Vente de titres';
  document.getElementById('pvTitreId').value = posId;
  document.getElementById('pvEditId').value = v ? v.id : '';
  document.getElementById('pvTitreLabel').textContent = t.nom + (t.ticker?` · ${t.ticker}`:'');
  document.getElementById('pvDate').value = v ? v.date : today();
  document.getElementById('pvQte').value = v ? v.quantite : '';
  document.getElementById('pvPrix').value = v ? v.prix : (peaCoursActuel(t)||'');
  document.getElementById('pvFrais').value = v ? (v.frais||0) : 0;
  document.getElementById('pvCompte').innerHTML = peaCompteOptions(op ? op.compteDestId : (v ? '' : (state.comptes[0]?.id||'')));
  document.getElementById('pvDeleteBtn').style.display = v ? 'inline-block' : 'none';
  fxFormInit('pv', t, v);
  updatePeaVenteInfo();
  openModal('modalPeaVente');
}
function updatePeaVenteInfo() {
  const t = state.peaTitres.find(x=>x.id===document.getElementById('pvTitreId').value);
  const info = document.getElementById('pvInfo');
  if (!t || !info) return;
  const editId = document.getElementById('pvEditId').value;
  const date = document.getElementById('pvDate').value || today();
  const avant = peaCalc(t, date, editId);
  const q = parseFloat(document.getElementById('pvQte').value)||0;
  const prix = parseFloat(document.getElementById('pvPrix').value)||0;
  const frais = parseFloat(document.getElementById('pvFrais').value)||0;
  const pmp = avant.qty>0 ? avant.base/avant.qty : 0;
  const produit = peaVenteProduit(t, {quantite:q, prix, frais, change:lireTaux('pvChange')}), pv = produit - pmp*Math.min(q, avant.qty);
  info.innerHTML = `Détenus à cette date : <strong>${fmtQte(avant.qty)}</strong> · prix de revient moyen ${fmt(pmp)}`
    + (q>0 ? `<br>Produit net : <strong>${fmt(produit)}</strong> · plus-value réalisée : <strong style="color:${pv>=0?'var(--green)':'var(--red)'}">${pv>=0?'+':''}${fmt(pv)}</strong>` : '')
    + (q > avant.qty + 1e-9 ? '<br><span style="color:var(--red)">Quantité supérieure aux titres détenus à cette date.</span>' : '');
}
function savePeaVente() {
  const t = state.peaTitres.find(x=>x.id===document.getElementById('pvTitreId').value);
  if (!t) return;
  const editId = document.getElementById('pvEditId').value;
  const date = document.getElementById('pvDate').value;
  const quantite = parseFloat(document.getElementById('pvQte').value)||0;
  const prix = parseFloat(document.getElementById('pvPrix').value)||0;
  const frais = parseFloat(document.getElementById('pvFrais').value)||0;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { notify('Date invalide', true); return; }
  if (quantite<=0 || prix<=0) { notify('Quantité et prix de vente requis', true); return; }
  if (quantite > peaCalc(t, date, editId).qty + 1e-9) { notify('Quantité supérieure aux titres détenus à cette date', true); return; }
  // Les ventes déjà saisies APRÈS cette date doivent rester possibles.
  const v = {id: editId||uid(), date, quantite, prix, frais};
  if (t.devise && t.devise!=='EUR' && estDeviseConnue(t.devise)) { const ch = lireTaux('pvChange'); if (ch) v.change = ch; }
  if (!Array.isArray(t.ventes)) t.ventes = [];
  const autres = t.ventes.filter(x=>x.id!==v.id);
  const essai = {...t, ventes:[...autres, v]};
  const incoherente = autres.find(x=>x.date>date && x.quantite > peaCalc(essai, x.date, x.id).qty + 1e-9);
  if (incoherente) { notify(`Cette vente rendrait impossible celle du ${fmtDateFr(incoherente.date)}`, true); return; }
  t.ventes = [...autres, v];
  const compteId = document.getElementById('pvCompte').value || null;
  peaSyncBudget('_peaVenteId', v.id, compteId, {label:`Vente ${t.nom}`, categ:'Vente de titres', montant:Math.round(peaVenteProduit(t, v)*100)/100,
    type:'virement', date, compteId:null, compteDestId:compteId});
  peaExpanded.add(t.id);
  closeModal('modalPeaVente');
  notify(editId ? 'Vente modifiée' : 'Vente enregistrée');
  renderAll();
}

function openPeaDividende(posId, divId) {
  const t = state.peaTitres.find(x=>x.id===posId);
  if (!t) return;
  const d = divId ? peaDividendes(t).find(x=>x.id===divId) : null;
  const op = d ? peaOpLiee('_peaDivId', d.id) : null;
  document.getElementById('pdModalTitle').textContent = d ? 'Modifier le dividende' : 'Dividende';
  document.getElementById('pdTitreId').value = posId;
  document.getElementById('pdEditId').value = d ? d.id : '';
  document.getElementById('pdTitreLabel').textContent = t.nom + (t.ticker?` · ${t.ticker}`:'');
  document.getElementById('pdDate').value = d ? d.date : today();
  document.getElementById('pdMontant').value = d ? d.montant : '';
  // PEA : les dividendes restent en général dans le plan ; CTO : souvent versés sur le compte courant.
  const compte = state.peaComptes.find(c=>c.id===t.compteId);
  const defaut = compte && compte.type==='CTO' ? (state.comptes[0]?.id||'') : '';
  document.getElementById('pdCompte').innerHTML = peaCompteOptions(op ? op.compteId : (d ? '' : defaut));
  document.getElementById('pdDeleteBtn').style.display = d ? 'inline-block' : 'none';
  openModal('modalPeaDividende');
}
function savePeaDividende() {
  const t = state.peaTitres.find(x=>x.id===document.getElementById('pdTitreId').value);
  if (!t) return;
  const editId = document.getElementById('pdEditId').value;
  const date = document.getElementById('pdDate').value;
  const montant = centimes(parseFloat(document.getElementById('pdMontant').value)||0);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { notify('Date invalide', true); return; }
  if (montant<=0) { notify('Montant requis', true); return; }
  if (!Array.isArray(t.dividendes)) t.dividendes = [];
  const d = {id: editId||uid(), date, montant};
  t.dividendes = [...t.dividendes.filter(x=>x.id!==d.id), d];
  const compteId = document.getElementById('pdCompte').value || null;
  peaSyncBudget('_peaDivId', d.id, compteId, {label:`Dividende ${t.nom}`, categ:'Dividendes', montant, type:'revenu', date, compteId});
  peaExpanded.add(t.id);
  closeModal('modalPeaDividende');
  notify(editId ? 'Dividende modifié' : 'Dividende enregistré');
  renderAll();
}
function deletePeaMouvement(liste, posId, id) {
  const t = state.peaTitres.find(x=>x.id===posId);
  if (!t || !id) return;
  const champ = liste==='ventes' ? '_peaVenteId' : '_peaDivId';
  const op = peaOpLiee(champ, id);
  if (liste==='ventes') {
    const essai = {...t, ventes: peaVentes(t).filter(v=>v.id!==id)};
    // Sans cette vente, rien ne change pour les ventes suivantes (on détient plus de titres) : toujours possible.
    if (!confirm('Supprimer cette vente ?' + (op ? `\n\nLe crédit de ${fmt(op.montant)} sur « ${compteLabel(op.compteDestId)} » sera aussi retiré.` : ''))) return;
    t.ventes = essai.ventes;
  } else {
    if (!confirm('Supprimer ce dividende ?' + (op ? `\n\nLe revenu de ${fmt(op.montant)} sur « ${compteLabel(op.compteId)} » sera aussi retiré des Opérations.` : ''))) return;
    t.dividendes = peaDividendes(t).filter(d=>d.id!==id);
  }
  if (op) state.budget = state.budget.filter(b=>b!==op);
  closeModal('modalPeaVente'); closeModal('modalPeaDividende');
  renderAll();
}

// Lignes « ventes & dividendes » d'une ou plusieurs positions, plus récentes d'abord.
function peaMouvementsRows(titres, parVenteParam, avecTitre=true) {
  const lignes = [];
  titres.forEach(t=>{
    const parVente = parVenteParam || peaCalc(t).parVente;
    peaVentes(t).forEach(v=>lignes.push({t, date:v.date, kind:'vente', v, pv:parVente[v.id]}));
    peaDividendes(t).forEach(d=>lignes.push({t, date:d.date, kind:'div', d}));
  });
  return lignes.sort((a,b)=>b.date.localeCompare(a.date)).map(l=>{
    const op = l.kind==='vente' ? peaOpLiee('_peaVenteId', l.v.id) : peaOpLiee('_peaDivId', l.d.id);
    const dest = op ? compteLabel(l.kind==='vente' ? op.compteDestId : op.compteId) : null;
    const montant = l.kind==='vente' ? peaVenteProduit(l.t, l.v) : l.d.montant;
    const detail = l.kind==='vente' ? `${fmtQte(l.v.quantite)} × ${fmtDevise(l.v.prix, l.t.devise)}${l.v.frais?` − ${fmt(l.v.frais)} de frais`:''}` : 'Net perçu';
    const edit = l.kind==='vente' ? `openPeaVente('${l.t.id}','${l.v.id}')` : `openPeaDividende('${l.t.id}','${l.d.id}')`;
    const del = l.kind==='vente' ? `deletePeaMouvement('ventes','${l.t.id}','${l.v.id}')` : `deletePeaMouvement('dividendes','${l.t.id}','${l.d.id}')`;
    return `<tr>
      <td style="white-space:nowrap">${esc(fmtDateFr(l.date))}</td>
      ${avecTitre ? `<td class="highlight">${esc(l.t.nom)}</td>` : ''}
      <td>${l.kind==='vente' ? '<span class="badge badge-blue">Vente</span>' : '<span class="badge badge-green">Dividende</span>'}</td>
      <td style="font-family:var(--font-mono);font-size:12px">${detail}${dest?`<div style="font-size:10px;color:var(--text3)">→ ${esc(dest)}</div>`:''}</td>
      <td class="${l.kind==='vente'?'blue':'green'}">${fmt(montant)}</td>
      <td class="${l.kind==='vente' ? ((l.pv||0)>=0?'green':'red') : ''}">${l.kind==='vente' ? `${(l.pv||0)>=0?'+':''}${fmt(l.pv||0)}` : '—'}</td>
      <td><div class="row-actions">
        <button class="icon-btn" onclick="${edit}" title="Modifier">${ic('pencil')}</button>
        <button class="icon-btn del" onclick="${del}" title="Supprimer">${ic('x')}</button>
      </div></td>
    </tr>`;
  }).join('');
}

let chartPeaDividendes = null;
function renderPeaMouvements(rows) {
  const list = document.getElementById('peaMouvementsList');
  if (list) {
    const titres = state.peaTitres||[];
    const corps = peaMouvementsRows(titres);
    list.innerHTML = corps ? `<div class="table-wrap" style="max-height:420px;overflow-y:auto"><table>
      <thead><tr><th>Date</th><th>Titre</th><th>Type</th><th>Détail</th><th>Montant</th><th>+/− réalisée</th><th></th></tr></thead>
      <tbody>${corps}</tbody></table></div>`
      : `<div class="empty-state" style="padding:32px 16px"><div class="empty-state-icon">${ic('arrow-up-down')}</div>
        <div class="empty-state-text">Aucune vente ni dividende. Dépliez une position (Comptes &amp; Positions) : les boutons « Vente » et « Dividende » s'y trouvent.</div></div>`;
  }
  // Dividendes par année
  const wrap = document.getElementById('peaDivChartWrap'), empty = document.getElementById('peaDivEmpty');
  if (!wrap) return;
  const parAn = {};
  (state.peaTitres||[]).forEach(t=>peaDividendes(t).forEach(d=>{ const a = (d.date||'').slice(0,4); if (a) parAn[a] = (parAn[a]||0)+(d.montant||0); }));
  const annees = Object.keys(parAn).sort();
  if (chartPeaDividendes) { chartPeaDividendes.destroy(); chartPeaDividendes = null; }
  if (!annees.length) { wrap.style.display='none'; empty.style.display='block'; return; }
  wrap.style.display='block'; empty.style.display='none';
  const cText3 = cssVar('--text3','#8b93a8'), mono = {family:'DM Mono', size:10};
  chartPeaDividendes = new Chart(document.getElementById('chartPeaDividendes').getContext('2d'), {
    type:'bar',
    data:{labels:annees, datasets:[{label:'Dividendes', data:annees.map(a=>parAn[a]), backgroundColor:cssVar('--green','#22c55e'), borderRadius:4}]},
    options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:{callbacks:{label:ctx=>` ${fmt(ctx.raw)}`}}},
      scales:{x:{grid:{display:false}, ticks:{color:cText3, font:mono}}, y:{beginAtZero:true, grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:mono, callback:v=>fmt(v,0)}}}}
  });
}

// ═══════════════════════════════════════
//  CAPITAL INVESTI vs VALEUR DU PORTEFEUILLE
//  - Capital investi : prix de revient des titres détenus (achats, frais inclus, moins le coût des titres
//    vendus), reconstruit EXACTEMENT à chaque date d'achat ou de vente : courbe en escalier.
//  - Valeur : instantanés réels enregistrés chaque jour d'utilisation (priceHistory '__pea_portefeuille__')
//    et la valeur du jour. Aucune valeur passée n'est inventée : la courbe commence au premier instantané.
// ═══════════════════════════════════════
let chartPeaEvol = null;
function getPeaCapitalInvestiSerie() {
  const titres = state.peaTitres||[];
  const dates = new Set();
  titres.forEach(t=>{ peaAchats(t).forEach(a=>a.date&&dates.add(a.date)); peaVentes(t).forEach(v=>v.date&&dates.add(v.date)); });
  const triees = [...dates].sort();
  if (!triees.length) return [];
  const pts = triees.map(d=>({date:d, investi:titres.reduce((s,t)=>s+peaCalc(t, d).base, 0)}));
  const t0 = today();
  if (pts[pts.length-1].date < t0) pts.push({date:t0, investi:pts[pts.length-1].investi});
  return pts;
}
function renderPeaEvolution() {
  const wrap = document.getElementById('peaEvolWrap');
  if (!wrap) return;
  const empty = document.getElementById('peaEvolEmpty');
  const sub = document.getElementById('peaEvolSub');
  const investi = getPeaCapitalInvestiSerie();
  if (chartPeaEvol) { chartPeaEvol.destroy(); chartPeaEvol = null; }
  if (!investi.length) { wrap.style.display='none'; empty.style.display='block'; if (sub) sub.textContent=''; return; }
  wrap.style.display='block'; empty.style.display='none';
  const valeurs = (state.priceHistory||[]).filter(p=>p.id==='__pea_portefeuille__').sort((a,b)=>a.date.localeCompare(b.date));
  if (sub) sub.textContent = valeurs.length
    ? `Valeur enregistrée depuis le ${fmtDateFr(valeurs[0].date)} · ${valeurs.length} relevé${valeurs.length>1?'s':''}`
    : 'La valeur s\'enregistre chaque jour où vous ouvrez l\'application';
  const ts = iso => new Date(iso+'T00:00:00').getTime();
  const dateFr = v => new Date(v).toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'2-digit'});
  const cText3 = cssVar('--text3','#8b93a8'), cAccent = cssVar('--gold','#5b8def'), cBlue = cssVar('--blue','#3b82f6');
  const mono = {family:'DM Mono', size:10};
  chartPeaEvol = new Chart(document.getElementById('chartPeaEvol').getContext('2d'), {
    type:'line',
    data:{datasets:[
      {label:'Capital investi', data:investi.map(p=>({x:ts(p.date), y:Math.round(p.investi*100)/100})), stepped:'before',
        borderColor:cText3, backgroundColor:'transparent', borderWidth:2, borderDash:[5,4], pointRadius:0},
      {label:'Valeur du portefeuille', data:valeurs.map(p=>({x:ts(p.date), y:p.valeur})), borderColor:cAccent,
        backgroundColor:'color-mix(in srgb, '+cAccent+' 12%, transparent)', fill:false, tension:.25, borderWidth:2.5,
        pointRadius:valeurs.length<40?2:0},
    ]},
    options:{responsive:true, maintainAspectRatio:false, interaction:{mode:'nearest', intersect:false, axis:'x'},
      plugins:{legend:{position:'bottom', labels:{color:cText3, boxWidth:10, font:mono}},
        tooltip:{callbacks:{title:items=>items.length?dateFr(items[0].parsed.x):'', label:ctx=>` ${ctx.dataset.label} : ${fmt(ctx.parsed.y)}`}}},
      scales:{
        x:{type:'linear', min:ts(investi[0].date), max:ts(today()), grid:{color:'rgba(127,127,127,.08)'},
          ticks:{color:cText3, font:mono, maxTicksLimit:8, callback:v=>dateFr(v), includeBounds:true}},
        y:{grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:mono, callback:v=>fmt(v,0)}}
      }}
  });
}
