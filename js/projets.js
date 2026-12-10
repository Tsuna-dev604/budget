// ═══════════════════════════════════════
//  PROJETS — argent mis de côté SUR UN COMPTE COURANT pour un achat à venir (cadeau, voyage, apport…)
//
//  L'argent ne bouge pas : aucun virement, aucune opération. Un projet « réserve » une partie du solde
//  d'un compte, et l'application montre ce qui reste vraiment libre (solde − réservé).
//
//  Modèle (state.projets) :
//    {id, label, compteId, cible, echeance:'AAAA-MM'|'', mensuel (montant actuel), debut:'AAAA-MM',
//     paliers:[{depuis:'AAAA-MM', montant}] (historique des mensualités ; absent = `mensuel` depuis le début),
//     mouvements:[{id, date:'AAAA-MM-JJ', montant (+ mis de côté / − retiré), note}],
//     statut:'en_cours'|'realise', realiseLe:'AAAA-MM-JJ', depenseId}
//
//  Montant réservé : calculé MOIS PAR MOIS, du premier mois utile au mois en cours.
//    - Début de chaque mois (entre le mois de début et l'échéance) : la mensualité EN VIGUEUR CE MOIS-LÀ est
//      ajoutée, limitée à ce qui manque pour atteindre la cible. Changer la mensualité ne réécrit donc pas
//      les mois passés (paliers), et un retrait fait après la cible n'est pas effacé : les mois suivants
//      complètent à nouveau jusqu'à la cible.
//    - Puis les mouvements ponctuels datés de ce mois (jamais ceux datés après aujourd'hui).
//    - Mouvements ponctuels : ajout (ex. une prime) ou retrait (ex. dépense imprévue financée par le projet).
//  Un projet réalisé ne réserve plus rien : l'achat est une dépense ordinaire du compte (créée au besoin
//  depuis la fenêtre « Réaliser »), il apparaît donc normalement dans le budget et les récapitulatifs.
// ═══════════════════════════════════════
const ymCourant = () => today().slice(0,7);
const ymValide = s => typeof s==='string' && /^\d{4}-\d{2}$/.test(s);
// Nombre de mois de a à b inclus (0 si b < a).
function nbMoisInclus(a, b) {
  const [y1,m1] = a.split('-').map(Number), [y2,m2] = b.split('-').map(Number);
  return Math.max(0, (y2-y1)*12 + (m2-m1) + 1);
}
const projetsListe = () => Array.isArray(state.projets) ? state.projets : [];
const projetsEnCours = () => projetsListe().filter(p=>p.statut!=='realise');

// Mensualité en vigueur un mois donné (0 avant le mois de début).
function projetMensuelDuMois(p, ym) {
  if (!ymValide(p.debut) || ym < p.debut) return 0;
  const paliers = (Array.isArray(p.paliers) ? p.paliers : []).filter(x=>x && ymValide(x.depuis)).sort((a,b)=>a.depuis.localeCompare(b.depuis));
  if (!paliers.length) return Math.max(0, +p.mensuel||0);
  let v = +paliers[0].montant||0;                 // avant le premier palier : son montant (début avancé après coup)
  paliers.forEach(x=>{ if (x.depuis<=ym) v = +x.montant||0; });
  return Math.max(0, v);
}
// Montant réservé d'un projet : {mensuel (part automatique), ponctuel, total}, à la fin du mois `jusqua`
// (défaut : aujourd'hui). Les mouvements datés après aujourd'hui ne comptent jamais.
function getProjetReserve(p, jusqua) {
  const finYm = ymValide(jusqua) && jusqua<ymCourant() ? jusqua : ymCourant();
  const limite = finYm===ymCourant() ? today() : `${finYm}-31`;
  const mvts = (p.mouvements||[]).filter(m=>m && typeof m.date==='string' && /^\d{4}-\d{2}-\d{2}$/.test(m.date) && m.date<=limite);
  const parMois = {};
  mvts.forEach(m=>{ const k = m.date.slice(0,7); parMois[k] = (parMois[k]||0) + (+m.montant||0); });
  const cible = +p.cible||0;
  const finAuto = ymValide(p.echeance) && p.echeance<finYm ? p.echeance : finYm;
  const moisMvts = Object.keys(parMois).sort();
  let ym = [ymValide(p.debut) ? p.debut : null, moisMvts[0]].filter(Boolean).sort()[0];
  let auto = 0, ponctuel = 0, solde = 0;
  for (let garde = 0; ym && ym<=finYm && garde<1200; garde++, ym = nextYm(ym)) {
    if (ym<=finAuto) {
      const a = Math.max(0, Math.min(projetMensuelDuMois(p, ym), cible - solde));
      auto += a; solde += a;
    }
    if (parMois[ym]) { ponctuel += parMois[ym]; solde += parMois[ym]; }
  }
  return {mensuel:centimes(auto), ponctuel:centimes(ponctuel), total:centimes(solde)};
}
// Nouvelle mensualité à partir du mois `ym` (défaut : mois en cours) : les mois précédents gardent l'ancienne.
function appliquerNouvelleMensualite(p, montant, ym) {
  ym = ym || ymCourant();
  montant = Math.max(0, +montant||0);
  if (!ymValide(p.debut) || ym<=p.debut) { delete p.paliers; p.mensuel = montant; return; } // pas encore commencé
  if (projetMensuelDuMois(p, ym)===montant) { p.mensuel = montant; return; }
  const paliers = Array.isArray(p.paliers) && p.paliers.length ? p.paliers.filter(x=>x && ymValide(x.depuis))
    : [{depuis:p.debut, montant:Math.max(0, +p.mensuel||0)}];
  p.paliers = [...paliers.filter(x=>x.depuis<ym), {depuis:ym, montant}];
  p.mensuel = montant;
}
// Total réservé par les projets en cours sur un compte.
function getReserveProjetsCompte(compteId) {
  return centimes(projetsEnCours().filter(p=>p.compteId===compteId).reduce((s,p)=>s+getProjetReserve(p).total, 0));
}

// Mois où la cible sera atteinte au rythme mensuel actuel (null si pas de mise de côté mensuelle).
function projetMoisAtteinte(p, reserve) {
  const reste = (+p.cible||0) - reserve;
  if (reste<=0) return ymCourant();
  if (!((+p.mensuel||0)>0)) return null;
  let ym = ymCourant();
  for (let i=0, n=Math.ceil(reste/p.mensuel - 1e-9); i<n; i++) ym = nextYm(ym);
  return ym;
}
const fmtMoisAn = ym => { if (!ymValide(ym)) return '—'; const [y,m] = ym.split('-').map(Number); return `${(MOIS_LONG[m]||'').toLowerCase()} ${y}`; };
// Mois depuis lequel la mensualité actuelle s'applique.
const projetMensuelDepuis = p => { const pl = (Array.isArray(p.paliers)?p.paliers:[]).filter(x=>x && ymValide(x.depuis)).map(x=>x.depuis).sort(); return pl.length ? pl[pl.length-1] : p.debut; };

// ── Fenêtre projet ──
function projetCompteOptions(selId) {
  return state.comptes.map(c=>`<option value="${esc(c.id)}"${c.id===selId?' selected':''}>${esc(c.label)}</option>`).join('')
    || '<option value="">— Aucun compte courant —</option>';
}
function openAddProjet() {
  document.getElementById('projetModalTitle').textContent = 'Nouveau projet';
  document.getElementById('pjEditId').value = '';
  document.getElementById('pjLabel').value = '';
  document.getElementById('pjCompte').innerHTML = projetCompteOptions(state.comptes[0]?.id);
  document.getElementById('pjCible').value = '';
  document.getElementById('pjEcheance').value = '';
  document.getElementById('pjMensuel').value = '';
  document.getElementById('pjDebut').value = ymCourant();
  document.getElementById('pjDeja').value = '';
  document.getElementById('pjDejaWrap').style.display = '';
  document.getElementById('pjDeleteBtn').style.display = 'none';
  majSuggestionProjet();
  openModal('modalProjet');
}
function openEditProjet(id) {
  const p = projetsListe().find(x=>x.id===id);
  if (!p) return;
  document.getElementById('projetModalTitle').textContent = 'Modifier le projet';
  document.getElementById('pjEditId').value = id;
  document.getElementById('pjLabel').value = p.label;
  document.getElementById('pjCompte').innerHTML = projetCompteOptions(p.compteId);
  document.getElementById('pjCible').value = p.cible;
  document.getElementById('pjEcheance').value = p.echeance||'';
  document.getElementById('pjMensuel').value = p.mensuel||'';
  document.getElementById('pjDebut').value = p.debut||ymCourant();
  document.getElementById('pjDejaWrap').style.display = 'none'; // déjà réservé : passe ensuite par « Ajouter / retirer »
  document.getElementById('pjDeleteBtn').style.display = 'inline-block';
  majSuggestionProjet();
  openModal('modalProjet');
}
// Mise de côté mensuelle nécessaire pour atteindre la cible à l'échéance (aide à la saisie, rien n'est imposé).
function majSuggestionProjet() {
  const el = document.getElementById('pjSuggestion');
  if (!el) return;
  const cible = parseFloat(document.getElementById('pjCible').value)||0;
  const echeance = document.getElementById('pjEcheance').value;
  const debut = document.getElementById('pjDebut').value || ymCourant();
  const editId = document.getElementById('pjEditId').value;
  const p = editId && projetsListe().find(x=>x.id===editId);
  if (!(cible>0) || !ymValide(echeance) || !ymValide(debut)) { el.textContent = ''; return; }
  // Projet existant déjà commencé : la nouvelle mensualité vaudra à partir de ce mois, sur ce qui est réservé à fin du mois dernier.
  const enCoursDepuis = p && debut<ymCourant();
  const deja = enCoursDepuis ? getProjetReserve({...p, debut}, prevYm(ymCourant())).total
    : p ? getProjetReserve({...p, paliers:[], mensuel:0}).ponctuel : (parseFloat(document.getElementById('pjDeja').value)||0);
  const mois = nbMoisInclus(enCoursDepuis ? ymCourant() : debut, echeance);
  if (mois<=0) { el.textContent = 'L\'échéance est avant le mois de début.'; return; }
  const besoin = Math.max(0, cible-deja)/mois;
  el.innerHTML = `Pour atteindre ${fmt(cible,0)} en ${fmtMoisAn(echeance)} : <strong>${fmt(Math.ceil(besoin*100)/100)}/mois</strong> sur ${mois} mois`
    + ` <button type="button" class="btn btn-sm" data-action="projetAppliquerSuggestion" data-montant="${Math.ceil(besoin)}">Utiliser ${fmt(Math.ceil(besoin),0)}</button>`;
}
function saveProjet() {
  const editId = document.getElementById('pjEditId').value;
  const label = document.getElementById('pjLabel').value.trim();
  const compteId = document.getElementById('pjCompte').value;
  const cible = centimes(parseFloat(document.getElementById('pjCible').value));
  const echeance = document.getElementById('pjEcheance').value;
  const mensuel = centimes(parseFloat(document.getElementById('pjMensuel').value)||0);
  const debut = document.getElementById('pjDebut').value || ymCourant();
  if (!label || !(cible>0)) { notify('Libellé et montant cible requis', true); return; }
  if (!compteId) { notify('Créez d\'abord un compte courant (page Comptes)', true); return; }
  if (mensuel<0) { notify('Mise de côté mensuelle invalide', true); return; }
  if (echeance && !ymValide(echeance)) { notify('Échéance invalide', true); return; }
  if (!ymValide(debut)) { notify('Mois de début invalide', true); return; }
  if (!Array.isArray(state.projets)) state.projets = [];
  if (editId) {
    const p = state.projets.find(x=>x.id===editId);
    if (p) { Object.assign(p, {label, compteId, cible, echeance, debut}); appliquerNouvelleMensualite(p, mensuel); }
  } else {
    const deja = centimes(parseFloat(document.getElementById('pjDeja').value)||0);
    const mouvements = deja>0 ? [{id:uid(), date:today(), montant:deja, note:'Déjà mis de côté'}] : [];
    state.projets.push({id:uid(), label, compteId, cible, echeance, mensuel, debut, mouvements, statut:'en_cours'});
  }
  closeModal('modalProjet');
  notify(editId ? 'Projet modifié' : 'Projet créé');
  renderAll();
}
function deleteProjet(id) {
  if (!id || !confirm('Supprimer ce projet ? Aucune opération n\'est supprimée.')) return;
  state.projets = projetsListe().filter(p=>p.id!==id);
  closeModal('modalProjet');
  notify('Projet supprimé');
  renderAll();
}

// ── Ajouter / retirer ponctuellement ──
function openMouvementProjet(id) {
  const p = projetsListe().find(x=>x.id===id);
  if (!p) return;
  document.getElementById('pjmProjetId').value = id;
  document.getElementById('pjmTitre').textContent = p.label;
  document.getElementById('pjmSens').value = 'ajout';
  document.getElementById('pjmMontant').value = '';
  document.getElementById('pjmDate').value = today();
  document.getElementById('pjmNote').value = '';
  openModal('modalProjetMouvement');
}
function saveMouvementProjet() {
  const p = projetsListe().find(x=>x.id===document.getElementById('pjmProjetId').value);
  if (!p) return;
  const sens = document.getElementById('pjmSens').value;
  const montant = centimes(parseFloat(String(document.getElementById('pjmMontant').value).replace(',','.')));
  const date = document.getElementById('pjmDate').value;
  const note = document.getElementById('pjmNote').value.trim();
  if (!(montant>0)) { notify('Montant invalide', true); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { notify('Date invalide', true); return; }
  if (sens==='retrait' && montant > getProjetReserve(p).total + 0.004) { notify('Le retrait dépasse le montant réservé', true); return; }
  if (!Array.isArray(p.mouvements)) p.mouvements = [];
  p.mouvements.push({id:uid(), date, montant: sens==='retrait' ? -montant : montant, note});
  closeModal('modalProjetMouvement');
  notify(sens==='retrait' ? 'Retrait enregistré' : 'Montant mis de côté');
  renderAll();
}
function deleteMouvementProjet(projetId, mvtId) {
  const p = projetsListe().find(x=>x.id===projetId);
  if (!p || !confirm('Supprimer ce mouvement ?')) return;
  p.mouvements = (p.mouvements||[]).filter(m=>m.id!==mvtId);
  renderAll();
}

// ── Réaliser : le projet ne réserve plus rien, la dépense peut être créée sur le compte ──
function openRealiserProjet(id) {
  const p = projetsListe().find(x=>x.id===id);
  if (!p) return;
  const r = getProjetReserve(p).total;
  document.getElementById('pjrProjetId').value = id;
  document.getElementById('pjrTitre').textContent = p.label;
  document.getElementById('pjrMontant').value = r>0 ? r : p.cible;
  document.getElementById('pjrDate').value = today();
  document.getElementById('pjrCateg').innerHTML = CATEG_DEPENSE.map(c=>`<option value="${esc(c)}"${c==='Shopping'?' selected':''}>${esc(c)}</option>`).join('');
  document.getElementById('pjrCreerDepense').checked = true;
  toggleRealiserDepense();
  openModal('modalProjetRealiser');
}
function toggleRealiserDepense() {
  document.getElementById('pjrDepenseWrap').style.display = document.getElementById('pjrCreerDepense').checked ? '' : 'none';
}
function saveRealiserProjet() {
  const p = projetsListe().find(x=>x.id===document.getElementById('pjrProjetId').value);
  if (!p) return;
  const creer = document.getElementById('pjrCreerDepense').checked;
  const date = document.getElementById('pjrDate').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { notify('Date invalide', true); return; }
  if (creer) {
    const montant = centimes(parseFloat(String(document.getElementById('pjrMontant').value).replace(',','.')));
    if (!(montant>0)) { notify('Montant invalide', true); return; }
    if (!state.comptes.some(c=>c.id===p.compteId)) { notify('Le compte du projet n\'existe plus : choisissez-en un autre (Modifier)', true); return; }
    const op = {id:uid(), label:p.label, categ:document.getElementById('pjrCateg').value||'Autre', montant, type:'depense', date, compteId:p.compteId, _projetId:p.id};
    state.budget.push(op);
    p.depenseId = op.id;
  }
  p.statut = 'realise';
  p.realiseLe = date;
  p.reserveFinale = getProjetReserve(p).total; // mémorisé pour l'historique
  closeModal('modalProjetRealiser');
  notify(creer ? 'Projet réalisé, dépense ajoutée aux opérations' : 'Projet réalisé');
  renderAll();
}
function reouvrirProjet(id) {
  const p = projetsListe().find(x=>x.id===id);
  if (!p) return;
  const dep = p.depenseId && state.budget.find(b=>b.id===p.depenseId);
  if (dep && confirm(`Supprimer aussi la dépense « ${dep.label} » (${fmt(dep.montant)}) créée à la réalisation ?`)) {
    state.budget = state.budget.filter(b=>b.id!==dep.id);
  }
  p.statut = 'en_cours';
  delete p.realiseLe; delete p.depenseId; delete p.reserveFinale;
  renderAll();
}

// ── Rendu ──
function projetCarteHtml(p) {
  const r = getProjetReserve(p);
  const cible = +p.cible||0;
  const pct = cible>0 ? r.total/cible*100 : 0;
  const atteint = r.total >= cible - 0.004;
  const compte = state.comptes.find(c=>c.id===p.compteId);
  const reste = Math.max(0, cible - r.total);

  // Rythme : mensualité nécessaire jusqu'à l'échéance, et mois d'atteinte au rythme actuel.
  let rythme = '';
  if (atteint) {
    rythme = `<span style="color:var(--green);font-weight:600">${ic('check')} Cible atteinte</span>`;
  } else {
    const moisRestants = ymValide(p.echeance) ? nbMoisInclus(nextYm(ymCourant()), p.echeance) : null;
    const atteinte = projetMoisAtteinte(p, r.total);
    const parts = [];
    if (moisRestants===null) parts.push('<span style="color:var(--text3)">Sans échéance</span>');
    else if (moisRestants<=0) parts.push(`<span style="color:var(--red);font-weight:600">Échéance ${p.echeance<ymCourant()?'dépassée':'ce mois-ci'} · il manque ${fmt(reste)}</span>`);
    else {
      const besoin = reste/moisRestants;
      const ok = (+p.mensuel||0) >= besoin - 0.005;
      parts.push(`<span style="color:var(--text2)">Nécessaire : </span><span style="font-family:var(--font-mono);color:${ok?'var(--text)':'var(--gold)'}">${fmt(besoin)}/mois</span>`);
    }
    if (atteinte) {
      const enRetard = ymValide(p.echeance) && atteinte > p.echeance;
      parts.push(`<span style="color:${enRetard?'var(--red)':'var(--text3)'}">au rythme actuel : ${fmtMoisAn(atteinte)}</span>`);
    } else parts.push('<span style="color:var(--text3)">aucune mise de côté mensuelle</span>');
    rythme = parts.join(' · ');
  }

  const mvts = (p.mouvements||[]).slice().sort((a,b)=>b.date.localeCompare(a.date));
  const mvtsHtml = mvts.length ? `<details class="projet-mvts"><summary>${mvts.length} mouvement${mvts.length>1?'s':''} ponctuel${mvts.length>1?'s':''}</summary>
      <table><tbody>${mvts.map(m=>`<tr>
        <td style="white-space:nowrap">${fmtDateFr(m.date)}</td>
        <td>${esc(m.note||'')}${m.date>today()?' <span class="badge">à venir</span>':''}</td>
        <td class="${m.montant<0?'red':'green'}" style="text-align:right;white-space:nowrap">${m.montant<0?'−':'+'}${fmt(Math.abs(m.montant))}</td>
        <td style="width:1%"><button class="icon-btn del" data-action="projetSupprimerMvt" data-id="${esc(p.id)}" data-mvt="${esc(m.id)}" title="Supprimer">${ic('x')}</button></td>
      </tr>`).join('')}</tbody></table></details>` : '';

  return `<div class="card projet-card">
    <div class="card-header">
      <span class="card-title">${esc(p.label)}</span>
      <div class="row-actions">
        <button class="icon-btn" data-action="projetModifier" data-id="${esc(p.id)}" title="Modifier">${ic('pencil')}</button>
      </div>
    </div>
    <div class="card-sub" style="margin-top:-4px">${ic('bank')} ${compte?esc(compte.label):'<span style="color:var(--red)">Compte supprimé</span>'}${p.echeance?` · pour ${fmtMoisAn(p.echeance)}`:''}</div>
    <div style="display:flex;justify-content:space-between;align-items:baseline;margin:12px 0 6px">
      <span style="font-family:var(--font-mono);font-size:18px;color:${atteint?'var(--green)':'var(--text)'}">${fmt(r.total)}</span>
      <span style="font-family:var(--font-mono);font-size:13px;color:var(--text3)">/ ${fmt(cible)}</span>
    </div>
    <div class="progress-track"><div class="progress-fill${atteint?' over':''}" style="width:${Math.min(100,Math.max(0,pct))}%"></div></div>
    <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px 12px;margin-top:10px;font-size:12px">
      <span style="color:var(--text3)">${fmtPct(pct,0)}${(+p.mensuel||0)>0?` · ${fmt(p.mensuel)}/mois depuis ${fmtMoisAn(projetMensuelDepuis(p))}`:''}</span>
      <span>${rythme}</span>
    </div>
    ${mvtsHtml}
    <div class="projet-actions">
      <button class="btn btn-sm" data-action="projetMouvement" data-id="${esc(p.id)}">${ic('arrow-up-down')} Ajouter / retirer</button>
      <button class="btn btn-sm btn-gold" data-action="projetRealiser" data-id="${esc(p.id)}">${ic('check')} Réaliser</button>
    </div>
  </div>`;
}

function renderProjets() {
  const liste = document.getElementById('projetsList');
  if (!liste) return;
  const enCours = projetsEnCours();
  const realises = projetsListe().filter(p=>p.statut==='realise').sort((a,b)=>(b.realiseLe||'').localeCompare(a.realiseLe||''));
  const totalReserve = centimes(enCours.reduce((s,p)=>s+getProjetReserve(p).total, 0));
  const mensuelTotal = centimes(enCours.filter(p=>getProjetReserve(p).total < (+p.cible||0)-0.004).reduce((s,p)=>s+(+p.mensuel||0), 0));
  const totalCible = centimes(enCours.reduce((s,p)=>s+(+p.cible||0), 0));

  // Indicateurs
  const comptesConcernes = [...new Set(enCours.map(p=>p.compteId))].filter(id=>state.comptes.some(c=>c.id===id));
  const soldeConcerne = comptesConcernes.reduce((s,id)=>s+getSoldeCompte(id), 0);
  // Libre = solde − réservé, sur les MÊMES comptes : un projet dont le compte a été supprimé n'y entre pas.
  const reserveConcerne = centimes(comptesConcernes.reduce((s,id)=>s+getReserveProjetsCompte(id), 0));
  const orphelins = enCours.filter(p=>!state.comptes.some(c=>c.id===p.compteId)).length;
  const setTxt = (id, v, cls) => { const el = document.getElementById(id); if (el) { el.textContent = v; if (cls!==undefined) el.className = 'card-value '+cls; } };
  setTxt('pj-reserve', fmt(totalReserve));
  setTxt('pj-reserve-sub', enCours.length ? `sur ${fmt(totalCible,0)} visés · ${enCours.length} projet${enCours.length>1?'s':''}` : 'Aucun projet en cours');
  setTxt('pj-mensuel', fmt(mensuelTotal));
  setTxt('pj-libre', comptesConcernes.length ? fmt(centimes(soldeConcerne-reserveConcerne)) : '—', comptesConcernes.length && soldeConcerne-reserveConcerne<0 ? 'red' : 'green');
  setTxt('pj-libre-sub', (comptesConcernes.length ? `solde ${fmt(soldeConcerne)} − réservé ${fmt(reserveConcerne)}` : 'Comptes avec un projet')
    + (orphelins ? ` · ${orphelins} projet${orphelins>1?'s':''} sans compte` : ''));

  // Répartition par compte : solde, réservé, libre
  const parCompte = document.getElementById('projetsComptes');
  if (parCompte) {
    const lignes = state.comptes.map(c=>({c, solde:getSoldeCompte(c.id), res:getReserveProjetsCompte(c.id)})).filter(x=>x.res>0);
    parCompte.innerHTML = lignes.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Compte</th><th style="text-align:right">Solde</th><th style="text-align:right">Réservé projets</th><th style="text-align:right">Libre</th></tr></thead>
      <tbody>${lignes.map(({c,solde,res})=>{ const libre = centimes(solde-res); return `<tr>
        <td class="highlight">${esc(c.label)}</td>
        <td style="text-align:right;font-family:var(--font-mono)">${fmt(solde)}</td>
        <td class="gold" style="text-align:right">${fmt(res)}</td>
        <td class="${libre<0?'red':'green'}" style="text-align:right">${fmt(libre)}</td>
      </tr>`; }).join('')}</tbody></table></div>
      ${lignes.some(x=>x.solde-x.res<0)?`<div class="form-hint" style="color:var(--red);margin-top:8px">${ic('alert','ic-warn')} Sur au moins un compte, les projets réservent plus que le solde : une partie de l'argent mis de côté a été dépensée. Retirez-la des projets concernés ou renflouez le compte.</div>`:''}`
      : '<div class="form-hint">Aucun montant réservé pour l\'instant.</div>';
  }

  if (!enCours.length) {
    liste.innerHTML = `<div class="card"><div class="empty-state">
      <div class="empty-state-icon">${ic('gift')}</div>
      <div class="empty-state-title">Aucun projet en cours</div>
      <div class="empty-state-text">Un projet réserve une partie du solde d'un compte courant pour un achat à venir (cadeau, voyage, apport…). L'argent reste sur le compte ; l'application montre ce qui reste vraiment libre.</div>
    </div></div>`;
  } else {
    const tri = enCours.slice().sort((a,b)=>(a.echeance||'9999').localeCompare(b.echeance||'9999'));
    liste.innerHTML = `<div class="grid-2">${tri.map(projetCarteHtml).join('')}</div>`;
  }

  const blocRealises = document.getElementById('projetsRealises');
  if (blocRealises) {
    blocRealises.innerHTML = realises.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Projet</th><th>Réalisé le</th><th style="text-align:right">Mis de côté</th><th style="text-align:right">Dépense</th><th></th></tr></thead>
      <tbody>${realises.map(p=>{ const dep = p.depenseId && state.budget.find(b=>b.id===p.depenseId); return `<tr>
        <td class="highlight">${esc(p.label)}</td>
        <td>${p.realiseLe?fmtDateFr(p.realiseLe):'—'}</td>
        <td style="text-align:right;font-family:var(--font-mono)">${fmt(p.reserveFinale)}</td>
        <td style="text-align:right;font-family:var(--font-mono)">${dep?fmt(dep.montant):'—'}</td>
        <td style="width:1%;white-space:nowrap"><button class="btn btn-sm" data-action="projetReouvrir" data-id="${esc(p.id)}" title="Remettre en cours">${ic('rotate-ccw')}</button>
          <button class="icon-btn del" data-action="projetSupprimer" data-id="${esc(p.id)}" title="Supprimer de l'historique">${ic('x')}</button></td>
      </tr>`; }).join('')}</tbody></table></div>`
      : '<div class="form-hint">Les projets réalisés apparaîtront ici.</div>';
  }
}

// Actions des éléments générés (délégation, js/utils.js)
enregistrerActions({
  projetModifier:     el => openEditProjet(el.dataset.id),
  projetMouvement:    el => openMouvementProjet(el.dataset.id),
  projetRealiser:     el => openRealiserProjet(el.dataset.id),
  projetReouvrir:     el => reouvrirProjet(el.dataset.id),
  projetSupprimer:    el => deleteProjet(el.dataset.id),
  projetSupprimerMvt: el => deleteMouvementProjet(el.dataset.id, el.dataset.mvt),
  projetAppliquerSuggestion: el => { document.getElementById('pjMensuel').value = el.dataset.montant; },
});
