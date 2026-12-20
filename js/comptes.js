// ═══════════════════════════════════════
//  Comptes courants : CRUD et calculs de solde
// ═══════════════════════════════════════
// Solde d'un compte. Sans dateStr : solde actuel (comportement historique, inchangé).
// Avec dateStr : solde exact reconstruit à cette date, en ne comptant que les opérations
// antérieures ou égales — permet un historique fiable sans données inventées.
function getSoldeCompte(compteId, dateStr) {
  const c = state.comptes.find(x=>x.id===compteId);
  if (!c) return 0;
  // Sans dateStr : solde À CE JOUR (les opérations datées dans le futur ne comptent pas encore).
  const limite = dateStr || today();
  let solde = c.soldeInitial||0;
  state.budget.forEach(b=>{
    if (b.date > limite) return;
    if (b.compteId===compteId) {
      if (b.type==='revenu') solde += b.montant;
      else solde -= b.montant; // dépense, virement d'épargne ou virement vers un autre compte : le compte est débité
    }
    if (b.type==='virement' && b.compteDestId===compteId) solde += b.montant; // virement reçu (autre compte, vente de titres)
  });
  return centimes(solde);
}
// ── Périmètre du budget ──
// Un compte « hors budget » (ex. Caisse d'Épargne) garde ses opérations et son solde, mais ses
// opérations ne comptent ni dans les revenus/dépenses, ni dans les récaps, prévisions, anomalies,
// épargne mensuelle ou synthèse. Une opération sans compte reste comptée (comportement historique).
// Défaut quand l'utilisateur n'a encore rien choisi (horsBudget non défini) : la Caisse d'Épargne est hors budget.
// Calculé à la lecture : ne dépend donc d'aucune migration ni de l'état de synchronisation.
const estCaisseEpargne = c => /caisse\s*d.?\s*[ée]pargne/i.test(`${c.label||''} ${c.banque||''}`);
function compteHorsBudget(c) {
  return typeof c.horsBudget === 'boolean' ? c.horsBudget : estCaisseEpargne(c);
}
function compteDansBudget(compteId) {
  const c = state.comptes.find(x=>x.id===compteId);
  return !(c && compteHorsBudget(c));
}
// ── Remboursements ──
// Un remboursement (santé, achat retourné, avance faite à un proche) est saisi comme un revenu rattaché à
// la catégorie de dépense qu'il rembourse (b.rembourse). Le compte est bien crédité (getSoldeCompte), mais
// pour l'analyse il diminue cette dépense au lieu de gonfler les revenus et le taux d'épargne :
// vueAnalyse() le présente comme une dépense négative de cette catégorie.
const estRemboursement = b => !!b && b.type==='revenu' && typeof b.rembourse==='string' && b.rembourse!=='';
// ── Dépenses « Épargne » ──
// Une dépense dont la catégorie ou le libellé est « Épargne » est de l'argent mis de côté, pas consommé.
// Le compte reste débité (getSoldeCompte lit state.budget brut), mais pour l'analyse elle est traitée
// comme un virement d'épargne : hors des dépenses, elle compte dans l'épargne et le taux d'épargne.
const normEpargne = t => String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const estDepenseEpargne = b => !!b && b.type==='depense' && (normEpargne(b.categ)==='epargne' || normEpargne(b.label)==='epargne');
const vueAnalyse = b => estRemboursement(b) ? {...b, type:'depense', montant:-b.montant, categ:b.rembourse, _remb:true}
  : estDepenseEpargne(b) ? {...b, type:'virement', _depEpargne:true} : b;
// Compte joint (js/joint.js) : seule votre part des dépenses et revenus communs compte, et les versements
// de l'autre personne ne sont pas vos revenus (vueJointAnalyse renvoie alors null).
function getBudgetOps() {
  const ops = state.budget.filter(b=>compteDansBudget(b.compteId));
  const joint = typeof vueJointAnalyse==='function' && typeof comptesJoints==='function' && comptesJoints().length;
  return (joint ? [...ops.map(vueJointAnalyse).filter(Boolean), ...jointOpsAvances()] : ops).map(vueAnalyse);
}
// Fige le défaut dans les données (une seule fois par compte) pour qu'il soit sauvegardé.
function migrateComptesHorsBudget() {
  let changed = false;
  state.comptes.forEach(c=>{
    if (typeof c.horsBudget === 'boolean') return;
    c.horsBudget = estCaisseEpargne(c);
    changed = true;
  });
  return changed;
}
function compteLabel(id) {
  const c = state.comptes.find(x=>x.id===id);
  return c ? c.label : '—';
}
function populateCompteSelects() {
  const options = '<option value="">— Aucun compte —</option>' +
    state.comptes.map(c=>`<option value="${c.id}">${esc(c.label)}</option>`).join('');
  ['bCompte','salCompte','aCompteSource','csvCompte'].forEach(id=>{
    const el = document.getElementById(id);
    if (!el) return;
    const cur = el.value;
    el.innerHTML = options;
    if ([...el.options].some(o=>o.value===cur)) el.value = cur;
  });
}
function openAddCompte() {
  document.getElementById('compteModalTitle').textContent = 'Nouveau Compte';
  document.getElementById('cptEditId').value = '';
  document.getElementById('cptLabel').value = '';
  document.getElementById('cptBanque').value = '';
  document.getElementById('cptSoldeInitial').value = '0';
  document.getElementById('cptInclureBudget').checked = true;
  foyerChamp('cptTitulaire');
  document.getElementById('cptDeleteBtn').style.display = 'none';
  openModal('modalCompte');
}
function openEditCompte(id) {
  const c = state.comptes.find(x=>x.id===id);
  if (!c) return;
  document.getElementById('compteModalTitle').textContent = 'Modifier le compte';
  document.getElementById('cptEditId').value = c.id;
  document.getElementById('cptLabel').value = c.label;
  document.getElementById('cptBanque').value = c.banque||'';
  document.getElementById('cptSoldeInitial').value = c.soldeInitial||0;
  document.getElementById('cptInclureBudget').checked = !compteHorsBudget(c);
  foyerChamp('cptTitulaire', c.titulaire);
  document.getElementById('cptDeleteBtn').style.display = 'inline-block';
  openModal('modalCompte');
}
function saveCompte() {
  const editId = document.getElementById('cptEditId').value;
  const label  = document.getElementById('cptLabel').value.trim();
  const banque = document.getElementById('cptBanque').value.trim();
  const soldeInitial = parseFloat(document.getElementById('cptSoldeInitial').value)||0;
  const horsBudget = !document.getElementById('cptInclureBudget').checked;
  if (!label){notify('Nom du compte requis',true);return;}
  if (editId) {
    const idx = state.comptes.findIndex(c=>c.id===editId);
    if (idx>=0) foyerAppliquer(Object.assign(state.comptes[idx],{label,banque,soldeInitial,horsBudget}), 'cptTitulaire');
  } else {
    state.comptes.push(foyerAppliquer({id:uid(),label,banque,soldeInitial,horsBudget}, 'cptTitulaire'));
  }
  closeModal('modalCompte');
  notify(editId?'Compte modifié':'Compte enregistré');
  renderAll();
}
function deleteCompte(idParam) {
  const id = idParam || document.getElementById('cptEditId').value;
  if (!id) return;
  if (!confirm('Supprimer ce compte ? Les opérations liées resteront mais ne seront plus rattachées à un compte.')) return;
  state.comptes = state.comptes.filter(c=>c.id!==id);
  state.budget.forEach(b=>{
    if (b.compteId===id) b.compteId=null;
    // Virement vers le compte supprimé : il ne reste que le débit du compte source (argent sorti des comptes suivis).
    if (b.compteDestId===id) b.compteDestId=null;
    if (b.partageJoint===id) delete b.partageJoint; // compte joint supprimé (js/joint.js)
    if (b.regulJoint===id) delete b.regulJoint;
  });
  // Les automatismes qui pointaient vers ce compte ne doivent pas rester rattachés à un compte disparu.
  state.actifs.forEach(a=>{if(a.compteSourceId===id) a.compteSourceId=null;});
  getRecurrents().forEach(r=>{if(r.compteId===id) r.compteId=null; if(r.compteDestId===id) r.compteDestId=null;});
  // Crédits prélevés sur ce compte : plus de prélèvement automatique. Assurance-vie : versements et rachats
  // déliés du compte (leurs opérations restent, sans compte, comme les autres).
  state.passifs.forEach(p=>{ if (p.compteId===id) { delete p.compteId; delete p.prelevYm; } });
  (state.assurancesVie||[]).forEach(c=>{
    (c.mouvements||[]).forEach(m=>{ if (m.compteId===id) delete m.compteId; });
    if (c.programme && c.programme.compteId===id) delete c.programme.compteId;
  });
  closeModal('modalCompte');
  notify('Compte supprimé');
  renderAll();
}
function renderComptes() {
  populateCompteSelects();
  const container = document.getElementById('comptesList');
  if (!state.comptes.length) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);font-family:var(--font-mono);grid-column:1/-1">Aucun compte courant. Cliquez sur "+ Nouveau compte" pour commencer.</div>';
    document.getElementById('cpt-total').textContent = fmt(0);
    document.getElementById('cpt-count').textContent = '0';
    document.getElementById('cpt-min').textContent = '—';
    return;
  }
  const soldes = state.comptes.map(c=>({c, solde:getSoldeCompte(c.id)}));
  const total = soldes.reduce((s,x)=>s+x.solde,0);
  const minEntry = soldes.reduce((a,b)=>a.solde<=b.solde?a:b);

  document.getElementById('cpt-total').textContent = fmt(total);
  document.getElementById('cpt-count').textContent = state.comptes.length;
  const minEl = document.getElementById('cpt-min');
  minEl.textContent = fmt(minEntry.solde);
  const minSub = document.getElementById('cpt-min-sub');
  if (minSub) minSub.textContent = minEntry.c.label;
  minEl.className = 'card-value '+(minEntry.solde<0?'red':minEntry.solde<200?'gold':'green');

  container.innerHTML = soldes.map(({c,solde})=>{
    const nbOps = state.budget.filter(b=>b.compteId===c.id||b.compteDestId===c.id).length;
    const rev = state.budget.filter(b=>b.compteId===c.id&&b.type==='revenu').reduce((s,b)=>s+b.montant,0);
    const dep = state.budget.filter(b=>b.compteId===c.id&&b.type==='depense').reduce((s,b)=>s+b.montant,0);
    const vir = state.budget.filter(b=>b.compteId===c.id&&b.type==='virement').reduce((s,b)=>s+b.montant,0);
    const virIn = state.budget.filter(b=>b.compteDestId===c.id&&b.type==='virement').reduce((s,b)=>s+b.montant,0);
    return `<div class="card" data-acc="compte:${c.id}">
      <div class="card-header">
        <button type="button" class="link-btn card-title" data-onclick="openCompteDetail('compte','${c.id}')" title="Voir l'évolution du solde">${ic('bank')} ${esc(c.label)}</button>
        <div class="row-actions">
          <button class="icon-btn" data-onclick="openCompteDetail('compte','${c.id}')" title="Évolution du solde">${ic('line-chart')}</button>
          <button class="icon-btn" data-onclick="openEditCompte('${c.id}')" title="Modifier">${ic('pencil')}</button>
          <button class="icon-btn del" data-onclick="deleteCompte('${c.id}')" title="Supprimer">${ic('x')}</button>
        </div>
      </div>
      ${c.banque?`<div style="font-family:var(--font-mono);font-size:11px;color:var(--text3);margin-bottom:8px">${esc(c.banque)}</div>`:''}
      ${compteHorsBudget(c)||compteJoint(c)?`<div style="margin-bottom:8px">${compteHorsBudget(c)?'<span class="badge">Hors budget</span> ':''}${compteJoint(c)?`<button type="button" class="badge badge-link" data-action="jointOuvrirPage" data-id="${esc(c.id)}" title="Voir qui verse quoi">${ic('users')} Joint avec ${esc(jointNomAutre(c))}</button>`:''}</div>`:''}
      <div class="card-value ${solde<0?'red':'gold'}">${fmt(solde)}</div>
      <div class="card-sub">Solde actuel · initial ${fmt(c.soldeInitial||0)}</div>
      ${compteJoint(c)?`<div class="card-sub">Votre part (${fmtPart(jointPart(c))}) : ${fmt(soldeComptePatrimoine(c))}, comptée dans le patrimoine</div>`:''}
      ${(()=>{ const res = typeof getReserveProjetsCompte==='function' ? getReserveProjetsCompte(c.id) : 0; // js/projets.js
        return res>0 ? `<div class="card-sub">dont ${fmt(res)} réservés (projets) · <span style="color:${solde-res<0?'var(--red)':'var(--green)'}">libre ${fmt(solde-res)}</span></div>` : ''; })()}
      ${rapprochementCarteHtml(c)}
      <hr class="divider">
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;font-family:var(--font-mono);font-size:12px">
        <span style="color:var(--green)">+${fmt(rev)}</span>
        <span style="color:var(--red)">−${fmt(dep)}</span>
        ${vir>0?`<span style="color:var(--blue)" title="Virements sortants (épargne, autres comptes)">${ic('arrow-up-right')} ${fmt(vir)}</span>`:''}
        ${virIn>0?`<span style="color:var(--blue)" title="Virements reçus">${ic('arrow-down-right')} ${fmt(virIn)}</span>`:''}
        <span style="color:var(--text3)">${nbOps} opération(s)</span>
      </div>
    </div>`;
  }).join('');
}
