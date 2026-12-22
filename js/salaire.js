// ═══════════════════════════════════════
//  Opérations récurrentes (salaires, virements reçus, dépenses fixes)
//  - Plusieurs opérations possibles (state.recurrents).
//  - Chaque opération est ajoutée au Budget À SA DATE chaque mois, jamais en avance
//    (plus de génération anticipée jusqu'à décembre).
//  - syncRecurrents() est idempotent : appelée à l'ouverture, après chaque modification
//    et périodiquement, elle rattrape les mois échus (nouveau mois, nouvelle année…).
//  - Une opération supprimée à la main du Budget n'est pas recréée (lastSyncYm).
// ═══════════════════════════════════════
const REC_MOIS = ['','Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];

function getRecurrents() {
  if (!state.recurrents) state.recurrents = [];
  return state.recurrents;
}

// Migration de l'ancien salaire unique (state.salaire) vers la liste de récurrents.
function migrateSalaireToRecurrents() {
  if (!state.recurrents) state.recurrents = [];
  if (!state.salaire) return false;
  const s = state.salaire;
  const id = 'rec_'+uid();
  state.recurrents.push({
    id, label:s.label||'Salaire net', type:'revenu', montant:s.montant, jour:s.jour||1,
    categ:s.categ||'Salaire', compteId:s.compteId||null,
    fromMonth:s.fromMonth, fromYear:s.fromYear, toMonth:s.toMonth||null, toYear:s.toYear||null, lastSyncYm:null
  });
  const t = today();
  // Les anciennes lignes générées à l'avance (dates futures) sont retirées : elles seront recréées à leur date.
  state.budget = state.budget.filter(b=>!(b._salaire && b.date>t));
  state.budget.forEach(b=>{ if (b._salaire) { b._recId = id; b._ym = b.date.slice(0,7); delete b._salaire; } });
  state.salaire = null;
  return true;
}

// Génère les opérations échues. Retourne true si l'état a changé.
function syncRecurrents() {
  let changed = migrateSalaireToRecurrents();
  const now = today(), nowYm = now.slice(0,7);
  getRecurrents().forEach(r=>{
    if (!r.fromYear || !r.fromMonth || !(r.montant>0)) return;
    const toYm = (r.toYear && r.toMonth) ? `${r.toYear}-${pad2(r.toMonth)}` : null;
    let ym = `${r.fromYear}-${pad2(r.fromMonth)}`;
    let guard = 0;
    while (guard++ < 600) {
      if (ym > nowYm) break;
      if (toYm && ym > toYm) break;
      const date = dateEcheance(ym, r.jour);
      if (date > now) break; // pas encore échu : on attend le jour J
      if (!r.lastSyncYm || ym > r.lastSyncYm) {
        if (!state.budget.some(b=>b._recId===r.id && b._ym===ym)) {
          const op = {
            id:uid(), label:r.label, categ:r.categ, compteId:r.compteId||null,
            montant:r.montant, type:r.type||'revenu', date, _recId:r.id, _ym:ym
          };
          if (op.type==='virement') {
            op.compteDestId = r.compteDestId||null; // virement récurrent entre comptes
            CHAMPS_POCHE_EXTRA.forEach(k=>{ if (r[k]) op[k] = r[k]; }); // livrets, comptes-titres (js/transferts.js)
          }
          state.budget.push(op);
          lastSyncReport.recurrents.push({label:r.label, montant:r.montant, type:r.type||'revenu', date});
        }
        r.lastSyncYm = ym;
        changed = true;
      }
      ym = nextYm(ym);
    }
  });
  return changed;
}
// Compatibilité avec l'ancien nom
function applySalaire() { return syncRecurrents(); }

// Prochaine date à laquelle l'opération sera ajoutée au Budget (null si la période est terminée).
function getRecurrentProchaineEcheance(r) {
  if (!r.fromYear || !r.fromMonth || !(r.montant>0)) return null;
  const now = today(), nowYm = now.slice(0,7);
  const startYm = `${r.fromYear}-${pad2(r.fromMonth)}`;
  const toYm = (r.toYear && r.toMonth) ? `${r.toYear}-${pad2(r.toMonth)}` : null;
  let ym = startYm > nowYm ? startYm : nowYm;
  for (let i=0; i<3; i++) {
    if (toYm && ym > toYm) return null;
    const date = dateEcheance(ym, r.jour);
    if (date > now) return date;
    ym = nextYm(ym);
  }
  return null;
}

// Bouton « Appliquer les échéances » : lance la synchronisation à la demande et dit ce qui s'est passé.
function applyEcheancesNow() {
  runAutoSync();
  renderAll();
  if (document.getElementById('modalRecurrents').classList.contains('open')) renderRecurrentsList();
  if (!notifySyncReport()) notify('Tout est à jour : aucune échéance à appliquer');
}

// ── Liste ──
function openRecurrentsModal() {
  renderRecurrentsList();
  openModal('modalRecurrents');
}
function openSalaireModal() { openRecurrentsModal(); } // compatibilité

function renderRecurrentsList() {
  const el = document.getElementById('recurrentsList');
  if (!el) return;
  const recs = getRecurrents();
  if (!recs.length) {
    el.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text3);font-family:var(--font-mono);font-size:12px">Aucune opération récurrente. Cliquez sur « + Ajouter » pour créer un salaire ou un virement.</div>';
    return;
  }
  el.innerHTML = recs.map(r=>{
    const isRev = (r.type||'revenu')==='revenu', isVir = r.type==='virement';
    const depuis = `${REC_MOIS[r.fromMonth]||''} ${esc(r.fromYear||'')}`;
    const jusqua = (r.toYear && r.toMonth) ? ` → ${REC_MOIS[r.toMonth]||''} ${esc(r.toYear)}` : '';
    const prochaine = getRecurrentProchaineEcheance(r);
    // Sans compte rattaché, l'opération apparaît dans le Budget mais n'a aucun effet sur un solde de compte.
    const compteOk = r.compteId && state.comptes.some(c=>c.id===r.compteId);
    const compteTxt = isVir ? `${esc(pocheLabel(pocheSrc(r)))} → ${esc(pocheLabel(pocheDst(r)))}`
      : compteOk ? esc(compteLabel(r.compteId))
      : (state.comptes.length ? '<span style="color:var(--red)">'+ic('alert')+' sans compte : aucun solde mis à jour</span>' : 'sans compte');
    return `<div class="alloc-row" style="gap:12px">
      <div style="min-width:0">
        <div style="color:var(--text);font-weight:500">${esc(r.label)} <span class="badge ${isRev?'badge-green':isVir?'badge-blue':'badge-red'}" style="margin-left:6px">${isRev?'Revenu':isVir?'Virement':'Dépense'}</span></div>
        <div style="font-family:var(--font-mono);font-size:11px;color:var(--text3);margin-top:2px">le ${esc(r.jour||1)} du mois · ${esc(r.categ||'—')} · ${compteTxt} · ${depuis}${jusqua}</div>
        <div style="font-family:var(--font-mono);font-size:11px;color:var(--text3);margin-top:2px">${prochaine ? 'Prochaine échéance : '+fmtDateFr(prochaine) : 'Période terminée'}</div>
      </div>
      <div style="display:flex;align-items:center;gap:10px;flex-shrink:0">
        <span style="font-family:var(--font-mono);color:${isRev?'var(--green)':isVir?'var(--blue)':'var(--red)'}">${isRev?'+':isVir?ic('transfer')+' ':'−'}${fmt(r.montant)}</span>
        <div class="row-actions">
          <button class="icon-btn" data-onclick="openRecurrentForm('${r.id}')" title="Modifier">${ic('pencil')}</button>
          <button class="icon-btn del" data-onclick="deleteRecurrent('${r.id}')" title="Supprimer">${ic('x')}</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

// ── Formulaire ──
function recurrentCategOptions(type, selected) {
  const list = type==='virement' ? [CATEG_TRANSFERT] : type==='depense' ? CATEG_DEPENSE : CATEG_REVENU;
  const sel = document.getElementById('salCateg');
  sel.innerHTML = list.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
  sel.value = list.includes(selected) ? selected : list[0];
}
function onRecurrentTypeChange() {
  recurrentCategOptions(document.getElementById('salType').value, '');
  // Le libellé proposé par défaut (« Salaire net ») ne convient plus si le type change.
  const lbl = document.getElementById('salLabel');
  if (lbl.value==='Salaire net' && !document.getElementById('salEditId').value) lbl.value = '';
  toggleRecurrentVirementFields();
}
// Virement entre comptes : pas de catégorie, un compte débité et un compte crédité.
function toggleRecurrentVirementFields() {
  const vir = document.getElementById('salType').value==='virement';
  document.getElementById('salCategWrap').style.display = vir ? 'none' : '';
  document.getElementById('salCompteDestWrap').style.display = vir ? '' : 'none';
  document.getElementById('salCompteLabel').textContent = vir ? 'Compte débité' : 'Compte associé';
}
function openRecurrentForm(id) {
  populateCompteSelects();
  const r = id ? getRecurrents().find(x=>x.id===id) : null;
  // Un virement touchant un livret ou un compte-titres se modifie dans la fenêtre de virement, qui connaît ces comptes.
  if (r && r.type==='virement' && touchePoche(r)) { closeModal('modalRecurrent'); openTransfertRecurrent(r.id); return; }
  const now = new Date();
  const type = r ? (r.type||'revenu') : 'revenu';
  document.getElementById('recModalTitle').textContent = r ? 'Modifier l\'opération récurrente' : 'Nouvelle opération récurrente';
  document.getElementById('salEditId').value = r ? r.id : '';
  document.getElementById('salType').value = type;
  recurrentCategOptions(type, r ? r.categ : 'Salaire');
  document.getElementById('salLabel').value = r ? r.label : (type==='revenu' ? 'Salaire net' : '');
  document.getElementById('salMontant').value = r ? r.montant : '';
  document.getElementById('salJour').value = r ? (r.jour||1) : 1;
  // Nouveau : on propose d'office le premier compte (sinon l'opération n'alimente aucun solde).
  document.getElementById('salCompte').value = r ? (r.compteId||'') : (state.comptes[0] ? state.comptes[0].id : '');
  document.getElementById('salCompteDest').innerHTML = state.comptes.map(c=>`<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('');
  document.getElementById('salCompteDest').value = r && r.compteDestId ? r.compteDestId : (state.comptes[1] ? state.comptes[1].id : '');
  toggleRecurrentVirementFields();
  document.getElementById('salFromMonth').value = r ? r.fromMonth : now.getMonth()+1;
  document.getElementById('salFromYear').value = r ? r.fromYear : now.getFullYear();
  document.getElementById('salToMonth').value = r ? (r.toMonth||'') : '';
  document.getElementById('salToYear').value = r ? (r.toYear||'') : '';
  document.getElementById('salDeleteBtn').style.display = r ? 'inline-block' : 'none';
  openModal('modalRecurrent');
}

function saveRecurrent() {
  const editId = document.getElementById('salEditId').value;
  const montant = centimes(parseFloat(document.getElementById('salMontant').value));
  const fromY = parseInt(document.getElementById('salFromYear').value);
  if (!montant || montant<=0 || !fromY) { notify('Montant et date de départ requis', true); return; }
  const type = document.getElementById('salType').value;
  const compteDestId = type==='virement' ? (document.getElementById('salCompteDest').value||null) : null;
  if (type==='virement') {
    const src = document.getElementById('salCompte').value;
    if (!src || !compteDestId || src===compteDestId) { notify('Un virement récurrent demande deux comptes différents', true); return; }
  }
  const rec = {
    id: editId || ('rec_'+uid()),
    label: document.getElementById('salLabel').value.trim() || (type==='revenu' ? 'Revenu récurrent' : type==='virement' ? `Virement vers ${compteLabel(compteDestId)}` : 'Dépense récurrente'),
    compteDestId,
    type, montant,
    jour: clampJourMois(document.getElementById('salJour').value),
    categ: document.getElementById('salCateg').value,
    compteId: document.getElementById('salCompte').value || null,
    fromMonth: parseInt(document.getElementById('salFromMonth').value),
    fromYear: fromY,
    toMonth: parseInt(document.getElementById('salToMonth').value)||null,
    toYear: parseInt(document.getElementById('salToYear').value)||null,
    lastSyncYm: null
  };
  enregistrerRecurrent(rec, editId);
  closeModal('modalRecurrent');
  if (document.getElementById('modalRecurrents').classList.contains('open')) renderRecurrentsList();
  renderAll();
  notify('Opération récurrente enregistrée');
}

// Ajoute ou remplace une opération récurrente puis génère les échéances déjà passées.
// Partagé par le formulaire des récurrents et la fenêtre de virement (« Répéter chaque mois », js/transferts.js).
function enregistrerRecurrent(rec, editId) {
  if (editId) {
    // Les mois déjà ajoutés au Budget : les réécrire (correction d'une erreur) ou les conserver
    // (ex. augmentation de salaire : les anciens mois gardent leur ancien montant).
    const nowYm = today().slice(0,7);
    const dejaGenere = state.budget.some(b=>b._recId===editId);
    const reecrire = !dejaGenere || confirm('Appliquer cette modification aux mois déjà ajoutés aux Opérations ?\n\nOK = oui, tout régénérer · Annuler = non, seulement à partir de ce mois');
    const retirer = pred => { state.budget.filter(pred).forEach(defaireVirementPoches); state.budget = state.budget.filter(b=>!pred(b)); };
    if (reecrire) {
      retirer(b=>b._recId===editId);
    } else {
      retirer(b=>b._recId===editId && (b._ym||b.date.slice(0,7)) >= nowYm);
      rec.lastSyncYm = prevYm(nowYm);
    }
    const idx = getRecurrents().findIndex(x=>x.id===editId);
    if (idx>=0) state.recurrents[idx] = rec; else state.recurrents.push(rec);
  } else {
    getRecurrents().push(rec);
  }
  runAutoSync();
}

function deleteRecurrent(id) {
  if (!id || !confirm('Supprimer cette opération récurrente ?')) return;
  const garder = confirm('Conserver les opérations déjà ajoutées ?\n\nOK = les conserver · Annuler = les supprimer aussi');
  state.recurrents = getRecurrents().filter(r=>r.id!==id);
  if (garder) state.budget.forEach(b=>{ if (b._recId===id) { delete b._recId; delete b._ym; } });
  else { state.budget.filter(b=>b._recId===id).forEach(defaireVirementPoches); state.budget = state.budget.filter(b=>b._recId!==id); }
  closeModal('modalRecurrent');
  renderRecurrentsList();
  renderAll();
  notify('Opération récurrente supprimée');
}
function deleteSalaire() { /* ancien point d'entrée, remplacé par deleteRecurrent */ }

function renderSalaireBadge() {
  const recs = getRecurrents();
  const rev = recs.filter(r=>(r.type||'revenu')==='revenu').reduce((s,r)=>s+r.montant,0);
  const html = recs.length
    ? `<button type="button" class="salary-badge" data-onclick="openRecurrentsModal()" title="Gérer les opérations récurrentes">
        ${ic('repeat')} ${recs.length} récurrent${recs.length>1?'s':''} · ${fmt(rev)}/mois de revenus
      </button>`
    : '';
  ['salaryBadgeWrap','salaryBadgeWrapSettings'].forEach(id=>{
    const wrap = document.getElementById(id);
    if (wrap) wrap.innerHTML = html;
  });
}
