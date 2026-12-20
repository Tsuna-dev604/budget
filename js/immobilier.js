// ═══════════════════════════════════════
//  Immobilier : biens, locataires, charges, rendu
// ═══════════════════════════════════════
function openLocataireModal(id) {
  populateBienSelects();
  const l = id ? state.locataires.find(x=>x.id===id) : null;
  document.getElementById('locModalTitle').textContent = l ? 'Modifier le locataire' : 'Entrée / sortie de locataire';
  document.getElementById('locEditId').value = l ? l.id : '';
  if (l) document.getElementById('locBienId').value = l.bienId;
  document.getElementById('locNom').value = l ? l.nom : '';
  document.getElementById('locEntree').value = l ? (l.entree||'') : today();
  document.getElementById('locSortie').value = l ? (l.sortie||'') : '';
  document.getElementById('locLoyer').value = l ? (l.loyer||'') : '';
  document.getElementById('locCaution').value = l ? (l.caution||'') : '';
  document.getElementById('locNotes').value = l ? (l.notes||'') : '';
  document.getElementById('locDeleteBtn').style.display = l ? 'inline-block' : 'none';
  openModal('modalLocataire');
}
function openChargeModal(id) {
  populateBienSelects();
  const c = id ? state.charges.find(x=>x.id===id) : null;
  document.getElementById('chargeModalTitle').textContent = c ? 'Modifier la charge' : 'Ajouter une charge';
  document.getElementById('chargeEditId').value = c ? c.id : '';
  if (c) {
    document.getElementById('chargeBienId').value = c.bienId;
    document.getElementById('chargeType').value = c.type;
    document.getElementById('chargeLabel').value = c.label||'';
    document.getElementById('chargeMontant').value = c.montant;
    document.getElementById('chargeFreq').value = c.freq;
    document.getElementById('chargeDate').value = c.date||'';
  } else {
    document.getElementById('chargeMontant').value = '';
    document.getElementById('chargeDate').value = today();
    updateChargeLabel();
  }
  document.getElementById('chargeDeleteBtn').style.display = c ? 'inline-block' : 'none';
  openModal('modalCharge');
}
function openImmoActifModal() { document.getElementById('immoActifTitle').textContent='Nouveau Bien Immobilier'; document.getElementById('immoEditActifId').value=''; ['immoLabel','immoAdresse'].forEach(id=>document.getElementById(id).value=''); ['immoValeur','immoAcquisition','immoLoyer','immoCreditCRD','immoCreditMens','immoTauxCredit'].forEach(id=>document.getElementById(id).value=''); document.getElementById('immoApprec').value='2'; document.getElementById('immoFiscal').value='nu'; foyerChamp('immoTitulaire'); openModal('modalImmoActif'); }

function saveImmoBien() {
  const editId = document.getElementById('immoEditActifId').value;
  const label = document.getElementById('immoLabel').value.trim();
  const valeur = parseFloat(document.getElementById('immoValeur').value)||0;
  const acquisition = parseFloat(document.getElementById('immoAcquisition').value)||valeur;
  const loyer = parseFloat(document.getElementById('immoLoyer').value)||0;
  const creditCRD = parseFloat(document.getElementById('immoCreditCRD').value)||0;
  const creditMens = parseFloat(document.getElementById('immoCreditMens').value)||0;
  const tauxCredit = parseFloat(document.getElementById('immoTauxCredit').value)||0;
  const apprec = parseFloat(document.getElementById('immoApprec').value)||2;
  const fiscal = document.getElementById('immoFiscal').value;
  const adresse = document.getElementById('immoAdresse').value.trim();
  if (!label||valeur<=0){notify('Libellé et valeur requis',true);return;}
  const bien = foyerAppliquer({id:editId||uid(), label, valeur, acquisition, loyer, creditCRD, creditMens, tauxCredit, apprec, fiscal, adresse}, 'immoTitulaire');
  if (editId) {
    const idx = state.immoBiens.findIndex(b=>b.id===editId);
    if (idx>=0) {
      // Montant emprunté à l'origine : fixé une fois (sert au calcul de l'apport), conservé aux modifications.
      const prev = state.immoBiens[idx];
      bien.creditInitial = prev.creditInitial!==undefined ? prev.creditInitial : creditCRD;
      state.immoBiens[idx] = bien;
    }
    // Le crédit du bien vit dans state.passifs (source de vérité unique de la dette) :
    // les champs du formulaire sont répercutés sur le passif lié.
    const pl = state.passifs.find(x=>x._immoRef===editId);
    if (pl) {
      if (creditCRD > 0) {
        if (pl.crd !== creditCRD) delete pl.lastAmortYm; // CRD corrigé à la main : on repart de ce capital
        Object.assign(pl, {crd:creditCRD, mensualite:creditMens, taux:tauxCredit});
      } else {
        state.passifs = state.passifs.filter(x=>x!==pl); // crédit soldé
      }
    }
    // Le bien a un miroir dans state.actifs (catégorie 'immobilier') pour être compté
    // dans le patrimoine net : il doit être resynchronisé à chaque modification, sinon
    // le patrimoine net reste figé sur l'ancienne valeur (incohérence corrigée).
  } else {
    bien.creditInitial = creditCRD;
    state.immoBiens.push(bien);
  }
  syncActifsFromBiens();  // crée / met à jour la ligne miroir dans state.actifs (patrimoine net)
  syncBiensFromPassifs(); // crée le passif d'un nouveau bien avec crédit (ou en adopte un déjà saisi)
  closeModal('modalImmoActif');
  document.getElementById('immoEditActifId').value='';
  notify(editId?'Bien modifié':'Bien enregistré');
  renderAll();
}
// Chaque bien (state.immoBiens, source de vérité) a une ligne miroir dans state.actifs (catégorie
// 'immobilier', _immoRef = bien.id) pour être compté dans le patrimoine net, l'allocation et la Synthèse.
// Ce miroir n'est jamais édité ailleurs : il est recréé s'il manque, réaligné sur le bien s'il diverge,
// et retiré si son bien n'existe plus. Idempotent ; retourne true si l'état a changé.
function syncActifsFromBiens() {
  let changed = false;
  state.immoBiens.forEach(b=>{
    // Biens créés avant l'ajout de creditInitial : le capital restant dû actuel est la meilleure valeur connue.
    if (b.creditInitial===undefined) { b.creditInitial = b.creditCRD||0; changed = true; }
    let a = state.actifs.find(x=>x._immoRef===b.id);
    if (!a) {
      const idBase = b.id+'_a';
      const id = state.actifs.some(x=>x.id===idBase) ? uid() : idBase;
      a = {id, category:'immobilier', mensuel:0, fiscal:'ps', _immoRef:b.id};
      state.actifs.push(a);
      changed = true;
    }
    const miroir = {label:b.label, category:'immobilier', valeur:b.valeur||0, loyer:b.loyer||0, taux:b.apprec||0};
    Object.entries(miroir).forEach(([k,v])=>{ if (a[k]!==v) { a[k] = v; changed = true; } });
  });
  const avant = state.actifs.length;
  state.actifs = state.actifs.filter(a=>!a._immoRef || state.immoBiens.some(b=>b.id===a._immoRef));
  return changed || state.actifs.length!==avant;
}
function openEditImmoBien(id) {
  const b = state.immoBiens.find(x=>x.id===id);
  if (!b) return;
  document.getElementById('immoActifTitle').textContent = 'Modifier le bien';
  document.getElementById('immoEditActifId').value = id;
  document.getElementById('immoLabel').value = b.label;
  document.getElementById('immoValeur').value = b.valeur;
  document.getElementById('immoAcquisition').value = b.acquisition||b.valeur;
  document.getElementById('immoLoyer').value = b.loyer||0;
  document.getElementById('immoCreditCRD').value = b.creditCRD||0;
  document.getElementById('immoCreditMens').value = b.creditMens||0;
  document.getElementById('immoTauxCredit').value = b.tauxCredit||'';
  document.getElementById('immoApprec').value = b.apprec||2;
  document.getElementById('immoFiscal').value = b.fiscal||'nu';
  foyerChamp('immoTitulaire', b.titulaire);
  document.getElementById('immoAdresse').value = b.adresse||'';
  openModal('modalImmoActif');
}
function deleteImmoBien(id) {
  if (!confirm('Supprimer ce bien et ses données associées (locataires, charges, crédit lié) ?')) return;
  state.immoBiens = state.immoBiens.filter(b=>b.id!==id);
  state.locataires = state.locataires.filter(l=>l.bienId!==id);
  state.charges = state.charges.filter(c=>c.bienId!==id);
  state.actifs = state.actifs.filter(a=>a._immoRef!==id);
  state.passifs = state.passifs.filter(p=>p._immoRef!==id); // le crédit disparaît avec le bien
  renderAll();
}

// ═══════════════════════════════════════
//  IMMOBILIER — LOCATAIRES
// ═══════════════════════════════════════
function populateBienSelects() {
  const options = state.immoBiens.map(b=>`<option value="${b.id}">${esc(b.label)}</option>`).join('')
    || '<option value="">— Aucun bien —</option>';
  ['locBienId','chargeBienId'].forEach(id=>{
    const el = document.getElementById(id);
    if (el) el.innerHTML = options;
  });
}
function saveLocataire() {
  const bienId = document.getElementById('locBienId').value;
  const nom = document.getElementById('locNom').value.trim();
  const entree = document.getElementById('locEntree').value;
  const sortie = document.getElementById('locSortie').value;
  const loyer = parseFloat(document.getElementById('locLoyer').value)||0;
  const caution = parseFloat(document.getElementById('locCaution').value)||0;
  const notes = document.getElementById('locNotes').value.trim();
  if (!nom||!entree||!bienId){notify('Bien, nom et date d\'entrée requis',true);return;}
  if (sortie && sortie < entree){notify('La date de sortie précède la date d\'entrée',true);return;}
  const editId = document.getElementById('locEditId').value;
  const loc = {id:editId||uid(),bienId,nom,entree,sortie,loyer,caution,notes};
  const ancien = editId ? state.locataires.find(l=>l.id===editId) : null;
  if (ancien) Object.assign(ancien, loc); else state.locataires.push(loc);
  majLoyerDepuisLocataires(bienId);
  if (ancien && ancien.bienId!==bienId) majLoyerDepuisLocataires(ancien.bienId);
  closeModal('modalLocataire');
  notify(editId?'Locataire modifié':'Locataire enregistré');
  renderAll();
}
function deleteLocataire(id) {
  const l = state.locataires.find(x=>x.id===id);
  if (!l || !confirm('Supprimer ce locataire ?')) return;
  state.locataires = state.locataires.filter(x=>x.id!==id);
  majLoyerDepuisLocataires(l.bienId);
  closeModal('modalLocataire');
  renderAll();
}
// Loyer du bien = somme des loyers des locataires en place (sortie vide ou future). Un bien dont tous
// les locataires sont partis est vacant : loyer 0, sinon loyers, cash-flow et rendements restaient
// calculés sur un loyer qui n'est plus perçu. Appelé seulement quand on touche aux locataires du bien :
// un loyer saisi à la main sur un bien sans suivi des locataires n'est jamais écrasé.
const locataireEnPlace = (l, t=today()) => !l.sortie || l.sortie > t;
function majLoyerDepuisLocataires(bienId) {
  const b = state.immoBiens.find(x=>x.id===bienId);
  if (!b) return;
  const t = today();
  b.loyer = state.locataires.filter(l=>l.bienId===bienId && locataireEnPlace(l, t)).reduce((s,l)=>s+(l.loyer||0),0);
  syncActifsFromBiens();
}

// ═══════════════════════════════════════
//  IMMOBILIER — CHARGES
// ═══════════════════════════════════════
const CHARGE_ICONS = {taxe_fonciere:'landmark',assurance_pno:'shield',assurance_loyers:'file-text',eau:'droplet',electricite:'zap',gaz:'flame',internet:'wifi',copropriete:'building',gestion:'key',entretien:'wrench',travaux:'hammer',comptable:'bar-chart',autre:'package'}; // icônes du sprite (index.html)
function updateChargeLabel() {
  const t = document.getElementById('chargeType').value;
  const labels = {taxe_fonciere:'Taxe foncière '+currentYear(),assurance_pno:'Assurance PNO',assurance_loyers:'GLI / Assurance loyers impayés',eau:'Eau & assainissement',electricite:'Electricité parties communes',gaz:'Gaz',internet:'Box Internet',copropriete:'Charges copropriété',gestion:'Commission agence',entretien:'Entretien chaudière',travaux:'Travaux rénovation',comptable:'Frais expert-comptable',autre:'Autre charge'};
  document.getElementById('chargeLabel').value = labels[t]||'';
}
function saveCharge() {
  const bienId = document.getElementById('chargeBienId').value;
  const type = document.getElementById('chargeType').value;
  const label = document.getElementById('chargeLabel').value.trim()||type;
  const montant = parseFloat(document.getElementById('chargeMontant').value)||0;
  const freq = document.getElementById('chargeFreq').value;
  const date = document.getElementById('chargeDate').value;
  if (!bienId||montant<=0){notify('Bien et montant requis',true);return;}
  const editId = document.getElementById('chargeEditId').value;
  const charge = {id:editId||uid(),bienId,type,label,montant,freq,date};
  const ancienne = editId ? state.charges.find(c=>c.id===editId) : null;
  if (ancienne) Object.assign(ancienne, charge); else state.charges.push(charge);
  closeModal('modalCharge');
  notify(editId?'Charge modifiée':'Charge enregistrée');
  renderAll();
}
function deleteCharge(id) {
  if (!id || !confirm('Supprimer cette charge ?')) return;
  state.charges = state.charges.filter(c=>c.id!==id);
  closeModal('modalCharge');
  renderAll();
}
function chargesMensuelles(bienId) {
  return state.charges.filter(c=>c.bienId===bienId).reduce((s,c)=>{
    const m = {mensuel:1,trimestriel:1/3,annuel:1/12,ponctuel:0};
    return s + c.montant*(m[c.freq]||0);
  },0);
}
function chargesAnnuelles(bienId) { return chargesMensuelles(bienId)*12; }

// ═══════════════════════════════════════
//  IMMOBILIER — RENDER
// ═══════════════════════════════════════
function showImmoTab(id, el) {
  showSubTab('immobilier', id, el);
}

function getFiscalLabel(f) {
  const m={nu:'Nu (IR)',lmnp:'LMNP Micro-BIC',lmnp_reel:'LMNP Réel',sci:'SCI IS 15%'};
  return m[f]||esc(f);
}
function getTaxRate(f) {
  // Estimation grossière de l'impôt, en part du loyer brut (règles vérifiées le 9 décembre 2026) :
  //   nu   : micro-foncier, 70 % imposable × (TMI + PS 17,2 %) → 0,30 ≈ TMI de 26 %
  //   lmnp : micro-BIC longue durée, 50 % imposable × (TMI + PS 18,6 %) → 0,15 ≈ TMI de 11 %
  //   lmnp_reel : amortissements qui effacent l'essentiel du résultat ; sci : IS 15 % jusqu'à 42 500 € de bénéfice.
  const m={nu:0.30,lmnp:0.15,lmnp_reel:0.05,sci:0.15};
  return m[f]||0.30;
}

function renderImmobilier() {
  populateBienSelects();
  renderImmoKPIs();
  renderImmoBiensList();
  renderLocatairesTable();
  renderChargesTable();
  renderRendement();
}

function renderImmoKPIs() {
  const totalLoyers = state.immoBiens.reduce((s,b)=>s+(b.loyer||0),0);
  const totalChargesMens = state.immoBiens.reduce((s,b)=>s+chargesMensuelles(b.id),0);
  const netAvantImpots = totalLoyers - totalChargesMens;
  const totalValeur = state.immoBiens.reduce((s,b)=>s+(b.valeur||0),0);
  // Net after taxes: apply tax rate per bien
  const netApresImpots = state.immoBiens.reduce((s,b)=>{
    const taxRate = getTaxRate(b.fiscal||'nu');
    const loyer = b.loyer||0;
    const charges = chargesMensuelles(b.id);
    return s + loyer*(1-taxRate) - charges - (b.creditMens||0);
  }, 0);
  document.getElementById('ikpi-loyers').textContent = fmt(totalLoyers)+'/mois';
  document.getElementById('ikpi-charges').textContent = fmt(totalChargesMens)+'/mois';
  const netEl = document.getElementById('ikpi-net');
  netEl.textContent = fmt(netAvantImpots)+'/mois';
  netEl.className = 'card-value '+(netAvantImpots>=0?'green':'red');
  const netApresEl = document.getElementById('ikpi-net-apres');
  if (netApresEl) {
    netApresEl.textContent = fmt(netApresImpots)+'/mois';
    netApresEl.className = 'card-value '+(netApresImpots>=0?'gold':'red');
  }
  document.getElementById('ikpi-valeur').textContent = fmt(totalValeur);
}

function renderImmoBiensList() {
  const container = document.getElementById('immoBiensList');
  if (!state.immoBiens.length) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3);font-family:var(--font-mono)">Aucun bien immobilier. Cliquez sur "+ Bien immobilier" pour commencer.</div>';
    return;
  }
  container.innerHTML = state.immoBiens.map(b=>{
    const locActifs = state.locataires.filter(l=>l.bienId===b.id&&locataireEnPlace(l));
    const locHisto = state.locataires.filter(l=>l.bienId===b.id&&!locataireEnPlace(l));
    const chargesM = chargesMensuelles(b.id);
    const netMens = (b.loyer||0) - chargesM - (b.creditMens||0);
    const taxRateBien = getTaxRate(b.fiscal||'nu');
    const rdmtBrut = b.valeur>0?((b.loyer||0)*12/b.valeur*100):0;
    const rdmtNet = b.valeur>0?(netMens*12/b.valeur*100):0;
    const cashflow = netMens;
    const equity = (b.valeur||0)-(b.creditCRD||0);
    const netApresImpotsBien = (b.loyer||0)*(1-taxRateBien) - chargesM - (b.creditMens||0);
    return `<div class="immo-card" data-acc="bien:${b.id}">
      <div class="immo-card-header">
        <div>
          <div class="immo-prop-title">${ic('home')} ${esc(b.label)}</div>
          ${b.adresse?`<div style="font-family:var(--font-mono);font-size:11px;color:var(--text3);margin-top:4px">${ic('map-pin')} ${esc(b.adresse)}</div>`:''}
        </div>
        <div style="display:flex;gap:6px">
          <span class="badge badge-gray">${getFiscalLabel(b.fiscal)}</span>
          <span class="badge ${locActifs.length?'badge-green':'badge-red'}">${locActifs.length?'Loué':'Vacant'}</span>
          <button class="icon-btn" data-onclick="openEditImmoBien('${b.id}')" title="Modifier">${ic('pencil')}</button>
          <button class="icon-btn del" data-onclick="deleteImmoBien('${b.id}')" title="Supprimer">${ic('x')}</button>
        </div>
      </div>
      <div class="immo-metrics">
        <div class="immo-metric"><div class="immo-metric-label">Loyer/mois</div><div class="immo-metric-val" style="color:var(--gold)">${fmt(b.loyer)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Charges/mois</div><div class="immo-metric-val" style="color:var(--red)">−${fmt(chargesM)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Crédit/mois</div><div class="immo-metric-val" style="color:var(--red)">−${fmt(b.creditMens||0)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Net avant impôts</div><div class="immo-metric-val" style="color:${cashflow>=0?'var(--green)':'var(--red)'}">${cashflow>=0?'+':''}${fmt(cashflow)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Net après impôts</div><div class="immo-metric-val" style="color:${netApresImpotsBien>=0?'var(--gold)':'var(--red)'}">${netApresImpotsBien>=0?'+':''}${fmt(netApresImpotsBien)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Équité</div><div class="immo-metric-val" style="color:var(--blue)">${fmt(equity)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Valeur</div><div class="immo-metric-val">${fmt(b.valeur)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Rdt Brut</div><div class="immo-metric-val ${rdmtBrut>5?'roi-positive':'roi-negative'}">${fmtPct(rdmtBrut)}</div></div>
        <div class="immo-metric"><div class="immo-metric-label">Rdt Net</div><div class="immo-metric-val ${rdmtNet>3?'roi-positive':'roi-negative'}">${fmtPct(rdmtNet)}</div></div>
        ${(()=>{ const pl = state.passifs.find(x=>x._immoRef===b.id); // crédit du bien : avancement du remboursement
          return pl ? `<button type="button" class="immo-metric immo-metric-lien" data-action="creditVoir" data-id="${esc(pl.id)}" title="Voir l'avancement du remboursement"><div class="immo-metric-label">CRD Crédit ${ic('bar-chart')}</div><div class="immo-metric-val" style="color:var(--red)">${fmt(b.creditCRD||0)}</div></button>`
            : `<div class="immo-metric"><div class="immo-metric-label">CRD Crédit</div><div class="immo-metric-val" style="color:var(--red)">${fmt(b.creditCRD||0)}</div></div>`; })()}
        <div class="immo-metric"><div class="immo-metric-label">Prix d'achat</div><div class="immo-metric-val">${fmt(b.acquisition||b.valeur)}</div></div>
      </div>
      ${locActifs.length?`<div style="margin-bottom:8px"><div class="micro-label" style="color:var(--text3);margin-bottom:6px">Locataire actuel</div>${locActifs.map(l=>`<div class="tenant-row"><div class="tenant-status actif"></div><span style="font-weight:500;color:var(--text)">${esc(l.nom)}</span><span style="color:var(--text3);font-size:11px">Depuis ${esc(l.entree)}</span><span class="badge badge-green" style="margin-left:auto">${fmt(l.loyer)}/m</span><span style="color:var(--text3);font-size:11px;margin-left:8px">Caution: ${fmt(l.caution)}</span></div>`).join('')}</div>`:''}
      ${locHisto.length?`<div><div class="micro-label" style="color:var(--text3);margin-bottom:6px">Anciens locataires (${locHisto.length})</div>${locHisto.slice(-2).map(l=>`<div class="tenant-row" style="opacity:.6"><div class="tenant-status parti"></div><span style="color:var(--text2)">${esc(l.nom)}</span><span style="color:var(--text3);font-size:11px">${esc(l.entree)} → ${esc(l.sortie)}</span></div>`).join('')}</div>`:''}
    </div>`;
  }).join('');
}

function renderLocatairesTable() {
  const tbody = document.getElementById('locatairesTbody');
  const bienMap = {};
  state.immoBiens.forEach(b=>bienMap[b.id]=b.label);
  tbody.innerHTML = state.locataires.length
    ? [...state.locataires].sort((a,b)=>b.entree.localeCompare(a.entree)).map(l=>`<tr>
        <td class="highlight">${esc(bienMap[l.bienId]||'—')}</td>
        <td class="highlight">${esc(l.nom)}</td>
        <td>${esc(l.entree||'—')}</td>
        <td ${!l.sortie?'class="green"':''}>${esc(l.sortie||'En cours')}</td>
        <td class="gold">${fmt(l.loyer)}/mois</td>
        <td>${fmt(l.caution)}</td>
        <td><span class="badge ${locataireEnPlace(l)?'badge-green':'badge-gray'}">${locataireEnPlace(l)?'Actif':'Parti'}</span></td>
        <td><div class="row-actions">
          <button class="icon-btn" data-onclick="openLocataireModal('${l.id}')" title="Modifier (date de sortie…)">${ic('pencil')}</button>
          <button class="icon-btn del" data-onclick="deleteLocataire('${l.id}')" title="Supprimer">${ic('x')}</button>
        </div></td>
      </tr>`).join('')
    : '<tr><td colspan="8" style="text-align:center;color:var(--text3);padding:20px">Aucun locataire enregistré</td></tr>';
}

function renderChargesTable() {
  const tbody = document.getElementById('chargesTbody');
  const bienMap = {};
  state.immoBiens.forEach(b=>bienMap[b.id]=b.label);
  const freqLabel = {mensuel:'Mensuelle',trimestriel:'Trimestrielle',annuel:'Annuelle',ponctuel:'Ponctuelle'};
  const freqMens = {mensuel:1,trimestriel:1/3,annuel:1/12,ponctuel:0};
  tbody.innerHTML = state.charges.length
    ? [...state.charges].sort((a,b)=>a.bienId.localeCompare(b.bienId)).map(c=>`<tr>
        <td class="highlight">${esc(bienMap[c.bienId]||'—')}</td>
        <td>${ic(CHARGE_ICONS[c.type]||'package')} ${esc(c.label)}</td>
        <td class="red">${fmt(c.montant)}</td>
        <td><span class="badge badge-gray">${esc(freqLabel[c.freq]||c.freq)}</span></td>
        <td class="gold">${fmt(c.montant*(freqMens[c.freq]||0))}/m</td>
        <td style="color:var(--text3)">${esc(c.date||'—')}</td>
        <td><div class="row-actions">
          <button class="icon-btn" data-onclick="openChargeModal('${c.id}')" title="Modifier">${ic('pencil')}</button>
          <button class="icon-btn del" data-onclick="deleteCharge('${c.id}')" title="Supprimer">${ic('x')}</button>
        </div></td>
      </tr>`).join('')
    : '<tr><td colspan="7" style="text-align:center;color:var(--text3);padding:20px">Aucune charge enregistrée</td></tr>';
}

function renderRendement() {
  const container = document.getElementById('rendementList');
  if (!state.immoBiens.length) {
    container.innerHTML = '<div style="text-align:center;padding:40px;color:var(--text3)">Ajoutez des biens pour voir les calculs de rendement.</div>';
    return;
  }
  container.innerHTML = state.immoBiens.map(b=>{
    const loyer = b.loyer||0;
    const valeur = b.valeur||0;
    const achat = b.acquisition||valeur;
    const chargesM = chargesMensuelles(b.id);
    const creditM = b.creditMens||0;
    const creditCRD = b.creditCRD||0;
    const taxRate = getTaxRate(b.fiscal||'nu');

    // Calculs rendement
    const rdmtBrut = valeur>0?(loyer*12/valeur*100):0;
    const rdmtCharges = valeur>0?((loyer-chargesM)*12/valeur*100):0;
    const loyerNetFisc = loyer*(1-taxRate);
    const rdmtNet = valeur>0?(loyerNetFisc*12/valeur*100):0;

    // Cash-flow
    const cashflowBrut = loyer - chargesM;
    const cashflowNet = loyer*(1-taxRate) - chargesM - creditM;

    // ROI sur apport. L'apport = prix d'achat − montant emprunté À L'ORIGINE (fixe) ; avec le capital
    // restant dû actuel, l'apport augmentait à chaque mensualité et le ROI baissait artificiellement.
    const apport = achat - (b.creditInitial!==undefined ? b.creditInitial : creditCRD);
    const roiAnnuel = apport>0?(cashflowNet*12/apport*100):0;

    // Plus-value potentielle 10 ans
    const valeur10 = compound(valeur, b.apprec||2, 10);
    const pvPotentielle = valeur10 - valeur;

    // Rendement annuel moyen simple sur 10 ans (cash-flow + plus-value) / apport — ce n'est PAS un TRI
    // (pas d'actualisation des flux) : libellé corrigé en conséquence.
    const totalRetour10 = cashflowNet*12*10 + pvPotentielle;
    const tri = apport>0?(totalRetour10/apport/10*100):0;

    // Détail du crédit : part capital / intérêts, durée restante, coût total restant (§17)
    const credit = creditCRD>0 ? getCreditInfo(creditCRD, b.tauxCredit||0, creditM) : null;

    const cfColor = cashflowNet>=0?'var(--green)':'var(--red)';
    const roiColor = roiAnnuel>=0?'var(--green)':'var(--red)';
    return `<div class="card" style="margin-bottom:20px">
      <div class="card-header">
        <span style="font-size:16px;font-weight:600;color:var(--gold)">${ic('bar-chart')} ${esc(b.label)}</span>
        <span class="badge badge-gray">${getFiscalLabel(b.fiscal)}</span>
      </div>

      <div class="grid-3" style="margin-bottom:16px">
        <div style="background:var(--bg4);border-radius:6px;padding:14px">
          <div class="card-title" style="margin-bottom:8px">Rendements</div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Brut</span><span class="immo-metric-val" style="color:var(--gold)">${fmtPct(rdmtBrut)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Net charges</span><span class="immo-metric-val" style="color:var(--text)">${fmtPct(rdmtCharges)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Net fiscal</span><span class="immo-metric-val ${rdmtNet>3?'roi-positive':'roi-negative'}">${fmtPct(rdmtNet)}</span></div>
        </div>
        <div style="background:var(--bg4);border-radius:6px;padding:14px">
          <div class="card-title" style="margin-bottom:8px">Cash-flow mensuel</div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Brut (loyer−charges)</span><span style="font-family:var(--font-mono)">${fmt(cashflowBrut)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Net (−crédit −fisc.)</span><span style="font-family:var(--font-mono);color:${cfColor};">${cashflowNet>=0?'+':''}${fmt(cashflowNet)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Sur l'année</span><span style="font-family:var(--font-mono);color:${cfColor}">${cashflowNet>=0?'+':''}${fmt(cashflowNet*12)}</span></div>
        </div>
        <div style="background:var(--bg4);border-radius:6px;padding:14px">
          <div class="card-title" style="margin-bottom:8px">ROI &amp; rendement</div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Apport initial</span><span style="font-family:var(--font-mono)">${fmt(apport)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">ROI annuel</span><span style="font-family:var(--font-mono);color:${roiColor};">${fmtPct(roiAnnuel)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px" title="(cash-flow net sur 10 ans + plus-value potentielle) ÷ apport ÷ 10 — rendement simple, non actualisé">Rendement moyen 10 ans</span><span style="font-family:var(--font-mono);color:${tri>5?'var(--green)':'var(--text)'}">${fmtPct(tri)}</span></div>
        </div>
      </div>

      <div class="${credit?'grid-3':'grid-2'}">
        <div>
          <div class="card-title" style="margin-bottom:8px">Projection valeur bien</div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Valeur actuelle</span><span style="font-family:var(--font-mono)">${fmt(valeur)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">+5 ans (${fmtPct(b.apprec||2)}/an)</span><span style="font-family:var(--font-mono);color:var(--gold)">${fmt(compound(valeur,b.apprec||2,5))}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">+10 ans</span><span style="font-family:var(--font-mono);color:var(--gold)">${fmt(valeur10)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Plus-value potentielle 10a</span><span style="font-family:var(--font-mono);color:var(--green)">+${fmt(pvPotentielle)}</span></div>
        </div>
        ${credit?`<div>
          <div class="card-title" style="margin-bottom:8px">Détail du crédit</div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Mensualité — part capital</span><span style="font-family:var(--font-mono);color:var(--green)">${fmt(credit.capitalMensuel)}</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Mensualité — part intérêts</span><span style="font-family:var(--font-mono);color:var(--red)">${fmt(credit.interetMensuel)}</span></div>
          ${credit.moisRestants!==null?`
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Durée restante estimée</span><span style="font-family:var(--font-mono)">${Math.floor(credit.moisRestants/12)} ans ${credit.moisRestants%12} mois</span></div>
          <div class="alloc-row"><span style="color:var(--text3);font-size:12px">Coût total restant</span><span style="font-family:var(--font-mono);color:var(--red)">${fmt(credit.coutTotalRestant)}</span></div>
          `:`<div style="margin-top:6px;font-size:11px;color:var(--red)">${ic('alert')} La mensualité ne couvre pas les intérêts au taux renseigné : le capital ne diminue pas.</div>`}
        </div>`:''}
        <div>
          <div class="card-title" style="margin-bottom:8px">Charges annuelles détail</div>
          ${state.charges.filter(c=>c.bienId===b.id).length?
            state.charges.filter(c=>c.bienId===b.id).map(c=>{
              const freqMens={mensuel:1,trimestriel:1/3,annuel:1/12,ponctuel:0};
              const annuel = c.montant*(freqMens[c.freq]||0)*12;
              return `<div class="alloc-row"><span style="color:var(--text3);font-size:12px">${ic(CHARGE_ICONS[c.type]||'package')} ${esc(c.label)}</span><span style="font-family:var(--font-mono);color:var(--red)">−${fmt(annuel)}/an</span></div>`;
            }).join('')+`<div class="alloc-row" style="border-top:1px solid var(--border2);margin-top:4px;padding-top:8px"><span style="font-weight:500">Total charges annuelles</span><span style="font-family:var(--font-mono);color:var(--red)">−${fmt(chargesM*12)}</span></div>`
            :'<div style="color:var(--text3);font-size:12px;padding:8px">Aucune charge enregistrée pour ce bien.</div>'
          }
        </div>
      </div>
    </div>`;
  }).join('');
}

