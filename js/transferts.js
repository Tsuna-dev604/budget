// ═══════════════════════════════════════
//  VIREMENTS ENTRE COMPTES COURANTS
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
const estTransfert = b => b && b.type==='virement' && !!b.compteDestId && !!b.compteId;
// Mouvement lié à un autre écran (épargne programmée, vente ou dividende de titres) : modifiable là-bas seulement.
function origineLiee(b) {
  if (b._versementActif) return 'Comptes › Épargne automatique';
  if (b._peaVenteId || b._peaDivId) return 'Investissements › Ventes & dividendes';
  if (b._peaAchatId) return 'Investissements › détail de la position (achat)';
  return null;
}

function transfertCompteOptions(selected) {
  return state.comptes.map(c=>`<option value="${esc(c.id)}"${c.id===selected?' selected':''}>${esc(c.label)} · ${esc(fmt(getSoldeCompte(c.id)))}</option>`).join('');
}
// Virement ponctuel (id = opération du Budget) ; nouveau virement si id est absent.
function openTransfert(id) {
  if (state.comptes.length < 2) { notify('Il faut au moins deux comptes courants pour faire un virement', true); return; }
  const b = id ? state.budget.find(x=>x.id===id && estTransfert(x)) : null;
  remplirModaleTransfert({
    titre: b ? 'Modifier le virement' : 'Virement entre comptes',
    editId: b ? b.id : '', recId: '',
    src: b ? b.compteId : state.comptes[0].id, dst: b ? b.compteDestId : state.comptes[1].id,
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
    src: r.compteId, dst: r.compteDestId, montant: r.montant,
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
    ? `<div style="margin-bottom:6px">${ic('repeat')} Échéance d'un virement récurrent : la modification ne concerne que ce mois. <button type="button" class="link-btn" style="color:var(--gold)" onclick="openTransfertRecurrent('${esc(recOrigine)}')">Modifier la récurrence</button></div>` : '';
  if (document.getElementById('trRepeat').checked) {
    const date = document.getElementById('trDate').value || today();
    const jour = clampJourMois(document.getElementById('trJour').value);
    const premier = dateEcheance(premierMoisRecurrence(date, jour), jour);
    const fin = document.getElementById('trFin').value;
    const passees = premier <= today();
    info.innerHTML = noteRec + `${m>0?`<strong>${fmt(m)}</strong> `:''}de <strong>${esc(compteLabel(src))}</strong> vers <strong>${esc(compteLabel(dst))}</strong>, le ${jour} de chaque mois${jour>28?' (dernier jour des mois plus courts)':''}.`
      + `<br>Premier virement : <strong>${fmtDateFr(premier)}</strong>${fin?` · dernier : ${esc(new Date(fin+'-01T00:00:00').toLocaleDateString('fr-FR',{month:'long',year:'numeric'}))}`:' · sans date de fin'}.`
      + (passees && !document.getElementById('trEditRecId').value
          ? (premier===today() ? '<br>Le premier virement est passé aujourd\'hui, dès l\'enregistrement.' : '<br>Les échéances déjà passées depuis cette date sont ajoutées tout de suite.') : '');
    return;
  }
  // En modification, l'ancien virement est déjà compté dans les soldes : on l'en retire pour l'aperçu.
  const ancien = state.budget.find(b=>b.id===document.getElementById('trEditId').value);
  const corr = id => ancien ? (ancien.compteId===id ? ancien.montant : ancien.compteDestId===id ? -ancien.montant : 0) : 0;
  const apresSrc = getSoldeCompte(src) + corr(src) - m, apresDst = getSoldeCompte(dst) + corr(dst) + m;
  info.innerHTML = noteRec + `Après le virement : <strong>${esc(compteLabel(src))}</strong> ${fmt(apresSrc)} · <strong>${esc(compteLabel(dst))}</strong> ${fmt(apresDst)}`
    + (apresSrc < 0 ? '<br><span style="color:var(--red)">'+ic('alert')+' Le compte débité passe à découvert.</span>' : '');
}
function saveTransfert() {
  const editId = document.getElementById('trEditId').value;
  const recId = document.getElementById('trEditRecId').value;
  const compteId = document.getElementById('trSource').value;
  const compteDestId = document.getElementById('trDest').value;
  const montant = centimes(parseFloat(document.getElementById('trMontant').value));
  const date = document.getElementById('trDate').value;
  if (!compteId || !compteDestId || compteId===compteDestId) { notify('Choisissez deux comptes différents', true); return; }
  if (!(montant>0)) { notify('Montant invalide', true); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { notify('Date invalide', true); return; }
  const label = document.getElementById('trLabel').value.trim() || `Virement vers ${compteLabel(compteDestId)}`;

  if (document.getElementById('trRepeat').checked) {
    // Virement récurrent : une opération récurrente de type « virement » (js/salaire.js), générée au jour J
    // de chaque mois, jamais en avance ; les mois déjà échus depuis la date de départ sont rattrapés.
    const jour = clampJourMois(document.getElementById('trJour').value);
    const fin = document.getElementById('trFin').value;
    const debutYm = premierMoisRecurrence(date, jour);
    if (fin && fin < debutYm) { notify('La date de fin précède le premier virement', true); return; }
    const [fy, fm] = debutYm.split('-').map(Number);
    const rec = {id: recId || ('rec_'+uid()), label, type:'virement', montant, jour, categ:CATEG_TRANSFERT,
      compteId, compteDestId, fromMonth:fm, fromYear:fy,
      toMonth: fin ? parseInt(fin.slice(5,7)) : null, toYear: fin ? parseInt(fin.slice(0,4)) : null, lastSyncYm:null};
    enregistrerRecurrent(rec, recId || null);
    closeModal('modalTransfert');
    const prochain = getRecurrentProchaineEcheance(rec);
    notify(recId ? 'Virement récurrent modifié' : `Virement récurrent de ${fmt(montant)} programmé${prochain?` · prochain le ${fmtDateFr(prochain)}`:''}`);
    renderAll();
    return;
  }
  const op = {label, categ:CATEG_TRANSFERT, montant, type:'virement', date, compteId, compteDestId};
  const b = editId ? state.budget.find(x=>x.id===editId) : null;
  if (b) Object.assign(b, op); else state.budget.push({id:uid(), ...op});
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
  return getRecurrents().filter(r=>r.type==='virement')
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
        <div class="transfer-cell" style="color:var(--text3)">${esc(compteLabel(r.compteId))} → ${esc(compteLabel(r.compteDestId))}</div></td>
      <td style="white-space:nowrap">le ${esc(r.jour||1)}</td>
      <td style="white-space:nowrap">${prochain ? esc(fmtDateFr(prochain)) : 'Terminé'}</td>
      <td class="blue" style="text-align:right;white-space:nowrap">${fmt(r.montant)}</td>
      <td><div class="row-actions">
        <button class="icon-btn" onclick="openTransfertRecurrent('${r.id}')" title="Modifier">${ic('pencil')}</button>
        <button class="icon-btn del" onclick="deleteRecurrent('${r.id}')" title="Supprimer">${ic('x')}</button>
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
      <div class="empty-state-text">${state.comptes.length<2 ? 'Ajoutez un deuxième compte courant pour pouvoir faire des virements entre vos comptes.' : 'Aucun virement entre vos comptes. Un virement débite un compte et crédite l\'autre, sans compter comme dépense ni revenu ; « Récurrent » le répète chaque mois.'}</div>
    </div>`;
    return;
  }
  wrap.innerHTML = recHtml + `${recHtml?`<div class="card-title" style="margin:4px 0 8px">${ic('history')} derniers virements</div>`:''}<div class="table-wrap"><table>
    <thead><tr><th>Date</th><th>Virement</th><th style="text-align:right">Montant</th><th></th></tr></thead>
    <tbody>${list.slice(0,8).map(b=>`<tr>
      <td style="white-space:nowrap">${esc(fmtDateFr(b.date))}</td>
      <td><div class="highlight" style="color:var(--text)">${b._recId?ic('repeat','ic-muted')+' ':''}${esc(b.label)}</div>
        <div class="transfer-cell" style="color:var(--text3)">${esc(compteLabel(b.compteId))} → ${esc(compteLabel(b.compteDestId))}</div></td>
      <td class="blue" style="text-align:right;white-space:nowrap">${fmt(b.montant)}</td>
      <td><div class="row-actions">
        <button class="icon-btn" onclick="openTransfert('${b.id}')" title="Modifier">${ic('pencil')}</button>
        <button class="icon-btn del" onclick="deleteTransfert('${b.id}')" title="Supprimer">${ic('x')}</button>
      </div></td>
    </tr>`).join('')}</tbody>
  </table></div>${list.length>8 ? `<p class="form-hint" style="margin-top:8px">${list.length-8} virement(s) plus ancien(s) : filtrez les Opérations sur le type « Virements ».</p>` : ''}`;
}
