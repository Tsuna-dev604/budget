// ═══════════════════════════════════════
//  RAPPROCHEMENT BANCAIRE (page Comptes)
//
//  Le solde d'un compte est calculé : solde initial + opérations saisies. Une opération oubliée ou saisie
//  deux fois ne se voit nulle part. Le rapprochement compare ce calcul au solde réellement affiché par la
//  banque à une date : compte.rapprochements = [{id, date, solde}] (solde constaté, fin de journée).
//  Écart = solde calculé à cette date − solde constaté. 0 € : le compte est juste à cette date.
//  « Corriger » ajoute une opération d'ajustement datée du rapprochement (catégorie « Autre »), à faire
//  seulement après avoir cherché l'opération manquante.
// ═══════════════════════════════════════
const rapprochementsDe = c => Array.isArray(c && c.rapprochements) ? c.rapprochements : [];

function dernierRapprochement(c) {
  const l = rapprochementsDe(c);
  return l.length ? l.reduce((a,b)=>b.date>a.date ? b : a) : null;
}

// {date, constate, calcule, ecart} pour un relevé donné (par défaut le dernier), ou null.
function ecartRapprochement(c, r) {
  r = r || dernierRapprochement(c);
  if (!r) return null;
  const calcule = getSoldeCompte(c.id, r.date);
  return {date:r.date, constate:r.solde, calcule, ecart:centimes(calcule - r.solde)};
}

// Ligne affichée dans la carte du compte.
function rapprochementCarteHtml(c) {
  const e = ecartRapprochement(c);
  if (!e) return `<button type="button" class="link-btn rappro-line" data-onclick="openRapprochement('${c.id}')">${ic('check')} Comparer au solde de la banque</button>`;
  const ok = e.ecart===0;
  return `<button type="button" class="link-btn rappro-line ${ok?'ok':'ko'}" data-onclick="openRapprochement('${c.id}')" title="Solde constaté ${fmt(e.constate)} · calculé ${fmt(e.calcule)}">
    ${ok ? ic('check','ic-ok') : ic('alert','ic-warn')} ${ok ? 'Juste' : 'Écart '+fmt(e.ecart)} au ${esc(fmtDateFr(e.date))}</button>`;
}

let rapproCompteId = null;
function openRapprochement(id) {
  const c = state.comptes.find(x=>x.id===id);
  if (!c) return;
  rapproCompteId = id;
  document.getElementById('rapproTitre').textContent = `Rapprochement · ${c.label}`;
  document.getElementById('rapproDate').value = today();
  document.getElementById('rapproSolde').value = '';
  majApercuRapprochement();
  renderListeRapprochements();
  openModal('modalRapprochement');
  setTimeout(()=>document.getElementById('rapproSolde').focus(), 50);
}

// Aperçu en direct : solde calculé à la date choisie et écart avec la saisie.
function majApercuRapprochement() {
  const c = state.comptes.find(x=>x.id===rapproCompteId);
  const el = document.getElementById('rapproApercu');
  if (!c || !el) return;
  const date = document.getElementById('rapproDate').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { el.innerHTML = ''; return; }
  const calcule = getSoldeCompte(c.id, date);
  const saisi = parseFloat(String(document.getElementById('rapproSolde').value).replace(',','.'));
  const ecart = isFinite(saisi) ? centimes(calcule - saisi) : null;
  el.innerHTML = `<div class="pl-row"><span>Solde calculé au ${esc(fmtDateFr(date))}</span><span>${fmt(calcule)}</span></div>`
    + (ecart===null ? '' : `<div class="pl-row pl-row-total"><span>Écart</span><span style="color:${ecart===0?'var(--green)':'var(--red)'}">${ecart===0?'Aucun':fmt(ecart)}</span></div>`
      + (ecart===0 ? '' : `<div class="form-hint">${ecart>0
        ? 'Le calcul dépasse la banque : une dépense manque, ou un revenu est compté en trop.'
        : 'La banque dépasse le calcul : un revenu manque, ou une dépense est comptée en trop.'} Vérifiez aussi les dates (opérations saisies après le ${esc(fmtDateFr(date))}).</div>`));
}

function saveRapprochement() {
  const c = state.comptes.find(x=>x.id===rapproCompteId);
  if (!c) return;
  const date = document.getElementById('rapproDate').value;
  const solde = centimes(parseFloat(String(document.getElementById('rapproSolde').value).replace(',','.')));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date>today()) { notify('Date invalide (pas dans le futur)', true); return; }
  if (!isFinite(parseFloat(String(document.getElementById('rapproSolde').value).replace(',','.')))) { notify('Solde constaté requis', true); return; }
  c.rapprochements = rapprochementsDe(c).filter(r=>r.date!==date); // un relevé par date
  c.rapprochements.push({id:uid(), date, solde});
  c.rapprochements.sort((a,b)=>a.date.localeCompare(b.date));
  const e = ecartRapprochement(c);
  notify(e && e.ecart===0 ? 'Compte juste à cette date' : `Écart de ${fmt(e.ecart)} enregistré`, e && e.ecart!==0);
  renderAll();
  renderListeRapprochements();
  majApercuRapprochement();
}

function deleteRapprochement(rid) {
  const c = state.comptes.find(x=>x.id===rapproCompteId);
  if (!c) return;
  c.rapprochements = rapprochementsDe(c).filter(r=>r.id!==rid);
  renderAll();
  renderListeRapprochements();
}

// Ajoute l'opération qui annule l'écart, datée du relevé. Annulable par Ctrl+Z.
function corrigerEcartRapprochement(rid) {
  const c = state.comptes.find(x=>x.id===rapproCompteId);
  const r = rapprochementsDe(c).find(x=>x.id===rid);
  if (!c || !r) return;
  const e = ecartRapprochement(c, r);
  if (!e || e.ecart===0) return;
  if (!confirm(`Ajouter une opération d'ajustement de ${fmt(Math.abs(e.ecart))} (${e.ecart>0?'dépense':'revenu'}) le ${fmtDateFr(r.date)} ?\n\nÀ faire seulement si l'opération manquante est introuvable.`)) return;
  state.budget.push({id:uid(), label:'Ajustement de rapprochement', categ:'Autre', montant:Math.abs(e.ecart),
    type:e.ecart>0 ? 'depense' : 'revenu', date:r.date, compteId:c.id});
  renderAll();
  renderListeRapprochements();
  majApercuRapprochement();
  notify('Ajustement ajouté (Ctrl+Z pour annuler)');
}

function renderListeRapprochements() {
  const c = state.comptes.find(x=>x.id===rapproCompteId);
  const el = document.getElementById('rapproListe');
  if (!c || !el) return;
  const liste = [...rapprochementsDe(c)].sort((a,b)=>b.date.localeCompare(a.date));
  el.innerHTML = liste.length ? `<table class="versions-table"><thead><tr><th>Date</th><th class="num">Banque</th><th class="num">Écart</th><th></th></tr></thead><tbody>${liste.map(r=>{
    const e = ecartRapprochement(c, r);
    return `<tr><td>${esc(fmtDateFr(r.date))}</td><td class="num">${fmt(r.solde)}</td>
      <td class="num" style="color:${e.ecart===0?'var(--green)':'var(--red)'}">${e.ecart===0?'—':fmt(e.ecart)}</td>
      <td class="num"><div class="row-actions" style="justify-content:flex-end">
        ${e.ecart!==0?`<button class="btn btn-sm" data-onclick="corrigerEcartRapprochement('${r.id}')">Corriger</button>`:''}
        <button class="icon-btn del" data-onclick="deleteRapprochement('${r.id}')" title="Supprimer ce relevé">${ic('x')}</button></div></td></tr>`;
  }).join('')}</tbody></table>` : '<div class="form-hint">Aucun relevé pour ce compte.</div>';
}

// Pour le contrôle de cohérence : comptes dont le dernier rapprochement présente un écart.
function controlesRapprochement() {
  return state.comptes.map(c=>({c, e:ecartRapprochement(c)})).filter(x=>x.e && x.e.ecart!==0).map(({c,e})=>({niv:'warn', titre:'Écart de rapprochement',
    txt:`« ${esc(c.label)} » : le solde calculé au ${esc(fmtDateFr(e.date))} (${fmt(e.calcule)}) diffère de celui de la banque (${fmt(e.constate)}) de ${fmt(e.ecart)}. Une opération manque ou est en double (Comptes › rapprochement).`}));
}
