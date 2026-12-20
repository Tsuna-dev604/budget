// ═══════════════════════════════════════
//  VIREMENTS ENTRE COMPTES — comptes courants, livrets et autres actifs d'épargne, comptes-titres
//
//  Une « poche » est l'endroit d'où part ou arrive l'argent, notée 'type:id' :
//    c:<id>  compte courant (state.comptes)            → champs compteId / compteDestId
//    a:<id>  actif d'épargne : livret, PEL, assurance-vie… (state.actifs, catégories liquide et semi-liquide)
//                                                        → champs actifSrcId / actifDestId
//    p:<id>  espèces d'un PEA / CTO (state.peaComptes)  → champs peaSrcId / peaDestId
//  Le solde d'un compte courant et les espèces d'un compte-titres se recalculent à partir des opérations
//  (getSoldeCompte, peaCaisse). La valeur d'un actif est stockée (a.valeur) : un virement daté d'aujourd'hui
//  ou du passé la modifie une fois (b._actifFait), un virement futur le jour venu (appliquerVirementsPoches,
//  dans runAutoSync) ; le supprimer ou le modifier défait d'abord cet effet (defaireVirementPoches).
//  Dans tous les cas : ni revenu ni dépense, et le patrimoine net ne change pas.
//
//  Une opération de Budget de type « virement » avec un compte destination :
//    {type:'virement', compteId: compte débité, compteDestId: compte crédité, categ:'Virement interne'}
//  Le compte source baisse, le compte destination monte d'autant (getSoldeCompte, js/comptes.js) :
//  ni revenu ni dépense, le taux d'épargne et le patrimoine net ne bougent pas.
//  Avant, il fallait saisir une dépense ET un revenu, ce qui gonflait les deux totaux.
//
//  Les virements d'épargne (compte → livret, _versementActif, js/epargne.js) restent des virements
//  SANS compte destination. Le produit d'une vente de titres crédité sur un compte (js/pea.js) est un
//  virement sans compte source (compteId null) : seul le compte destination est crédité.
// ═══════════════════════════════════════
const CATEG_TRANSFERT = 'Virement interne';
const CHAMPS_POCHE = {c:['compteId','compteDestId'], a:['actifSrcId','actifDestId'], p:['peaSrcId','peaDestId']};
const CHAMPS_POCHE_EXTRA = ['actifSrcId','actifDestId','peaSrcId','peaDestId'];
const pocheSrc = b => !b ? null : b.compteId ? 'c:'+b.compteId : b.actifSrcId ? 'a:'+b.actifSrcId : b.peaSrcId ? 'p:'+b.peaSrcId : null;
const pocheDst = b => !b ? null : b.compteDestId ? 'c:'+b.compteDestId : b.actifDestId ? 'a:'+b.actifDestId : b.peaDestId ? 'p:'+b.peaDestId : null;
const splitPoche = ref => { const i = String(ref||'').indexOf(':'); return i<0 ? [null, null] : [ref.slice(0,i), ref.slice(i+1)]; };
// Champs d'une opération (ou d'un récurrent) pour un virement src → dst ; les autres champs de poche à null.
function champsPoches(src, dst) {
  const o = {compteId:null, compteDestId:null};
  const [ts, is] = splitPoche(src), [td, id] = splitPoche(dst);
  if (CHAMPS_POCHE[ts]) o[CHAMPS_POCHE[ts][0]] = is;
  if (CHAMPS_POCHE[td]) o[CHAMPS_POCHE[td][1]] = id;
  return o;
}
const actifPoche = id => state.actifs.find(a=>a.id===id);
const peaPoche = id => (state.peaComptes||[]).find(c=>c.id===id);
function pocheLabel(ref) {
  const [t, id] = splitPoche(ref);
  if (t==='c') return compteLabel(id);
  if (t==='a') { const a = actifPoche(id); return a ? a.label : 'Actif supprimé'; }
  if (t==='p') { const c = peaPoche(id); return c ? `${c.nom} (espèces)` : 'Compte-titres supprimé'; }
  return '—';
}
function pocheSolde(ref) {
  const [t, id] = splitPoche(ref);
  if (t==='c') return getSoldeCompte(id);
  if (t==='a') { const a = actifPoche(id); return a ? (a.valeur||0) : 0; }
  if (t==='p') return peaEspeces(id);
  return 0;
}
// Toutes les poches proposées dans la fenêtre de virement, groupées.
function pochesDisponibles() {
  return [
    ...state.comptes.map(c=>({ref:'c:'+c.id, label:c.label, groupe:'Comptes courants'})),
    ...epargneCibles().map(a=>({ref:'a:'+a.id, label:a.label, groupe:'Épargne'})),
    ...(state.peaComptes||[]).map(c=>({ref:'p:'+c.id, label:`${c.nom} (espèces)`, groupe:'Comptes-titres'})),
  ];
}
// Virement saisi par l'utilisateur (hors mouvements liés à un autre écran), entre deux poches.
const estTransfert = b => !!b && b.type==='virement' && !origineLiee(b) && !!pocheSrc(b) && !!pocheDst(b);
const touchePoche = b => !!b && CHAMPS_POCHE_EXTRA.some(k=>b[k]);

// ── Effet sur la valeur stockée des actifs (livrets…) ──
function deltaActif(id, d, date) {
  const a = id && actifPoche(id);
  if (!a) return;
  a.valeur = centimes((a.valeur||0) + d);
  recordPrice(a.id, a.valeur, date);
}
// Applique les virements échus touchant un actif. Idempotent. Retourne true si l'état a changé.
function appliquerVirementsPoches() {
  const now = today();
  let changed = false;
  state.budget.forEach(b=>{
    if (b.type!=='virement' || b._actifFait || b.date>now || !(b.actifSrcId || b.actifDestId)) return;
    deltaActif(b.actifSrcId, -b.montant, b.date);
    deltaActif(b.actifDestId, b.montant, b.date);
    b._actifFait = true;
    changed = true;
  });
  return changed;
}
// Défait l'effet d'un virement sur les actifs (avant suppression ou modification).
function defaireVirementPoches(b) {
  if (!b || !b._actifFait) return;
  deltaActif(b.actifSrcId, b.montant, today());
  deltaActif(b.actifDestId, -b.montant, today());
  delete b._actifFait;
}
// Mouvement lié à un autre écran (épargne programmée, vente ou dividende de titres) : modifiable là-bas seulement.
function origineLiee(b) {
  if (b._versementActif) return 'Comptes › Épargne automatique';
  if (b._creditId) return 'Patrimoine › Dettes (prélèvement automatique du crédit)';
  if (b._peaVenteId || b._peaDivId) return 'Investissements › Ventes & dividendes';
  if (b._peaAchatId) return 'Investissements › détail de la position (achat)';
  if (b._avMvtId) return 'Investissements › Assurance-vie (mouvements du contrat)';
  return null;
}

function transfertCompteOptions(selected) {
  const groupes = new Map();
  pochesDisponibles().forEach(p=>{ if (!groupes.has(p.groupe)) groupes.set(p.groupe, []); groupes.get(p.groupe).push(p); });
  return [...groupes].map(([g, liste])=>`<optgroup label="${esc(g)}">${liste.map(p=>
    `<option value="${esc(p.ref)}"${p.ref===selected?' selected':''}>${esc(p.label)} · ${esc(fmt(pocheSolde(p.ref)))}</option>`).join('')}</optgroup>`).join('');
}
// Virement ponctuel (id = opération du Budget) ; nouveau virement si id est absent.
// opts.src / opts.dst : poches pré-choisies (ex. « Virement » depuis un livret).
function openTransfert(id, opts={}) {
  const poches = pochesDisponibles();
  if (poches.length < 2) { notify('Il faut au moins deux comptes (courants, livrets ou comptes-titres) pour faire un virement', true); return; }
  const b = id ? state.budget.find(x=>x.id===id && estTransfert(x)) : null;
  let src = b ? pocheSrc(b) : (opts.src || poches[0].ref);
  let dst = b ? pocheDst(b) : (opts.dst || poches.find(p=>p.ref!==src).ref);
  if (src===dst) dst = poches.find(p=>p.ref!==src).ref;
  remplirModaleTransfert({
    titre: b ? 'Modifier le virement' : 'Virement entre comptes',
    editId: b ? b.id : '', recId: '',
    src, dst,
    montant: b ? b.montant : '', date: b ? b.date : today(), label: b ? b.label : '',
    repeter: false, peutRepeter: !b, recOrigine: b && b._recId ? b._recId : null,
  });
}
// Virement récurrent existant (state.recurrents, type « virement »).
function openTransfertRecurrent(recId) {
  const r = getRecurrents().find(x=>x.id===recId && x.type==='virement');
  if (!r) return;
  closeModal('modalTransfert');
  remplirModaleTransfert({
    titre: 'Modifier le virement récurrent', editId: '', recId: r.id,
    src: pocheSrc(r), dst: pocheDst(r), montant: r.montant,
    date: dateEcheance(`${r.fromYear}-${pad2(r.fromMonth)}`, r.jour), label: r.label,
    repeter: true, peutRepeter: false, jour: r.jour,
    fin: r.toYear && r.toMonth ? `${r.toYear}-${pad2(r.toMonth)}` : '',
  });
}
function remplirModaleTransfert(o) {
  document.getElementById('trModalTitle').textContent = o.titre;
  document.getElementById('trEditId').value = o.editId;
  document.getElementById('trEditRecId').value = o.recId;
  document.getElementById('trSource').innerHTML = transfertCompteOptions(o.src);
  document.getElementById('trDest').innerHTML = transfertCompteOptions(o.dst);
  document.getElementById('trMontant').value = o.montant;
  document.getElementById('trDate').value = o.date;
  document.getElementById('trLabel').value = o.label;
  // Case « Répéter » : proposée à la création ; cochée et figée pour une récurrence existante ;
  // masquée pour un virement ponctuel déjà enregistré.
  document.getElementById('trRepeatBox').style.display = (o.peutRepeter || o.recId) ? '' : 'none';
  const cb = document.getElementById('trRepeat');
  cb.checked = !!o.repeter; cb.disabled = !!o.recId;
  document.getElementById('trJour').value = o.jour || parseInt(o.date.slice(8,10));
  document.getElementById('trFin').value = o.fin || '';
  document.getElementById('trDeleteBtn').style.display = (o.editId || o.recId) ? 'inline-block' : 'none';
  document.getElementById('trInfo').dataset.recOrigine = o.recOrigine || '';
  toggleTransfertRepeat(true);
  openModal('modalTransfert');
  setTimeout(()=>document.getElementById('trMontant').focus(), 50);
}
function toggleTransfertRepeat(silencieux) {
  const on = document.getElementById('trRepeat').checked;
  document.getElementById('trRepeatFields').style.display = on ? '' : 'none';
  document.getElementById('trRepeatBox').classList.toggle('on', on);
  document.getElementById('trDateLabel').textContent = on ? 'À partir du' : 'Date';
  if (on && silencieux!==true) document.getElementById('trJour').value = parseInt(document.getElementById('trDate').value.slice(8,10)) || 1;
  updateTransfertInfo();
}
function onTransfertDateChange() {
  // Tant que l'utilisateur n'a pas choisi un autre jour, le jour du mois suit la date choisie.
  const d = document.getElementById('trDate').value;
  if (d && !document.getElementById('trEditRecId').value) document.getElementById('trJour').value = parseInt(d.slice(8,10));
  updateTransfertInfo();
}
function swapTransfertComptes() {
  const s = document.getElementById('trSource'), d = document.getElementById('trDest');
  const v = s.value; s.value = d.value; d.value = v;
  updateTransfertInfo();
}
// Premier mois d'une récurrence : celui de la date choisie, ou le suivant si le jour y est déjà passé.
function premierMoisRecurrence(date, jour) {
  const ym = date.slice(0,7);
  return dateEcheance(ym, jour) < date ? nextYm(ym) : ym;
}
function updateTransfertInfo() {
  const info = document.getElementById('trInfo');
  if (!info) return;
  const src = document.getElementById('trSource').value, dst = document.getElementById('trDest').value;
  const m = parseFloat(document.getElementById('trMontant').value)||0;
  if (src===dst) { info.innerHTML = '<span style="color:var(--red)">Choisissez deux comptes différents.</span>'; return; }
  const recOrigine = info.dataset.recOrigine;
  const noteRec = recOrigine && getRecurrents().some(r=>r.id===recOrigine)
    ? `<div style="margin-bottom:6px">${ic('repeat')} Échéance d'un virement récurrent : la modification ne concerne que ce mois. <button type="button" class="link-btn" style="color:var(--gold)" data-onclick="openTransfertRecurrent('${esc(recOrigine)}')">Modifier la récurrence</button></div>` : '';
  if (document.getElementById('trRepeat').checked) {
    const date = document.getElementById('trDate').value || today();
    const jour = clampJourMois(document.getElementById('trJour').value);
    const premier = dateEcheance(premierMoisRecurrence(date, jour), jour);
    const fin = document.getElementById('trFin').value;
    const passees = premier <= today();
    info.innerHTML = noteRec + `${m>0?`<strong>${fmt(m)}</strong> `:''}de <strong>${esc(pocheLabel(src))}</strong> vers <strong>${esc(pocheLabel(dst))}</strong>, le ${jour} de chaque mois${jour>28?' (dernier jour des mois plus courts)':''}.`
      + `<br>Premier virement : <strong>${fmtDateFr(premier)}</strong>${fin?` · dernier : ${esc(new Date(fin+'-01T00:00:00').toLocaleDateString('fr-FR',{month:'long',year:'numeric'}))}`:' · sans date de fin'}.`
      + (passees && !document.getElementById('trEditRecId').value
          ? (premier===today() ? '<br>Le premier virement est passé aujourd\'hui, dès l\'enregistrement.' : '<br>Les échéances déjà passées depuis cette date sont ajoutées tout de suite.') : '');
    return;
  }
  // En modification, l'ancien virement est déjà compté dans les soldes : on l'en retire pour l'aperçu.
  const ancien = state.budget.find(b=>b.id===document.getElementById('trEditId').value);
  const compte = ancien && (ancien.date<=today()); // un virement futur n'est pas encore dans les soldes
  const corr = ref => compte ? (pocheSrc(ancien)===ref ? ancien.montant : pocheDst(ancien)===ref ? -ancien.montant : 0) : 0;
  const apresSrc = pocheSolde(src) + corr(src) - m, apresDst = pocheSolde(dst) + corr(dst) + m;
  const date = document.getElementById('trDate').value;
  info.innerHTML = noteRec + `Après le virement : <strong>${esc(pocheLabel(src))}</strong> ${fmt(apresSrc)} · <strong>${esc(pocheLabel(dst))}</strong> ${fmt(apresDst)}`
    + (apresSrc < 0 ? '<br><span style="color:var(--red)">'+ic('alert')+(src.startsWith('c:') ? ' Le compte débité passe à découvert.' : ' Le montant dépasse ce qui est disponible sur cette poche.')+'</span>' : '')
    + (date>today() && (src.startsWith('a:') || dst.startsWith('a:')) ? `<br>Daté dans le futur : la valeur du livret changera le ${esc(fmtDateFr(date))}.` : '');
}
function saveTransfert() {
  const editId = document.getElementById('trEditId').value;
  const recId = document.getElementById('trEditRecId').value;
  const src = document.getElementById('trSource').value;
  const dst = document.getElementById('trDest').value;
  const montant = centimes(parseFloat(document.getElementById('trMontant').value));
  const date = document.getElementById('trDate').value;
  if (!src || !dst || src===dst) { notify('Choisissez deux comptes différents', true); return; }
  if (!(montant>0)) { notify('Montant invalide', true); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { notify('Date invalide', true); return; }
  const label = document.getElementById('trLabel').value.trim() || `Virement vers ${pocheLabel(dst)}`;
  const poches = champsPoches(src, dst);

  if (document.getElementById('trRepeat').checked) {
    // Virement récurrent : une opération récurrente de type « virement » (js/salaire.js), générée au jour J
    // de chaque mois, jamais en avance ; les mois déjà échus depuis la date de départ sont rattrapés.
    const jour = clampJourMois(document.getElementById('trJour').value);
    const fin = document.getElementById('trFin').value;
    const debutYm = premierMoisRecurrence(date, jour);
    if (fin && fin < debutYm) { notify('La date de fin précède le premier virement', true); return; }
    const [fy, fm] = debutYm.split('-').map(Number);
    const rec = {id: recId || ('rec_'+uid()), label, type:'virement', montant, jour, categ:CATEG_TRANSFERT,
      ...poches, fromMonth:fm, fromYear:fy,
      toMonth: fin ? parseInt(fin.slice(5,7)) : null, toYear: fin ? parseInt(fin.slice(0,4)) : null, lastSyncYm:null};
    enregistrerRecurrent(rec, recId || null);
    closeModal('modalTransfert');
    const prochain = getRecurrentProchaineEcheance(rec);
    notify(recId ? 'Virement récurrent modifié' : `Virement récurrent de ${fmt(montant)} programmé${prochain?` · prochain le ${fmtDateFr(prochain)}`:''}`);
    renderAll();
    return;
  }
  const op = {label, categ:CATEG_TRANSFERT, montant, type:'virement', date, ...poches};
  const b = editId ? state.budget.find(x=>x.id===editId) : null;
  if (b) {
    defaireVirementPoches(b); // l'ancien virement ne doit plus compter sur les livrets
    CHAMPS_POCHE_EXTRA.forEach(k=>delete b[k]);
    Object.assign(b, op);
    CHAMPS_POCHE_EXTRA.forEach(k=>{ if (!b[k]) delete b[k]; });
  } else {
    const nv = {id:uid(), ...op};
    CHAMPS_POCHE_EXTRA.forEach(k=>{ if (!nv[k]) delete nv[k]; });
    state.budget.push(nv);
  }
  appliquerVirementsPoches();
  closeModal('modalTransfert');
  notify(b ? 'Virement modifié' : `Virement de ${fmt(montant)} enregistré`);
  renderAll();
}
function deleteTransfertDepuisModale() {
  const recId = document.getElementById('trEditRecId').value;
  if (recId) { closeModal('modalTransfert'); deleteRecurrent(recId); return; }
  deleteTransfert(document.getElementById('trEditId').value);
}
function deleteTransfert(id) {
  if (!id || !confirm('Supprimer ce virement ? Les deux soldes seront rétablis.')) return;
  defaireVirementPoches(state.budget.find(b=>b.id===id));
  state.budget = state.budget.filter(b=>b.id!==id);
  closeModal('modalTransfert');
  renderAll();
}

// Page Liquidités : derniers virements entre comptes.
// Nouveau virement directement en mode « Répéter chaque mois ».
function openTransfertRecurrentNouveau() {
  openTransfert();
  if (!document.getElementById('modalTransfert').classList.contains('open')) return;
  document.getElementById('trRepeat').checked = true;
  toggleTransfertRepeat();
}
// Virements récurrents actifs ou à venir (période non terminée), triés par prochaine échéance.
function getTransfertsRecurrents() {
  return getRecurrents().filter(r=>r.type==='virement' && pocheSrc(r) && pocheDst(r))
    .map(r=>({r, prochain:getRecurrentProchaineEcheance(r)}))
    .sort((a,b)=>(a.prochain||'9999').localeCompare(b.prochain||'9999'));
}
function renderTransfertsRecurrents() {
  const recs = getTransfertsRecurrents();
  if (!recs.length) return '';
  const total = recs.filter(x=>x.prochain).reduce((s,x)=>s+x.r.montant,0);
  return `<div class="card-title" style="margin:4px 0 8px;display:flex;justify-content:space-between">
      <span>${ic('repeat')} Récurrents</span><span style="text-transform:none;letter-spacing:0">${fmt(total)}/mois</span></div>
    <div class="table-wrap" style="margin-bottom:14px"><table>
    <thead><tr><th>Virement</th><th>Jour</th><th>Prochain</th><th style="text-align:right">Montant</th><th></th></tr></thead>
    <tbody>${recs.map(({r, prochain})=>`<tr${prochain?'':' style="opacity:.55"'}>
      <td><div class="highlight" style="color:var(--text)">${esc(r.label)}</div>
        <div class="transfer-cell" style="color:var(--text3)">${esc(pocheLabel(pocheSrc(r)))} → ${esc(pocheLabel(pocheDst(r)))}</div></td>
      <td style="white-space:nowrap">le ${esc(r.jour||1)}</td>
      <td style="white-space:nowrap">${prochain ? esc(fmtDateFr(prochain)) : 'Terminé'}</td>
      <td class="blue" style="text-align:right;white-space:nowrap">${fmt(r.montant)}</td>
      <td><div class="row-actions">
        <button class="icon-btn" data-onclick="openTransfertRecurrent('${r.id}')" title="Modifier">${ic('pencil')}</button>
        <button class="icon-btn del" data-onclick="deleteRecurrent('${r.id}')" title="Supprimer">${ic('x')}</button>
      </div></td>
    </tr>`).join('')}</tbody></table></div>`;
}
function renderTransferts() {
  const wrap = document.getElementById('transfertsList');
  if (!wrap) return;
  const sub = document.getElementById('transfertsSub');
  const list = state.budget.filter(estTransfert).sort((a,b)=>b.date.localeCompare(a.date));
  const ym = today().slice(0,7);
  const ceMois = list.filter(b=>b.date.startsWith(ym));
  const nbRec = getTransfertsRecurrents().filter(x=>x.prochain).length;
  if (sub) sub.textContent = [ceMois.length ? `${ceMois.length} ce mois-ci · ${fmt(ceMois.reduce((s,b)=>s+b.montant,0))}` : '',
    nbRec ? `${nbRec} récurrent${nbRec>1?'s':''}` : ''].filter(Boolean).join(' · ');
  const recHtml = renderTransfertsRecurrents();
  if (!list.length && recHtml) { wrap.innerHTML = recHtml; return; }
  if (!list.length) {
    wrap.innerHTML = `<div class="empty-state" style="padding:28px 16px">
      <div class="empty-state-icon">${ic('transfer')}</div>
      <div class="empty-state-text">${pochesDisponibles().length<2 ? 'Ajoutez un deuxième compte (courant, livret ou compte-titres) pour pouvoir faire des virements.' : 'Aucun virement entre vos comptes. Un virement débite un compte (courant, livret, compte-titres) et crédite l\'autre, sans compter comme dépense ni revenu ; « Récurrent » le répète chaque mois.'}</div>
    </div>`;
    return;
  }
  wrap.innerHTML = recHtml + `${recHtml?`<div class="card-title" style="margin:4px 0 8px">${ic('history')} derniers virements</div>`:''}<div class="table-wrap"><table>
    <thead><tr><th>Date</th><th>Virement</th><th style="text-align:right">Montant</th><th></th></tr></thead>
    <tbody>${list.slice(0,8).map(b=>`<tr>
      <td style="white-space:nowrap">${esc(fmtDateFr(b.date))}</td>
      <td><div class="highlight" style="color:var(--text)">${b._recId?ic('repeat','ic-muted')+' ':''}${esc(b.label)}</div>
        <div class="transfer-cell" style="color:var(--text3)">${esc(pocheLabel(pocheSrc(b)))} → ${esc(pocheLabel(pocheDst(b)))}</div></td>
      <td class="blue" style="text-align:right;white-space:nowrap">${fmt(b.montant)}</td>
      <td><div class="row-actions">
        <button class="icon-btn" data-onclick="openTransfert('${b.id}')" title="Modifier">${ic('pencil')}</button>
        <button class="icon-btn del" data-onclick="deleteTransfert('${b.id}')" title="Supprimer">${ic('x')}</button>
      </div></td>
    </tr>`).join('')}</tbody>
  </table></div>${list.length>8 ? `<p class="form-hint" style="margin-top:8px">${list.length-8} virement(s) plus ancien(s) : filtrez les Opérations sur le type « Virements ».</p>` : ''}`;
}
