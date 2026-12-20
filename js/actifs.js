// ═══════════════════════════════════════
//  Actifs (patrimoine financier/physique) : modale, opérations rapides, rendu
// ═══════════════════════════════════════
function toggleActifFields() {
  const cat = document.getElementById('aCategory').value;
  const isPhys = cat==='physique';
  const isImmo = cat==='immobilier';
  document.getElementById('fieldsFinancier').style.display = isPhys?'none':'block';
  document.getElementById('fieldsPhysique').style.display  = isPhys?'block':'none';
  document.getElementById('fieldLoyer').style.display      = isImmo?'block':'none';
  const vo = document.getElementById('fieldVersementOpts');
  if (vo) vo.style.display = (cat==='liquide'||cat==='semiliquide')?'block':'none';
  const fe = document.getElementById('fieldEnveloppe');
  if (fe) fe.style.display = (cat==='liquide'||cat==='semiliquide')?'block':'none';
  const fd = document.getElementById('fieldHorsDispo');
  if (fd) fd.style.display = cat==='liquide'?'block':'none';
}
function openAddActif() {
  document.getElementById('actifModalTitle').textContent = 'Nouvel Actif';
  document.getElementById('aEditId').value = '';
  ['aLabel','aValeur','aMensuel','aLoyer','aTaux','aValeurPhys','aAchat','aEvolPhys'].forEach(id=>{
    const el = document.getElementById(id);
    if (el) el.value = id==='aMensuel'||id==='aLoyer'?'0':'';
  });
  populateCompteSelects();
  document.getElementById('aJourVersement').value = '1';
  document.getElementById('aCompteSource').value = '';
  document.getElementById('aCategory').value = 'liquide';
  document.getElementById('aFiscal').value = 'exonere';
  document.getElementById('aEnveloppe').value = '';
  document.getElementById('aHorsDispo').checked = false;
  foyerChamp('aTitulaire');
  toggleActifFields();
  openModal('modalActif');
}
function openEditActif(id) {
  const a = state.actifs.find(x=>x.id===id);
  if (!a || refuserMiroirImmo(a)) return;
  document.getElementById('actifModalTitle').textContent = 'Modifier l\'actif';
  document.getElementById('aEditId').value = id;
  document.getElementById('aCategory').value  = a.category||'liquide';
  document.getElementById('aLabel').value     = a.label;
  if (a.category==='physique') {
    document.getElementById('aSubtype').value     = a.subtype||'autre';
    document.getElementById('aAchat').value       = a.achat||0;
    document.getElementById('aValeurPhys').value  = a.valeur||0;
    document.getElementById('aEvolPhys').value    = a.evolPhys||0;
  } else {
    document.getElementById('aValeur').value  = a.valeur||0;
    document.getElementById('aMensuel').value = a.mensuel||0;
    document.getElementById('aLoyer').value   = a.loyer||0;
    document.getElementById('aTaux').value    = a.taux||0;
    document.getElementById('aFiscal').value  = a.fiscal||'exonere';
    populateCompteSelects();
    document.getElementById('aJourVersement').value = a.jourVersement||1;
    document.getElementById('aCompteSource').value = a.compteSourceId||'';
    document.getElementById('aEnveloppe').value = ENVELOPPES[a.enveloppe] || a.enveloppe==='aucune' ? a.enveloppe : '';
    document.getElementById('aHorsDispo').checked = !!a.horsDispo;
  }
  foyerChamp('aTitulaire', a.titulaire);
  toggleActifFields();
  openModal('modalActif');
}
function saveActif() {
  const editId = document.getElementById('aEditId').value;
  const cat    = document.getElementById('aCategory').value;
  const label  = document.getElementById('aLabel').value.trim();
  if (!label){notify('Libellé requis',true);return;}

  let actif = {id: editId||uid(), label, category: cat};
  if (cat==='physique') {
    const achat = parseFloat(document.getElementById('aAchat').value)||0;
    const val   = parseFloat(document.getElementById('aValeurPhys').value)||0;
    if (val<=0&&achat<=0){notify('Valeur requise',true);return;}
    actif = {...actif, subtype:document.getElementById('aSubtype').value, achat, valeur:val||achat, evolPhys:parseFloat(document.getElementById('aEvolPhys').value)||0};
  } else {
    const valeur  = parseFloat(document.getElementById('aValeur').value)||0;
    const mensuel = parseFloat(document.getElementById('aMensuel').value)||0;
    const loyer   = parseFloat(document.getElementById('aLoyer').value)||0;
    const taux    = parseFloat(document.getElementById('aTaux').value)||0;
    if (valeur<=0&&mensuel<=0){notify('Valeur ou versement requis',true);return;}
    const prevA = editId ? state.actifs.find(x=>x.id===editId) : null;
    const isEpargne = cat==='liquide'||cat==='semiliquide';
    actif = {...actif, valeur, mensuel, loyer, taux, fiscal:document.getElementById('aFiscal').value,
      jourVersement: clampJourMois(document.getElementById('aJourVersement').value),
      compteSourceId: isEpargne ? (document.getElementById('aCompteSource').value||null) : null,
      enveloppe: isEpargne ? document.getElementById('aEnveloppe').value : '', // '' = détection d'après le libellé (js/plafonds.js)
      horsDispo: cat==='liquide' && document.getElementById('aHorsDispo').checked ? true : undefined, // exclu de l'argent disponible
      // suivi des versements automatiques : conservé si un versement était déjà en place
      lastVersementYm: (prevA && prevA.mensuel>0) ? prevA.lastVersementYm : undefined,
      dernierVersementDate: prevA ? prevA.dernierVersementDate : undefined};
  }

  if (editId) {
    const idx = state.actifs.findIndex(x=>x.id===editId);
    if (idx>=0) {
      const prev = state.actifs[idx];
      // Enregistre si la valeur a changé
      if (prev.valeur !== actif.valeur) recordPrice(actif.id, actif.valeur, today());
      state.actifs[idx] = foyerAppliquer({...prev, ...actif}, 'aTitulaire'); // conserve _immoRef et les champs non édités
    }
  } else {
    state.actifs.push(foyerAppliquer(actif, 'aTitulaire'));
    // Point initial à la création
    recordPrice(actif.id, actif.valeur || actif.achat || 0, today());
  }
  closeModal('modalActif');
  runAutoSync();
  notify(editId?'Actif modifié':'Actif enregistré');
  renderAll();
}
function deleteActif(id) {
  if (refuserMiroirImmo(state.actifs.find(a=>a.id===id))) return;
  if (!confirm('Supprimer cet actif ?')) return;
  state.actifs = state.actifs.filter(a=>a.id!==id);
  renderAll();
}

// ═══════════════════════════════════════
//  ACTIFS — OPÉRATION RAPIDE
// ═══════════════════════════════════════
function openActifOp(id) {
  const a = state.actifs.find(x=>x.id===id);
  if (refuserMiroirImmo(a)) return;
  opActifId = id;
  document.getElementById('opActifLabel').textContent = a?a.label:'';
  document.getElementById('opMontant').value = '';
  document.getElementById('opDate').value = today();
  document.getElementById('opType').value = 'versement';
  updateOpLabel();
  openModal('modalActifOp');
}
function updateOpLabel() {
  const t = document.getElementById('opType').value;
  const labels = {versement:'Montant à ajouter (€)',retrait:'Montant à retirer (€)',revalorisation:'Nouvelle valeur totale (€)',taux:'Nouveau taux annuel brut (%)',mensuel:'Nouveau versement mensuel (€)'};
  document.getElementById('opMontantLabel').textContent = labels[t]||'Valeur';
  document.getElementById('opDateWrap').style.display = ['versement','retrait'].includes(t)?'block':'none';
}
document.getElementById('opType').addEventListener('change', updateOpLabel);

function applyActifOp() {
  const a = state.actifs.find(x=>x.id===opActifId);
  if (!a) return;
  const t = document.getElementById('opType').value;
  const v = parseFloat(document.getElementById('opMontant').value)||0;
  if (!v){notify('Valeur requise',true);return;}
  const dateOp = document.getElementById('opDate').value || today();
  if (dateOp > today()) { notify('Date dans le futur : saisissez le mouvement à sa date', true); return; }
  const avantOp = a.valeur||0;
  switch(t) {
    case 'versement':    a.valeur = (a.valeur||0)+v; break;
    case 'retrait':      a.valeur = Math.max(0,(a.valeur||0)-v); break;
    case 'revalorisation': a.valeur = v; break;
    case 'taux':         a.taux = v; break;
    case 'mensuel':      a.mensuel = v; break;
  }
  if (t==='versement' || t==='retrait') {
    // Un mouvement daté dans le passé décale aussi les points d'historique postérieurs : enregistrer la
    // valeur ACTUELLE à la date passée faussait l'historique (le livret semblait déjà plein à cette date).
    const delta = a.valeur - avantOp;
    if (dateOp < today()) decalerHistorique(a.id, delta, dateOp);
    recordPrice(a.id, a.valeur, today());
  } else if (t==='revalorisation') {
    recordPrice(a.id, a.valeur, today()); // une revalorisation constate la valeur du jour
  }
  closeModal('modalActifOp');
  notify('Opération appliquée');
  renderAll();
}

// Répercute un versement/retrait daté du passé sur l'historique de l'actif : chaque point à partir de
// `date` est décalé de `delta`, et un point est créé à `date` si une valeur antérieure est connue.
function decalerHistorique(actifId, delta, date) {
  const pts = (state.priceHistory||[]).filter(p=>p.id===actifId).sort((x,y)=>x.date.localeCompare(y.date));
  const avant = pts.filter(p=>p.date<date).pop();
  pts.filter(p=>p.date>=date).forEach(p=>{ p.valeur = Math.max(0, p.valeur+delta); });
  if (avant && !pts.some(p=>p.date===date)) recordPrice(actifId, Math.max(0, avant.valeur+delta), date);
}

// ═══════════════════════════════════════
//  ACTIFS — RENDER
// ═══════════════════════════════════════
// Un bien géré dans Immobilier n'apparaît ici qu'en miroir : on le modifie depuis sa page, sinon
// sa valeur dans le patrimoine net divergerait de celle de la page Immobilier.
const estMiroirImmo = a => !!(a && a._immoRef);
function refuserMiroirImmo(a) {
  if (!estMiroirImmo(a)) return false;
  notify('Ce bien se modifie depuis la page Immobilier', true);
  return true;
}
function actifActions(a) {
  if (estMiroirImmo(a)) return `<div class="row-actions">
    <button class="icon-btn" data-ref="${esc(a._immoRef)}" data-onclick="goToSidebarAccount('bien', this.dataset.ref)" title="Géré dans Immobilier">${ic('home')} Gérer</button>
  </div>`;
  return `<div class="row-actions">
    <button class="icon-btn" data-onclick="openCompteDetail('actif','${a.id}')" title="Évolution de la valeur">${ic('line-chart')}</button>
    ${EPARGNE_CATEGORIES.includes(a.category) ? `<button class="icon-btn" data-onclick="openTransfert(null,{dst:'a:${a.id}'})" title="Virement depuis ou vers un autre compte">${ic('transfer')}</button>` : ''}
    <button class="icon-btn" data-onclick="openActifOp('${a.id}')" title="Versement / retrait / modif">${ic('zap')}</button>
    <button class="icon-btn" data-onclick="openEditActif('${a.id}')" title="Modifier">${ic('pencil')}</button>
    <button class="icon-btn del" data-onclick="deleteActif('${a.id}')" title="Supprimer">${ic('x')}</button>
  </div>`;
}
function financierRow(a) {
  const rNet = taxNet(a.taux||0, a.fiscal||'exonere');
  const m    = a.mensuel||0;
  const v1   = compoundWithContrib(a.valeur||0, rNet, 1, m);
  const v5   = compoundWithContrib(a.valeur||0, rNet, 5, m);
  const v10  = compoundWithContrib(a.valeur||0, rNet, 10, m);
  return `<tr data-acc="actif:${a.id}">
    <td class="highlight"><button type="button" class="link-btn" data-onclick="openCompteDetail('actif','${a.id}')" title="Voir l'évolution">${esc(a.label)}</button></td>
    <td class="gold">${fmt(a.valeur)}</td>
    <td style="color:var(--green);font-family:var(--font-mono)">${m>0?'+'+fmt(m)+'/m <span style="color:var(--text3);font-size:10px">le '+esc(a.jourVersement||1)+'</span>':'—'}</td>
    <td>${fmtPct(a.taux||0)}</td>
    <td>${fiscalLabel(a.fiscal||'exonere')}</td>
    <td class="green">${fmtPct(rNet)}</td>
    <td>${fmt(v1)}</td><td>${fmt(v5)}</td><td>${fmt(v10)}</td>
    <td>${actifActions(a)}</td>
  </tr>`;
}
function immoRow(a) {
  const rNet = taxNet(a.taux||0, a.fiscal||'ps');
  const loyer = a.loyer||0;
  const rendLoc = a.valeur>0 ? (loyer*12/a.valeur*100) : 0;
  const v1  = compoundWithContrib(a.valeur||0, rNet, 1, 0);
  const v5  = compoundWithContrib(a.valeur||0, rNet, 5, 0);
  const v10 = compoundWithContrib(a.valeur||0, rNet, 10, 0);
  return `<tr data-acc="actif:${a.id}">
    <td class="highlight"><button type="button" class="link-btn" data-onclick="openCompteDetail('actif','${a.id}')" title="Voir l'évolution">${esc(a.label)}</button></td>
    <td class="gold">${fmt(a.valeur)}</td>
    <td style="color:var(--green);font-family:var(--font-mono)">${loyer>0?fmt(loyer)+'/m':'—'}</td>
    <td>${fmtPct(a.taux||0)}</td>
    <td>${fiscalLabel(a.fiscal||'ps')}</td>
    <td class="${rendLoc>4?'green':'gold'}">${rendLoc>0?fmtPct(rendLoc):'—'}</td>
    <td>${fmt(v1)}</td><td>${fmt(v5)}</td><td>${fmt(v10)}</td>
    <td>${actifActions(a)}</td>
  </tr>`;
}
const SUBTYPE_ICONS = {montre:'watch',art:'palette',voiture:'car',moto:'bike',bijou:'gem',vin:'wine',autre:'package'}; // icônes du sprite (index.html)
function physRow(a) {
  const achat = a.achat||a.valeur||0;
  const val   = a.valeur||0;
  const diff  = val-achat;
  const pct   = achat>0?(diff/achat*100):0;
  const evol  = a.evolPhys||0;
  const v5    = compound(val, evol, 5);
  const v10   = compound(val, evol, 10);
  return `<tr data-acc="actif:${a.id}">
    <td class="highlight"><button type="button" class="link-btn" data-onclick="openCompteDetail('actif','${a.id}')" title="Voir l'évolution">${esc(a.label)}</button></td>
    <td>${ic(SUBTYPE_ICONS[a.subtype]||'package')} <span style="color:var(--text3);font-size:11px">${esc(a.subtype||'autre')}</span></td>
    <td>${fmt(achat)}</td>
    <td class="gold">${fmt(val)}</td>
    <td class="${diff>=0?'green':'red'}">${diff>=0?'+':''}${fmt(diff)} <span style="font-size:10px">(${pct>=0?'+':''}${pct.toFixed(1)}%)</span></td>
    <td class="${evol>=0?'green':'red'}">${evol>=0?'+':''}${fmtPct(evol)}/an</td>
    <td>${fmt(v5)}</td><td>${fmt(v10)}</td>
    <td>${actifActions(a)}</td>
  </tr>`;
}

function renderActifs() {
  const liquides    = state.actifs.filter(a=>a.category==='liquide');
  const semiliquid  = state.actifs.filter(a=>a.category==='semiliquide');
  const immobilier  = state.actifs.filter(a=>a.category==='immobilier');
  const physiques   = state.actifs.filter(a=>a.category==='physique');
  const empty = (n) => `<tr><td colspan="${n}" style="text-align:center;color:var(--text3);padding:16px">Aucun actif</td></tr>`;

  document.getElementById('actifLiqTbody').innerHTML  = liquides.map(financierRow).join('')||empty(10);
  document.getElementById('actifSemiTbody').innerHTML = semiliquid.map(financierRow).join('')||empty(10);
  document.getElementById('actifImmTbody').innerHTML  = immobilier.map(immoRow).join('')||empty(10);
  document.getElementById('actifPhysTbody').innerHTML = physiques.map(physRow).join('')||empty(9);

  const totalA = getTotalActifs(); // actifs + portefeuille PEA/CTO (même source que la Synthèse)
  const totalC = getTotalComptes();
  const totalP = state.passifs.reduce((s,p)=>s+(p.crd||0),0);
  const totalL = state.actifs.filter(a=>a.category==='immobilier').reduce((s,a)=>s+(a.loyer||0),0);

  document.getElementById('totalActifs').textContent  = fmt(totalA);
  document.getElementById('totalPassifs').textContent = fmt(totalP);
  document.getElementById('totalNet2').textContent    = fmt(getPatrimoineNet());
  document.getElementById('totalLoyers2').textContent = fmt(totalL)+'/mois';
  const cptEl = document.getElementById('totalComptesActifs');
  if (cptEl) cptEl.textContent = fmt(totalC);
}
