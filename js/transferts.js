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
  if (b._versementActif) return 'Liquidités › Épargne automatique';
  if (b._peaVenteId || b._peaDivId) return 'Investissements › Ventes & dividendes';
  return null;
}

function transfertCompteOptions(selected) {
  return state.comptes.map(c=>`<option value="${esc(c.id)}"${c.id===selected?' selected':''}>${esc(c.label)} · ${esc(fmt(getSoldeCompte(c.id)))}</option>`).join('');
}
function openTransfert(id) {
  if (state.comptes.length < 2) { notify('Il faut au moins deux comptes courants pour faire un virement', true); return; }
  const b = id ? state.budget.find(x=>x.id===id && estTransfert(x)) : null;
  const src = b ? b.compteId : state.comptes[0].id;
  const dst = b ? b.compteDestId : state.comptes[1].id;
  document.getElementById('trModalTitle').textContent = b ? 'Modifier le virement' : 'Virement entre comptes';
  document.getElementById('trEditId').value = b ? b.id : '';
  document.getElementById('trSource').innerHTML = transfertCompteOptions(src);
  document.getElementById('trDest').innerHTML = transfertCompteOptions(dst);
  document.getElementById('trMontant').value = b ? b.montant : '';
  document.getElementById('trDate').value = b ? b.date : today();
  document.getElementById('trLabel').value = b ? b.label : '';
  document.getElementById('trDeleteBtn').style.display = b ? 'inline-block' : 'none';
  updateTransfertInfo();
  openModal('modalTransfert');
  setTimeout(()=>document.getElementById('trMontant').focus(), 50);
}
function swapTransfertComptes() {
  const s = document.getElementById('trSource'), d = document.getElementById('trDest');
  const v = s.value; s.value = d.value; d.value = v;
  updateTransfertInfo();
}
function updateTransfertInfo() {
  const info = document.getElementById('trInfo');
  if (!info) return;
  const src = document.getElementById('trSource').value, dst = document.getElementById('trDest').value;
  const m = parseFloat(document.getElementById('trMontant').value)||0;
  if (src===dst) { info.innerHTML = '<span style="color:var(--red)">Choisissez deux comptes différents.</span>'; return; }
  // En modification, l'ancien virement est déjà compté dans les soldes : on l'en retire pour l'aperçu.
  const ancien = state.budget.find(b=>b.id===document.getElementById('trEditId').value);
  const corr = id => ancien ? (ancien.compteId===id ? ancien.montant : ancien.compteDestId===id ? -ancien.montant : 0) : 0;
  const apresSrc = getSoldeCompte(src) + corr(src) - m, apresDst = getSoldeCompte(dst) + corr(dst) + m;
  info.innerHTML = `Après le virement : <strong>${esc(compteLabel(src))}</strong> ${fmt(apresSrc)} · <strong>${esc(compteLabel(dst))}</strong> ${fmt(apresDst)}`
    + (apresSrc < 0 ? '<br><span style="color:var(--red)">'+ic('alert')+' Le compte débité passe à découvert.</span>' : '');
}
function saveTransfert() {
  const editId = document.getElementById('trEditId').value;
  const compteId = document.getElementById('trSource').value;
  const compteDestId = document.getElementById('trDest').value;
  const montant = parseFloat(document.getElementById('trMontant').value);
  const date = document.getElementById('trDate').value;
  if (!compteId || !compteDestId || compteId===compteDestId) { notify('Choisissez deux comptes différents', true); return; }
  if (!(montant>0)) { notify('Montant invalide', true); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { notify('Date invalide', true); return; }
  const label = document.getElementById('trLabel').value.trim() || `Virement vers ${compteLabel(compteDestId)}`;
  const op = {label, categ:CATEG_TRANSFERT, montant, type:'virement', date, compteId, compteDestId};
  const b = editId ? state.budget.find(x=>x.id===editId) : null;
  if (b) Object.assign(b, op); else state.budget.push({id:uid(), ...op});
  closeModal('modalTransfert');
  notify(b ? 'Virement modifié' : `Virement de ${fmt(montant)} enregistré`);
  renderAll();
}
function deleteTransfert(id) {
  if (!id || !confirm('Supprimer ce virement ? Les deux soldes seront rétablis.')) return;
  state.budget = state.budget.filter(b=>b.id!==id);
  closeModal('modalTransfert');
  renderAll();
}

// Page Liquidités : derniers virements entre comptes.
function renderTransferts() {
  const wrap = document.getElementById('transfertsList');
  if (!wrap) return;
  const sub = document.getElementById('transfertsSub');
  const list = state.budget.filter(estTransfert).sort((a,b)=>b.date.localeCompare(a.date));
  const ym = today().slice(0,7);
  const ceMois = list.filter(b=>b.date.startsWith(ym));
  if (sub) sub.textContent = ceMois.length ? `${ceMois.length} ce mois-ci · ${fmt(ceMois.reduce((s,b)=>s+b.montant,0))}` : '';
  if (!list.length) {
    wrap.innerHTML = `<div class="empty-state" style="padding:28px 16px">
      <div class="empty-state-icon">${ic('transfer')}</div>
      <div class="empty-state-text">${state.comptes.length<2 ? 'Ajoutez un deuxième compte courant pour pouvoir faire des virements entre vos comptes.' : 'Aucun virement entre vos comptes. Un virement débite un compte et crédite l\'autre, sans compter comme dépense ni revenu.'}</div>
    </div>`;
    return;
  }
  wrap.innerHTML = `<div class="table-wrap"><table>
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
  </table></div>${list.length>8 ? `<p class="form-hint" style="margin-top:8px">${list.length-8} virement(s) plus ancien(s) : filtrez le Budget sur le type « Virements ».</p>` : ''}`;
}
