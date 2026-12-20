// ═══════════════════════════════════════
//  Passifs (crédits, dettes) — ajout, édition, suppression
// ═══════════════════════════════════════
function openAddPassif() {
  document.getElementById('passifModalTitle').textContent = 'Nouveau Passif';
  document.getElementById('pEditId').value = '';
  ['pLabel','pCRD','pMensualite','pTaux','pEcheance'].forEach(id=>document.getElementById(id).value='');
  document.getElementById('pJour').value = '1';
  document.getElementById('pCapitalInitial').value = '';
  document.getElementById('pAssurance').value = '';
  creditChampsPrelevement(null);
  foyerChamp('pTitulaire');
  document.getElementById('pDeleteBtn').style.display = 'none';
  openModal('modalPassif');
}
function openEditPassif(id) {
  const p = state.passifs.find(x=>x.id===id);
  if (!p) return;
  document.getElementById('passifModalTitle').textContent = 'Modifier le Passif';
  document.getElementById('pEditId').value = id;
  document.getElementById('pLabel').value = p.label;
  document.getElementById('pCRD').value = p.crd;
  document.getElementById('pMensualite').value = p.mensualite;
  document.getElementById('pTaux').value = p.taux;
  document.getElementById('pEcheance').value = p.echeance||'';
  document.getElementById('pJour').value = p.jour||1;
  document.getElementById('pCapitalInitial').value = p.capitalInitial || '';
  document.getElementById('pAssurance').value = p.assurance || '';
  creditChampsPrelevement(p);
  foyerChamp('pTitulaire', p.titulaire);
  document.getElementById('pDeleteBtn').style.display = 'inline-block';
  openModal('modalPassif');
}
function creditChampsPrelevement(p) {
  const sel = document.getElementById('pCompte');
  sel.innerHTML = '<option value="">Non — la mensualité est saisie autrement</option>'
    + state.comptes.map(c=>`<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('');
  sel.value = p && state.comptes.some(c=>c.id===p.compteId) ? p.compteId : '';
  const cat = document.getElementById('pCategPrelev');
  cat.innerHTML = CATEG_DEPENSE.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');
  cat.value = p?.categPrelev && CATEG_DEPENSE.includes(p.categPrelev) ? p.categPrelev : (p?._immoRef ? 'Loyer / Logement' : 'Banque');
  creditPrelevementChange();
}
function creditPrelevementChange() {
  const on = !!document.getElementById('pCompte').value;
  document.getElementById('pCategPrelevGroup').style.display = on ? '' : 'none';
  // Doublon probable : une dépense récurrente paie déjà cette mensualité.
  const m = parseFloat(document.getElementById('pMensualite').value)||0;
  const rec = on && m>0 && (state.recurrents||[]).find(r=>r.type==='depense' && Math.abs((r.montant||0)-m) <= Math.max(1, m*0.05));
  document.getElementById('pPrelevHint').innerHTML = rec
    ? `<span style="color:var(--red)">La dépense récurrente « ${esc(rec.label)} » (${fmt(rec.montant)}) semble déjà payer cette mensualité : supprimez-la pour ne pas la compter deux fois.</span>`
    : on ? 'Chaque mois, au jour de prélèvement, la mensualité est débitée de ce compte (dépense liée au crédit), à partir de la prochaine échéance. Si vous importez vos relevés bancaires, n\'importez pas ces prélèvements en double.' : '';
}
function savePassif() {
  const editId     = document.getElementById('pEditId').value;
  const label      = document.getElementById('pLabel').value.trim();
  const crd        = parseFloat(document.getElementById('pCRD').value)||0;
  const mensualite = parseFloat(document.getElementById('pMensualite').value)||0;
  const taux       = parseFloat(document.getElementById('pTaux').value)||0;
  const echeance   = document.getElementById('pEcheance').value;
  const jour       = clampJourMois(document.getElementById('pJour').value); // 29-31 : dernier jour des mois courts
  const capitalInitial = parseFloat(document.getElementById('pCapitalInitial').value)||0;
  const assurance = Math.max(0, parseFloat(document.getElementById('pAssurance').value)||0);
  if (assurance && assurance >= mensualite) { notify('L\'assurance doit être inférieure à la mensualité (elle y est comprise)', true); return; }
  const compteId   = document.getElementById('pCompte').value || '';
  const categPrelev = document.getElementById('pCategPrelev').value || 'Banque';
  if (!label||crd<=0){notify('Champs invalides',true);return;}
  if (capitalInitial && capitalInitial < crd) { notify('Le montant emprunté ne peut pas être inférieur au capital restant dû', true); return; }
  if (compteId && !(mensualite>0)) { notify('Indiquez la mensualité pour le prélèvement automatique', true); return; }
  // Prélèvement : il commence à la prochaine échéance (celles déjà passées ne sont pas recréées).
  const prev = editId ? state.passifs.find(x=>x.id===editId) : null;
  const extra = p0 => {
    if (capitalInitial>0) p0.capitalInitial = capitalInitial;
    if (assurance>0) p0.assurance = assurance;
    if (compteId) { p0.compteId = compteId; p0.categPrelev = categPrelev;
      p0.prelevYm = prev && prev.compteId===compteId && prev.prelevYm ? prev.prelevYm : (prev?.lastAmortYm || p0.lastAmortYm || null); }
    return p0;
  };
  if (editId) {
    const idx = state.passifs.findIndex(x=>x.id===editId);
    // lastAmortYm remis à zéro : le capital saisi est supposé à jour, aucun rattrapage rétroactif.
    // _immoRef conservé : le passif reste lié à son bien immobilier.
    if (idx>=0) state.passifs[idx] = extra(foyerAppliquer({id:editId,label,crd,mensualite,taux,echeance,jour,_immoRef:state.passifs[idx]._immoRef}, 'pTitulaire'));
  } else {
    // Nouveau crédit : l'échéance de ce mois, si elle est passée, est supposée déjà payée et déjà déduite du CRD saisi.
    const nowYm = today().slice(0,7), p0 = {id:uid(),label,crd,mensualite,taux,echeance,jour};
    p0.lastAmortYm = dateEcheance(nowYm, jour) <= today() ? nowYm : prevYm(nowYm);
    state.passifs.push(extra(foyerAppliquer(p0, 'pTitulaire')));
  }
  syncBiensFromPassifs();
  syncBiensFromPassifs();
  closeModal('modalPassif');
  notify(editId?'Passif modifié':'Passif enregistré');
  renderAll();
}
function deletePassif(id) {
  const p = state.passifs.find(x=>x.id===id);
  const lie = p && p._immoRef && state.immoBiens.find(b=>b.id===p._immoRef);
  if (!confirm(lie ? `Ce crédit est lié au bien « ${lie.label} ». Le supprimer ramène son capital restant dû à 0. Continuer ?` : 'Supprimer ce passif ?')) return;
  state.passifs = state.passifs.filter(x=>x.id!==id);
  // Les échéances déjà prélevées restent (l'argent est bien sorti), mais ne sont plus pilotées par le crédit :
  // sans cela, elles resteraient « à modifier depuis Patrimoine › Dettes », où elles n'existent plus.
  state.budget.forEach(b=>{ if (b._creditId===id) { delete b._creditId; delete b._ym; } });
  // Sans cette remise à zéro, syncBiensFromPassifs() voit encore un crédit sur le bien
  // et recrée (ou réadopte) aussitôt un passif : la suppression n'avait aucun effet.
  if (lie) { lie.creditCRD = 0; lie.creditMens = 0; }
  syncBiensFromPassifs();
  closeModal('modalPassif');
  renderAll();
}
// Cellule « Avancement » : barre remboursé / emprunté, fin estimée, prélèvement automatique.
function creditAvancementCellule(p) {
  const av = creditAvancement(p), ech = creditEcheancier(p);
  const fin = ech===null ? '<span style="color:var(--red)">ne s\'amortit pas</span>'
    : ech.fin ? `fin ${MOIS_LONG[+ech.fin.slice(5)].toLowerCase()} ${ech.fin.slice(0,4)}` : 'remboursé';
  const auto = p.compteId ? ` · ${ic('repeat','ic-muted')} ${esc(compteLabel(p.compteId))}` : '';
  return `<div class="credit-cell">${av ? `<div class="credit-barre" title="${fmtPct(av.pct,1)} remboursé"><span style="width:${Math.min(100,av.pct)}%"></span></div>
    <div class="credit-cell-txt">${fmtPct(av.pct,0)} remboursé · ${fin}${auto}</div>`
    : `<div class="credit-cell-txt">${fin}${auto}</div>`}</div>`;
}
function renderPassifs() {
  document.getElementById('passifTbody').innerHTML = state.passifs.length
    ? state.passifs.map(p=>`<tr data-acc="passif:${p.id}">
        <td class="highlight">${p._immoRef?ic('home','ic-muted')+' ':''}<button type="button" class="link-btn" data-action="creditVoir" data-id="${esc(p.id)}" title="Voir l'avancement du remboursement">${esc(p.label)}</button></td>
        <td class="red">${fmt(p.crd)}</td>
        <td>${fmt(p.mensualite)}/mois${creditCapitalLabel(p)}</td>
        <td>${fmtPct(p.taux)}</td>
        <td>${creditAvancementCellule(p)}</td>
        <td><div class="row-actions">
          <button class="icon-btn" data-action="creditVoir" data-id="${esc(p.id)}" title="Avancement du remboursement">${ic('bar-chart')}</button>
          <button class="icon-btn" data-onclick="openEditPassif('${p.id}')" title="Modifier">${ic('pencil')}</button>
          <button class="icon-btn del" data-onclick="deletePassif('${p.id}')" title="Supprimer">${ic('x')}</button>
        </div></td>
      </tr>`).join('')
    : '<tr><td colspan="6" style="text-align:center;color:var(--text3);padding:16px">Aucune dette</td></tr>';
}

// ═══════════════════════════════════════
//  CRÉDITS : amortissement mensuel et lien avec l'immobilier
//
//  Le passif (state.passifs) est la SEULE source de vérité de la dette. Un bien immobilier avec
//  crédit y est rattaché par passif._immoRef = bien.id ; bien.creditCRD / creditMens / tauxCredit
//  n'en sont que le miroir (synchronisé par syncBiensFromPassifs), de sorte que le patrimoine net
//  compte la dette une seule fois.
//
//  Amortissement : chaque mois, au jour de prélèvement, la part d'intérêts (CRD × taux / 12) est
//  retirée de la mensualité et le reste vient diminuer le CRD. Idempotent grâce à lastAmortYm
//  (rattrape les mois manqués, ne double jamais). À la première prise en compte, le CRD saisi est
//  supposé déjà à jour : aucun rattrapage rétroactif. Le paiement de la mensualité est créé ici si
//  le crédit a un compte de prélèvement (p.compteId : une opération liée _creditId par mois) ; sinon
//  il reste à saisir côté Budget (ex. via une dépense récurrente).
// ═══════════════════════════════════════
// Assurance emprunteur (p.assurance, €/mois) : comprise dans la mensualité prélevée, elle ne rembourse rien.
// Seule la mensualité hors assurance paie les intérêts et le capital.
const creditMensHorsAssurance = p => Math.max(0, (p.mensualite||0) - (p.assurance||0));
function creditCapitalLabel(p) {
  if (!(p.mensualite>0) || !(p.crd>0)) return '';
  const info = getCreditInfo(p.crd, p.taux||0, creditMensHorsAssurance(p));
  const ass = p.assurance>0 ? ` · ${fmt(p.assurance)} d'assurance` : '';
  return info.capitalMensuel>0
    ? `<div style="font-family:var(--font-mono);font-size:10px;color:var(--text3)">dont ${fmt(info.capitalMensuel)} de capital${ass}</div>`
    : `<div style="font-family:var(--font-mono);font-size:10px;color:var(--red)">ne couvre pas les intérêts</div>`;
}

// Applique les échéances dues. Retourne true si l'état a changé.
function syncAmortissementCredits() {
  const now = today(), nowYm = now.slice(0,7);
  let changed = false;
  state.passifs.forEach(p=>{
    if (!(creditMensHorsAssurance(p)>0) || !(p.crd>0)) return;
    const dateDuMois = ym => dateEcheance(ym, p.jour||1); // même règle que les récurrents (1-31)
    if (!p.lastAmortYm) {
      p.lastAmortYm = dateDuMois(nowYm) <= now ? nowYm : prevYm(nowYm);
      changed = true;
    }
    let guard = 0;
    while (p.crd > 0 && guard++ < 600) {
      const ym = nextYm(p.lastAmortYm);
      if (ym > nowYm || dateDuMois(ym) > now) break;
      const interet = p.crd * (p.taux||0)/100/12;
      const capital = Math.min(p.crd, creditMensHorsAssurance(p) - interet);
      if (capital <= 0) break; // la mensualité ne couvre pas les intérêts : le capital ne baisse pas
      const paye = Math.min(creditMensHorsAssurance(p), p.crd + interet) + (p.assurance||0); // dernière échéance : le solde seulement
      p.crd = Math.round((p.crd - capital)*100)/100;
      if (p.crd < 0.005) p.crd = 0;
      p.lastAmortYm = ym;
      // Prélèvement automatique : l'échéance débite le compte choisi (une seule fois par mois, même si
      // l'opération est ensuite supprimée, grâce à p.prelevYm).
      if (p.compteId && state.comptes.some(c=>c.id===p.compteId) && (!p.prelevYm || ym > p.prelevYm)) {
        state.budget.push({id:uid(), label:`Échéance ${p.label}`, categ:p.categPrelev || 'Banque', montant:Math.round(paye*100)/100,
          type:'depense', date:dateDuMois(ym), compteId:p.compteId, _creditId:p.id, _ym:ym});
        p.prelevYm = ym;
      }
      changed = true;
    }
  });
  return changed;
}

// Échéancier à venir d'un crédit, à partir de son CRD actuel (même formule que l'amortissement réel).
// Retourne {mois:[{ym, interet, capital, crd}], interets, fin} ; null si la mensualité ne couvre pas les intérêts.
function creditEcheancier(p) {
  const mha = creditMensHorsAssurance(p);
  if (!(p.crd>0) || !(mha>0)) return {mois:[], interets:0, assurance:0, fin:null};
  const r = (p.taux||0)/100/12;
  if (mha <= p.crd*r) return null;
  const nowYm = today().slice(0,7);
  // Dernière échéance déjà déduite du CRD : celle de ce mois si son jour est passé (même règle que syncAmortissementCredits).
  let crd = p.crd, ym = p.lastAmortYm || (dateEcheance(nowYm, p.jour||1) <= today() ? nowYm : prevYm(nowYm));
  const mois = [];
  while (crd > 0.005 && mois.length < 600) {
    ym = nextYm(ym);
    const interet = crd*r, capital = Math.min(crd, mha - interet);
    crd = Math.max(0, crd - capital);
    mois.push({ym, interet, capital, crd});
  }
  return {mois, interets:mois.reduce((s,m)=>s+m.interet,0), assurance:mois.length*(p.assurance||0), fin: mois.length ? mois[mois.length-1].ym : null};
}
// Montant emprunté : saisi, sinon le bien immobilier lié le connaît (creditInitial).
function creditCapitalInitial(p) {
  if (p.capitalInitial>0) return p.capitalInitial;
  const b = p._immoRef && (state.immoBiens||[]).find(x=>x.id===p._immoRef);
  return b && b.creditInitial>0 ? b.creditInitial : null;
}
function creditAvancement(p) {
  const init = creditCapitalInitial(p);
  if (!(init>0) || init < p.crd) return null;
  return {init, rembourse: init - p.crd, pct: (init - p.crd)/init*100};
}

// Rattache à chaque bien avec crédit son passif, et répercute le passif sur le bien (miroir).
// Un passif déjà saisi à la main pour ce crédit (CRD et mensualité proches à ±5 %) est ADOPTÉ
// plutôt que dupliqué ; sinon un passif est créé. Retourne true si l'état a changé.
function syncBiensFromPassifs() {
  let changed = false;
  const proche = (a,b) => b>0 && Math.abs(a-b)/b <= 0.05;
  state.immoBiens.forEach(b=>{
    let p = state.passifs.find(x=>x._immoRef===b.id);
    if (!p && (b.creditCRD||0) > 0) {
      p = state.passifs.find(x=>!x._immoRef && proche(x.crd, b.creditCRD) && proche(x.mensualite||0, b.creditMens||0));
      if (p) { p._immoRef = b.id; }
      else {
        p = {id:uid(), label:`Crédit ${b.label}`, crd:b.creditCRD, mensualite:b.creditMens||0, taux:b.tauxCredit||0, echeance:'', jour:1, _immoRef:b.id};
        state.passifs.push(p);
      }
      changed = true;
    }
    if (p) {
      if (b.creditCRD !== p.crd)             { b.creditCRD = p.crd; changed = true; }
      if ((b.creditMens||0) !== (p.mensualite||0)) { b.creditMens = p.mensualite||0; changed = true; }
      if ((b.tauxCredit||0) !== (p.taux||0)) { b.tauxCredit = p.taux||0; changed = true; }
    }
  });
  // Passif lié à un bien disparu : on coupe le lien (la dette reste suivie).
  state.passifs.forEach(p=>{ if (p._immoRef && !state.immoBiens.some(b=>b.id===p._immoRef)) { delete p._immoRef; changed = true; } });
  return changed;
}

// ═══════════════════════════════════════
//  AVANCEMENT D'UN CRÉDIT — fenêtre « Avancement du remboursement »
//  Barre remboursé / emprunté, fin estimée, intérêts restants, et par année à venir : capital remboursé,
//  intérêts payés et capital restant dû en fin d'année (même formule que l'amortissement réel).
// ═══════════════════════════════════════
let chartCredit = null;
const compactEur = v => Math.abs(v)>=1000 ? `${Math.round(v/1000)} k€` : `${Math.round(v)} €`;
function openCreditAvancement(id) {
  const p = state.passifs.find(x=>x.id===id);
  if (!p) return;
  const av = creditAvancement(p), ech = creditEcheancier(p);
  document.getElementById('creditTitle').textContent = p.label;
  const kpi = (t, v, sub, cls='') => `<div class="card card-sm"><div class="card-title">${t}</div><div class="card-value ${cls}">${v}</div>${sub?`<div class="card-sub">${sub}</div>`:''}</div>`;
  let html = '';
  if (av) html += `<div class="credit-avancement">
      <div class="credit-avancement-head"><span>Remboursé <strong>${fmt(av.rembourse,0)}</strong> sur ${fmt(av.init,0)} empruntés</span><strong>${fmtPct(av.pct,1)}</strong></div>
      <div class="credit-barre grande"><span style="width:${Math.min(100,av.pct)}%"></span></div></div>`;
  else html += `<p class="form-hint">${ic('info')} Indiquez le montant emprunté dans la fiche du crédit pour voir la part déjà remboursée.</p>`;
  if (ech===null) {
    html += `<p class="form-hint" style="color:var(--red)">La mensualité hors assurance (${fmt(creditMensHorsAssurance(p))}) ne couvre pas les intérêts (${fmt(p.crd*(p.taux||0)/1200)}/mois) : le capital ne baisse pas.</p>`;
  } else {
    const n = ech.mois.length;
    const finTxt = ech.fin ? `${MOIS_LONG[+ech.fin.slice(5)]} ${ech.fin.slice(0,4)}` : '—';
    html += `<div class="kpi-grid kpi-grid-auto" style="margin:14px 0">
      ${kpi('Capital restant dû', fmt(p.crd,0), '', 'red')}
      ${kpi('Fin estimée', finTxt, n ? `${n} mensualité${n>1?'s':''} · ${dureeTexte(Math.round(n*30.44))}` : '')}
      ${kpi('Intérêts restants', fmt(ech.interets,0), `${p.assurance>0 ? `+ ${fmt(ech.assurance,0)} d'assurance · ` : ''}coût restant ${fmt(p.crd+ech.interets+ech.assurance,0)}`, 'gold')}
      ${kpi('Ce mois-ci', fmt(p.mensualite,0), n ? `dont ${fmt(ech.mois[0].capital,0)} de capital, ${fmt(ech.mois[0].interet,0)} d'intérêts${p.assurance>0?`, ${fmt(p.assurance,0)} d'assurance`:''}` : '')}
    </div>`;
    if (n) html += `<div class="chart-wrap" style="height:240px"><canvas id="chartCredit"></canvas></div>
      <p class="form-hint" style="margin-top:6px">Par année à venir : capital remboursé et intérêts payés (barres), capital restant dû en fin d'année (courbe).</p>`;
  }
  if (p.compteId) html += `<p class="form-hint">${ic('repeat')} Prélevée automatiquement sur « ${esc(compteLabel(p.compteId))} » (catégorie ${esc(p.categPrelev||'Banque')}).</p>`;
  document.getElementById('creditBody').innerHTML = html;
  openModal('modalCredit');
  if (chartCredit) { chartCredit.destroy(); chartCredit = null; }
  const cv = document.getElementById('chartCredit');
  if (cv && ech && ech.mois.length && typeof Chart!=='undefined') {
    const ans = {};
    ech.mois.forEach(m=>{ const a = m.ym.slice(0,4); const x = ans[a] || (ans[a] = {capital:0, interet:0, crd:0}); x.capital += m.capital; x.interet += m.interet; x.crd = m.crd; });
    const labels = Object.keys(ans), cs = getComputedStyle(document.documentElement);
    const coul = v => cs.getPropertyValue(v).trim() || '#888';
    chartCredit = new Chart(cv.getContext('2d'), {
      data:{labels, datasets:[
        {type:'bar', label:'Capital remboursé', data:labels.map(a=>Math.round(ans[a].capital)), backgroundColor:coul('--green'), stack:'e', yAxisID:'y'},
        {type:'bar', label:'Intérêts', data:labels.map(a=>Math.round(ans[a].interet)), backgroundColor:'#f59e0b', stack:'e', yAxisID:'y'},
        {type:'line', label:'Restant dû fin d\'année', data:labels.map(a=>Math.round(ans[a].crd)), borderColor:coul('--red'), backgroundColor:coul('--red'), pointRadius:2, tension:.2, yAxisID:'y2'},
      ]},
      options:{responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
        plugins:{legend:{labels:{boxWidth:10, color:coul('--text2')}}, tooltip:{callbacks:{label:c=>`${c.dataset.label} : ${fmt(c.parsed.y,0)}`}}},
        scales:{x:{stacked:true, ticks:{color:coul('--text3')}, grid:{display:false}},
          y:{stacked:true, position:'left', ticks:{color:coul('--text3'), callback:v=>compactEur(v)}, title:{display:true, text:'par an', color:coul('--text3')}},
          y2:{position:'right', beginAtZero:true, grid:{display:false}, ticks:{color:coul('--text3'), callback:v=>compactEur(v)}}}}});
  }
}
enregistrerActions({ creditVoir: el => openCreditAvancement(el.dataset.id) });
