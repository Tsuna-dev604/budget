// ═══════════════════════════════════════
//  COMPTE JOINT — qui verse quoi, qui doit quoi, selon une clé de répartition
//
//  Un compte courant devient « joint » quand il porte un objet `joint` (state.comptes[i].joint) :
//    {partenaire:'Prénom', part:0.4 (VOTRE part, entre 0 et 1),
//     cle:{mode:'egal'|'revenus'|'reste'|'manuel', revMoi, revAutre, chargesMoi, chargesAutre, budget},
//     mouvements:[{id, date:'AAAA-MM-JJ', montant (>0), type:'avance'|'regul_recu'|'regul_verse', label, categ}]}
//  Champs des opérations (state.budget) :
//    jointPar:'moi'|'autre'|'commun'  revenu du compte joint : qui l'a versé ;
//    partageJoint:id                  dépense d'un de vos comptes, faite pour le couple ;
//    regulJoint:id                    remboursement entre vous passé par vos comptes (revenu = reçu,
//                                     dépense = versé) : ni revenu ni dépense pour le budget.
//  L'application reste mono-utilisateur : le ou la partenaire n'a pas de compte, ses versements sont
//  saisis sur le compte joint comme des revenus « versés par » lui ou elle.
//
//  Contributions (argent mis dans le pot commun ou dépensé pour le couple) :
//    vous    : virements de vos comptes vers le joint (− virements du joint vers vos comptes),
//              revenus du joint marqués « versé par moi », dépenses de vos comptes marquées « commune »
//              (b.partageJoint = id du compte joint) ;
//    l'autre : revenus du joint « versés par » l'autre (b.jointPar='autre'), avances saisies à la main
//              (dépense commune payée de sa poche).
//    Régularisations (l'un rembourse l'autre directement) : déplacent la contribution de l'un vers l'autre.
//    Elles sont saisies dans Opérations (regulJoint) si l'argent passe par vos comptes, sinon à la main.
//  Revenus communs (remboursement, aide…) : revenus du joint sans « versé par » ; ils appartiennent au pot.
//  Défaut d'un revenu du joint sans jointPar : catégorie « Virement reçu » → versé par l'autre, sinon commun.
//
//  Équilibre : chacun doit avoir contribué selon la clé. Écart = contribMoi − part × (contribMoi + contribAutre).
//    > 0 : l'autre vous doit l'écart (ou verse assez sur le joint pour rétablir la proportion) ;
//    < 0 : vous devez |écart|. Après un paiement direct de l'écart, les contributions sont exactement dans
//    la proportion de la clé, et ce qui reste sur le compte joint appartient à chacun selon la clé.
//
//  Budget et patrimoine : seule VOTRE part compte (getBudgetOps → vueJointAnalyse ; patrimoine →
//  soldeComptePatrimoine). Vos virements vers le joint restent des virements (ni dépense ni revenu).
//  Une dépense commune payée par l'autre (avance) ajoute votre part à vos dépenses (jointOpsAvances), et le
//  remboursement qui la solde n'est ni une dépense ni un revenu : chaque euro n'est compté qu'une fois.
// ═══════════════════════════════════════
const JOINT_MODES = {
  egal:    'Parts égales (50 / 50)',
  revenus: 'Au prorata des revenus',
  reste:   'Au prorata du reste à vivre',
  manuel:  'Pourcentage choisi',
};
const JOINT_MVT_TYPES = {
  avance:      'Dépense commune payée par',     // + partenaire
  regul_recu:  'Remboursement reçu de',          // + partenaire
  regul_verse: 'Remboursement versé à',          // + partenaire
};

const compteJoint = c => !!(c && c.joint && typeof c.joint==='object' && !Array.isArray(c.joint));
const comptesJoints = () => (state.comptes||[]).filter(compteJoint);
const compteJointParId = id => (state.comptes||[]).find(c=>c.id===id && compteJoint(c)) || null;
function jointPart(c) {
  const p = Number(c?.joint?.part);
  return isFinite(p) ? Math.min(1, Math.max(0, p)) : 0.5;
}
const jointNomAutre = c => (c?.joint?.partenaire||'').trim() || 'Partenaire';
const fmtPart = p => `${(Math.round(p*10000)/100).toLocaleString('fr-FR', {maximumFractionDigits:2})} %`;

// Solde compté dans le patrimoine : votre part d'un compte joint, tout le solde sinon.
function soldeComptePatrimoine(c, dateStr) {
  const s = getSoldeCompte(c.id, dateStr);
  // Titulaire « commun » (js/foyer.js) : tout le foyer est suivi, le compte joint compte en entier.
  return compteJoint(c) && !jointFoyer(c) ? centimes(s*jointPart(c)) : s;
}

// ── Clé de répartition ──
// Retourne {part (votre part, 0..1), erreur} ; part=null si le calcul est impossible.
function calculerCleRepartition(cle) {
  cle = cle || {};
  const n = v => { const x = parseFloat(v); return isFinite(x) ? x : 0; };
  const arrondi = p => Math.round(p*10000)/10000;
  switch (cle.mode) {
    case 'revenus': {
      const a = Math.max(0, n(cle.revMoi)), b = Math.max(0, n(cle.revAutre));
      if (a+b<=0) return {part:null, erreur:'Saisissez les revenus des deux personnes.'};
      return {part:arrondi(a/(a+b))};
    }
    case 'reste': {
      const a = Math.max(0, n(cle.revMoi)-n(cle.chargesMoi)), b = Math.max(0, n(cle.revAutre)-n(cle.chargesAutre));
      if (a+b<=0) return {part:null, erreur:'Le reste à vivre des deux personnes est nul : saisissez revenus et charges.'};
      return {part:arrondi(a/(a+b))};
    }
    case 'manuel': {
      const p = n(cle.pourcent);
      if (p<0 || p>100) return {part:null, erreur:'Le pourcentage doit être compris entre 0 et 100.'};
      return {part:arrondi(p/100)};
    }
    default: return {part:0.5};
  }
}

// Revenus mensuels moyens (3 derniers mois complets), hors comptes joints, hors remboursements et
// hors comptes exclus du budget : sert à pré-remplir « vos revenus » dans le calcul de la clé.
function revenusMensuelsMoyens() {
  let ym = prevYm(today().slice(0,7));
  const mois = [];
  for (let i=0; i<3; i++) { mois.push(ym); ym = prevYm(ym); }
  const total = state.budget.filter(b=>b.type==='revenu' && !estRemboursement(b) && compteDansBudget(b.compteId)
      && !compteJointParId(b.compteId) && mois.includes((b.date||'').slice(0,7)))
    .reduce((s,b)=>s+b.montant, 0);
  return centimes(total/3);
}

// ── Qui a versé un revenu du compte joint ──
function jointParRevenu(b) {
  if (b.jointPar==='moi' || b.jointPar==='autre' || b.jointPar==='commun') return b.jointPar;
  if (estRemboursement(b)) return 'commun';
  return b.categ==='Virement reçu' ? 'autre' : 'commun';
}

// ── Vue pour l'analyse du budget (appelée par getBudgetOps, js/comptes.js) ──
// Votre part seulement des dépenses et revenus communs ; les versements de l'autre ne sont pas vos revenus.
function vueJointAnalyse(b) {
  if (b.regulJoint && compteJointParId(b.regulJoint)) return null; // remboursement entre vous : ni revenu ni dépense
  const c = compteJointParId(b.compteId);
  if (c && jointFoyer(c)) return b; // compte joint du foyer : dépenses et revenus comptés en entier
  if (c) {
    if (b.type==='virement') return b;                         // vos retraits / virements : inchangés
    if (b.type==='revenu') {
      const qui = jointParRevenu(b);
      if (qui==='autre') return null;
      if (qui==='moi') return b;
    }
    const p = jointPart(c);
    return {...b, montant:centimes(b.montant*p), _jointPart:p};
  }
  if (b.type==='depense' && b.partageJoint) {
    const cj = compteJointParId(b.partageJoint);
    if (cj && jointFoyer(cj)) return b; // dépense du foyer : comptée en entier
    if (cj) { const p = jointPart(cj); return {...b, montant:centimes(b.montant*p), _jointPart:p}; }
  }
  return b;
}

// Votre part des dépenses communes payées par l'autre de sa poche : opérations d'analyse, sans compte.
function jointOpsAvances() {
  const out = [];
  comptesJoints().filter(c=>!jointFoyer(c)).forEach(c=>{ // foyer : la dépense est sur le compte du ou de la partenaire
    const p = jointPart(c);
    (Array.isArray(c.joint.mouvements) ? c.joint.mouvements : []).forEach(m=>{
      if (!m || m.type!=='avance' || !(+m.montant>0) || typeof m.date!=='string') return;
      out.push({id:`jav_${m.id}`, type:'depense', date:m.date, montant:centimes(m.montant*p), categ:m.categ||'Autre',
        label:m.label||`Payé par ${jointNomAutre(c)}`, compteId:null, _jointAvance:true, _jointPart:p});
    });
  });
  return out;
}

// ── Bilan d'un compte joint sur une période [debut, fin] (dates AAAA-MM-JJ, incluses) ──
// Les opérations datées après aujourd'hui ne comptent jamais.
function jointBilan(c, debut, fin) {
  const lim = fin && fin<today() ? fin : today();
  const dans = d => typeof d==='string' && (!debut || d>=debut) && d<=lim;
  const r = {part:jointPart(c), contribMoi:0, contribAutre:0, depJoint:0, depPartagees:0, avances:0, revenusCommuns:0,
    versementsMoi:0, versementsAutre:0, retraitsMoi:0, regulRecu:0, regulVerse:0};
  state.budget.forEach(b=>{
    if (!dans(b.date)) return;
    const m = +b.montant||0;
    if (b.compteId===c.id) {
      if (b.type==='depense') r.depJoint += m;
      else if (b.type==='revenu') {
        const qui = jointParRevenu(b);
        if (qui==='autre') r.versementsAutre += m;
        else if (qui==='moi') r.versementsMoi += m;
        else r.revenusCommuns += m;
      } else if (b.type==='virement' && b.compteDestId!==c.id) r.retraitsMoi += m;
    } else {
      if (b.type==='virement' && b.compteDestId===c.id) r.versementsMoi += m;
      if (b.type==='depense' && b.partageJoint===c.id) r.depPartagees += m;
      if (b.regulJoint===c.id) { if (b.type==='revenu') r.regulRecu += m; else if (b.type==='depense') r.regulVerse += m; }
    }
  });
  (Array.isArray(c.joint.mouvements) ? c.joint.mouvements : []).forEach(mv=>{
    if (!mv || !dans(mv.date)) return;
    const m = Math.abs(+mv.montant||0);
    if (mv.type==='avance') r.avances += m;
    else if (mv.type==='regul_recu') r.regulRecu += m;
    else if (mv.type==='regul_verse') r.regulVerse += m;
  });
  r.contribMoi = r.versementsMoi - r.retraitsMoi + r.depPartagees - r.regulRecu + r.regulVerse;
  r.contribAutre = r.versementsAutre + r.avances + r.regulRecu - r.regulVerse;
  r.depensesCommunes = r.depJoint + r.depPartagees + r.avances;          // brutes
  r.depensesNettes = r.depensesCommunes - r.revenusCommuns;              // moins les revenus communs
  const total = r.contribMoi + r.contribAutre;
  r.ecart = r.contribMoi - r.part*total;
  // Alternative au remboursement direct : versement sur le joint qui rétablit la proportion de la clé.
  r.versementEquilibre = r.ecart>0.005 && r.part>0 ? Math.max(0, r.contribMoi/r.part - total)
    : r.ecart<-0.005 && r.part<1 ? Math.max(0, r.contribAutre/(1-r.part) - total) : 0;
  Object.keys(r).forEach(k=>{ if (k!=='part') r[k] = centimes(r[k]); });
  return r;
}

// ═══════════════════════════════════════
//  Page « Compte joint »
// ═══════════════════════════════════════
let jointCompteActif = null, jointPeriode = 'tout';
function jointCourant() {
  const liste = comptesJoints();
  return liste.find(c=>c.id===jointCompteActif) || liste[0] || null;
}
function jointBornesPeriode() {
  if (/^\d{4}$/.test(jointPeriode)) return [`${jointPeriode}-01-01`, `${jointPeriode}-12-31`];
  return [null, null];
}
function jointAnnees(c) {
  const ans = new Set();
  state.budget.forEach(b=>{ if (b.compteId===c.id || b.compteDestId===c.id || b.partageJoint===c.id || b.regulJoint===c.id) ans.add((b.date||'').slice(0,4)); });
  (c.joint.mouvements||[]).forEach(m=>ans.add((m.date||'').slice(0,4)));
  return [...ans].filter(a=>/^\d{4}$/.test(a) && a<=today().slice(0,4)).sort().reverse();
}

function renderJoint() {
  const vide = document.getElementById('jointVide'), contenu = document.getElementById('jointContenu');
  if (!vide || !contenu) return;
  const c = jointCourant();
  vide.style.display = c ? 'none' : '';
  contenu.style.display = c ? '' : 'none';
  const actions = document.getElementById('jointActions');
  if (actions) actions.style.display = c ? '' : 'none';
  if (!c) return;
  jointCompteActif = c.id;
  const autre = jointNomAutre(c), autreH = esc(autre);

  // Sélecteurs : compte joint (s'il y en a plusieurs) et période
  const selC = document.getElementById('jointCompteSel');
  if (selC) {
    const liste = comptesJoints();
    selC.innerHTML = liste.map(x=>`<option value="${esc(x.id)}"${x.id===c.id?' selected':''}>${esc(x.label)}</option>`).join('');
    selC.style.display = liste.length>1 ? '' : 'none';
  }
  const ans = jointAnnees(c);
  if (jointPeriode!=='tout' && !ans.includes(jointPeriode)) jointPeriode = 'tout';
  const selP = document.getElementById('jointPeriodeSel');
  if (selP) selP.innerHTML = `<option value="tout">Depuis le début</option>` + ans.map(a=>`<option value="${a}"${a===jointPeriode?' selected':''}>${a}</option>`).join('');

  const [debut, fin] = jointBornesPeriode();
  const r = jointBilan(c, debut, fin);
  const setHtml = (id, v) => { const el = document.getElementById(id); if (el) el.innerHTML = v; };
  const setVal = (id, v, cls) => { const el = document.getElementById(id); if (el) { el.textContent = v; el.className = 'card-value'+(cls?' '+cls:''); } };

  // Indicateurs
  const eq = Math.abs(r.ecart)<0.01;
  setVal('jt-ecart', eq ? 'Équilibré' : fmt(Math.abs(r.ecart)), eq ? 'green' : r.ecart>0 ? 'green' : 'red');
  setHtml('jt-ecart-sub', eq ? 'Les contributions respectent la clé' : r.ecart>0 ? `${autreH} vous doit` : `Vous devez à ${autreH}`);
  setVal('jt-contrib', fmt(r.contribMoi+r.contribAutre));
  setHtml('jt-contrib-sub', `Vous ${fmt(r.contribMoi)} · ${autreH} ${fmt(r.contribAutre)}`);
  setVal('jt-dep', fmt(r.depensesCommunes));
  setHtml('jt-dep-sub', `Votre part ${fmt(centimes(r.depensesCommunes*r.part))} · ${autreH} ${fmt(centimes(r.depensesCommunes*(1-r.part)))}`);
  setVal('jt-cle', `${fmtPart(r.part)} / ${fmtPart(1-r.part)}`, 'gold');
  setHtml('jt-cle-sub', `${esc(JOINT_MODES[c.joint.cle?.mode]||JOINT_MODES.egal)} · vous / ${autreH}`);

  // Régularisation
  const reg = document.getElementById('jointRegul');
  if (reg) {
    const totalC = r.contribMoi + r.contribAutre;
    const pctMoi = totalC>0 ? r.contribMoi/totalC : 0;
    reg.innerHTML = `<div class="joint-barre" title="Part de vos contributions : ${fmtPart(pctMoi)}, clé : ${fmtPart(r.part)}">
        <div class="joint-barre-moi" style="width:${Math.min(100, Math.max(0, pctMoi*100))}%"></div>
        <div class="joint-barre-cle" style="left:${r.part*100}%"></div>
      </div>
      <div class="joint-legende"><span>Vous : ${totalC>0?fmtPart(pctMoi):'—'} des contributions</span><span>Clé : ${fmtPart(r.part)}</span></div>
      ${eq ? `<p class="joint-verdict green">${ic('check','ic-ok')} Les contributions respectent la clé de répartition. Rien à régulariser.</p>`
        : `<p class="joint-verdict">${r.ecart>0
            ? `<strong>${autreH} vous doit ${fmt(Math.abs(r.ecart))}</strong>${r.versementEquilibre>0?`, ou peut verser ${fmt(r.versementEquilibre)} sur le compte joint`:''}.`
            : `<strong>Vous devez ${fmt(Math.abs(r.ecart))} à ${autreH}</strong>${r.versementEquilibre>0?`, ou pouvez verser ${fmt(r.versementEquilibre)} sur le compte joint`:''}.`}</p>
          <button class="btn btn-sm btn-gold" data-action="jointRegulariser" data-montant="${Math.abs(r.ecart)}" data-type="${r.ecart>0?'regul_recu':'regul_verse'}">${ic('check')} Enregistrer le remboursement</button>`}
      ${jointPeriode!=='tout' ? `<p class="form-hint" style="margin-top:8px">Écart calculé sur ${esc(jointPeriode)} seulement. Ce qu'il reste à régulariser se lit sur « Depuis le début ».</p>` : ''}`;
  }

  // Détail du calcul
  const det = document.getElementById('jointDetail');
  if (det) {
    const ligne = (lib, v, cls='') => `<div class="pl-row"><span>${lib}</span><span class="${cls}">${fmt(v)}</span></div>`;
    det.innerHTML = `<div class="grid-2">
      <div><div class="settings-label" style="margin-bottom:6px">Vos contributions</div><div class="pl">
        ${ligne('Virements vers le compte joint', r.versementsMoi)}
        ${r.retraitsMoi ? ligne('− Virements du joint vers vos comptes', r.retraitsMoi) : ''}
        ${ligne('Dépenses communes payées par vous', r.depPartagees)}
        ${r.regulVerse ? ligne(`Remboursements versés à ${autreH}`, r.regulVerse) : ''}
        ${r.regulRecu ? ligne(`− Remboursements reçus de ${autreH}`, r.regulRecu) : ''}
        <div class="pl-row pl-row-total"><span>= Total</span><span>${fmt(r.contribMoi)}</span></div>
        ${ligne('Attendu selon la clé', centimes(r.part*(r.contribMoi+r.contribAutre)), 'muted')}
      </div></div>
      <div><div class="settings-label" style="margin-bottom:6px">Contributions de ${autreH}</div><div class="pl">
        ${ligne('Versements sur le compte joint', r.versementsAutre)}
        ${ligne('Dépenses communes payées de sa poche', r.avances)}
        ${r.regulRecu ? ligne('Remboursements versés à vous', r.regulRecu) : ''}
        ${r.regulVerse ? ligne('− Remboursements reçus de vous', r.regulVerse) : ''}
        <div class="pl-row pl-row-total"><span>= Total</span><span>${fmt(r.contribAutre)}</span></div>
        ${ligne('Attendu selon la clé', centimes((1-r.part)*(r.contribMoi+r.contribAutre)), 'muted')}
      </div></div>
    </div>
    <div class="settings-label" style="margin:14px 0 6px">Dépenses communes</div><div class="pl">
      ${ligne('Payées depuis le compte joint', r.depJoint)}
      ${ligne('Payées depuis vos comptes', r.depPartagees)}
      ${ligne(`Payées par ${autreH}`, r.avances)}
      <div class="pl-row pl-row-total"><span>= Dépenses communes</span><span>${fmt(r.depensesCommunes)}</span></div>
      ${r.revenusCommuns ? `${ligne('− Revenus communs (remboursements, aides…)', r.revenusCommuns)}
      <div class="pl-row pl-row-total"><span>= Dépenses communes nettes</span><span>${fmt(r.depensesNettes)}</span></div>` : ''}
      ${ligne('Solde actuel du compte joint', getSoldeCompte(c.id))}
      ${ligne(`dont votre part (${fmtPart(r.part)}), comptée dans le patrimoine`, soldeComptePatrimoine(c))}
    </div>`;
  }

  // Par mois (12 derniers mois, ou les 12 mois de l'année choisie)
  const tab = document.getElementById('jointMois');
  if (tab) {
    let ym = /^\d{4}$/.test(jointPeriode) ? (jointPeriode===today().slice(0,4) ? today().slice(0,7) : `${jointPeriode}-12`) : today().slice(0,7);
    const lignes = [];
    for (let i=0; i<12; i++) {
      if (/^\d{4}$/.test(jointPeriode) && !ym.startsWith(jointPeriode)) break;
      const m = jointBilan(c, `${ym}-01`, `${ym}-31`);
      if (m.contribMoi || m.contribAutre || m.depensesCommunes) lignes.push({ym, m});
      ym = prevYm(ym);
    }
    tab.innerHTML = lignes.length ? `<div class="table-wrap"><table>
      <thead><tr><th>Mois</th><th style="text-align:right">Vous</th><th style="text-align:right">${autreH}</th><th style="text-align:right">Dépenses communes</th><th style="text-align:right">Écart du mois</th></tr></thead>
      <tbody>${lignes.map(({ym, m})=>`<tr>
        <td>${esc(fmtMoisAn(ym))}</td>
        <td style="text-align:right;font-family:var(--font-mono)">${fmt(m.contribMoi)}</td>
        <td style="text-align:right;font-family:var(--font-mono)">${fmt(m.contribAutre)}</td>
        <td style="text-align:right;font-family:var(--font-mono)">${fmt(m.depensesCommunes)}</td>
        <td style="text-align:right" class="${Math.abs(m.ecart)<0.01?'':m.ecart>0?'green':'red'}" title="${m.ecart>0?`${autreH} vous doit`:'Vous devez'}">${Math.abs(m.ecart)<0.01?'—':(m.ecart>0?'+':'−')+fmt(Math.abs(m.ecart))}</td>
      </tr>`).join('')}</tbody></table></div>
      <p class="form-hint" style="margin-top:8px">Écart du mois : + quand ${autreH} vous doit, − quand vous lui devez.</p>`
      : '<div class="form-hint">Aucun mouvement sur la période.</div>';
  }

  // Mouvements saisis à la main
  const mv = document.getElementById('jointMvts');
  if (mv) {
    const liste = (c.joint.mouvements||[]).slice().sort((a,b)=>(b.date||'').localeCompare(a.date||''));
    mv.innerHTML = liste.length ? `<div class="table-wrap"><table><tbody>${liste.map(m=>`<tr>
        <td style="white-space:nowrap">${fmtDateFr(m.date)}</td>
        <td>${esc(JOINT_MVT_TYPES[m.type]||'')} ${autreH}${m.label?` <span style="color:var(--text3)">· ${esc(m.label)}</span>`:''}${m.date>today()?' <span class="badge">à venir</span>':''}</td>
        <td style="text-align:right;font-family:var(--font-mono);white-space:nowrap">${fmt(m.montant)}</td>
        <td style="width:1%;white-space:nowrap"><button class="icon-btn" data-action="jointModifierMvt" data-id="${esc(m.id)}" title="Modifier">${ic('pencil')}</button>
          <button class="icon-btn del" data-action="jointSupprimerMvt" data-id="${esc(m.id)}" title="Supprimer">${ic('x')}</button></td>
      </tr>`).join('')}</tbody></table></div>`
      : `<div class="form-hint">Dépenses communes payées par ${autreH} avec sa propre carte, et remboursements faits directement entre vous. Les versements de ${autreH} sur le compte joint se saisissent dans Opérations (revenu du compte joint « versé par ${autreH} »).</div>`;
  }
}

function jointChoisirCompte(id) { jointCompteActif = id; renderJoint(); }
function jointChoisirPeriode(v) { jointPeriode = v; renderJoint(); }

// ── Fenêtre « Compte joint et clé de répartition » ──
function openJointConfig(compteId) {
  const c = compteId ? state.comptes.find(x=>x.id===compteId) : jointCourant();
  const sel = document.getElementById('jcCompte');
  const candidats = state.comptes.filter(x=>!compteJoint(x) || (c && x.id===c.id));
  if (!candidats.length) { notify('Créez d\'abord le compte joint dans Comptes', true); return; }
  sel.innerHTML = candidats.map(x=>`<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('');
  const cible = c || candidats.find(x=>/joint|commun/i.test(x.label)) || candidats[0];
  sel.value = cible.id;
  sel.disabled = compteJoint(cible);
  const j = compteJoint(cible) ? cible.joint : {};
  const cle = j.cle || {};
  document.getElementById('jointModalTitle').textContent = compteJoint(cible) ? 'Compte joint et clé de répartition' : 'Déclarer un compte joint';
  document.getElementById('jcPartenaire').value = j.partenaire||'';
  document.getElementById('jcMode').value = JOINT_MODES[cle.mode] ? cle.mode : 'egal';
  document.getElementById('jcRevMoi').value = cle.revMoi ?? '';
  document.getElementById('jcRevAutre').value = cle.revAutre ?? '';
  document.getElementById('jcChargesMoi').value = cle.chargesMoi ?? '';
  document.getElementById('jcChargesAutre').value = cle.chargesAutre ?? '';
  document.getElementById('jcPourcent').value = cle.mode==='manuel' ? Math.round(jointPart(cible)*10000)/100 : (cle.pourcent ?? '');
  document.getElementById('jcBudget').value = cle.budget ?? '';
  document.getElementById('jcRetirerBtn').style.display = compteJoint(cible) ? '' : 'none';
  majCleRepartition();
  openModal('modalJoint');
}
function lireCleFormulaire() {
  const v = id => document.getElementById(id).value;
  const num = id => { const x = parseFloat(String(v(id)).replace(',','.')); return isFinite(x) ? x : undefined; };
  const cle = {mode:v('jcMode')};
  if (cle.mode==='revenus' || cle.mode==='reste') { cle.revMoi = num('jcRevMoi'); cle.revAutre = num('jcRevAutre'); }
  if (cle.mode==='reste') { cle.chargesMoi = num('jcChargesMoi'); cle.chargesAutre = num('jcChargesAutre'); }
  if (cle.mode==='manuel') cle.pourcent = num('jcPourcent');
  const budget = num('jcBudget');
  if (budget!==undefined && budget>0) cle.budget = budget;
  Object.keys(cle).forEach(k=>{ if (cle[k]===undefined) delete cle[k]; });
  return cle;
}
// Affiche les champs utiles au mode choisi et le résultat du calcul en direct.
function majCleRepartition() {
  const mode = document.getElementById('jcMode').value;
  const montrer = (id, ok) => { const el = document.getElementById(id); if (el) el.style.display = ok ? '' : 'none'; };
  montrer('jcRevenusWrap', mode==='revenus' || mode==='reste');
  montrer('jcChargesWrap', mode==='reste');
  montrer('jcPourcentWrap', mode==='manuel');
  const autre = esc(document.getElementById('jcPartenaire').value.trim() || 'Partenaire');
  document.querySelectorAll('.jc-autre').forEach(el=>{ el.innerHTML = autre; });
  const cle = lireCleFormulaire();
  const {part, erreur} = calculerCleRepartition(cle);
  const res = document.getElementById('jcResultat');
  if (part===null) { res.innerHTML = `<span style="color:var(--red)">${esc(erreur)}</span>`; return; }
  const ex = cle.budget>0 ? cle.budget : 1000;
  res.innerHTML = `<div class="joint-cle-resultat"><div><span class="muted">Vous</span><strong>${fmtPart(part)}</strong></div><div><span class="muted">${autre}</span><strong>${fmtPart(1-part)}</strong></div></div>
    <div class="form-hint" style="margin-top:6px">${cle.budget>0 ? `Virements mensuels pour ${fmt(ex,0)} de dépenses communes :` : `Pour ${fmt(ex,0)} de dépenses communes :`}
    vous <strong>${fmt(centimes(ex*part))}</strong>, ${autre} <strong>${fmt(centimes(ex*(1-part)))}</strong>.</div>`;
}
function jointPreremplirRevenus() {
  const v = revenusMensuelsMoyens();
  if (!(v>0)) { notify('Aucun revenu sur les 3 derniers mois complets', true); return; }
  document.getElementById('jcRevMoi').value = v;
  majCleRepartition();
}
function saveJointConfig() {
  const id = document.getElementById('jcCompte').value;
  const c = state.comptes.find(x=>x.id===id);
  if (!c) { notify('Compte introuvable', true); return; }
  const partenaire = document.getElementById('jcPartenaire').value.trim().slice(0,40);
  if (!partenaire) { notify('Indiquez le prénom de la personne avec qui vous partagez le compte', true); return; }
  const cle = lireCleFormulaire();
  const {part, erreur} = calculerCleRepartition(cle);
  if (part===null) { notify(erreur, true); return; }
  const nouveau = !compteJoint(c);
  c.joint = {...(c.joint||{}), partenaire, part, cle, mouvements:Array.isArray(c.joint?.mouvements) ? c.joint.mouvements : []};
  jointCompteActif = c.id;
  closeModal('modalJoint');
  notify(nouveau ? 'Compte joint déclaré' : 'Clé de répartition enregistrée');
  renderAll();
}
function retirerJoint() {
  const id = document.getElementById('jcCompte').value;
  const c = state.comptes.find(x=>x.id===id);
  if (!compteJoint(c)) return;
  if (!confirm(`« ${c.label} » redeviendra un compte ordinaire : tout son solde et toutes ses opérations comptent à nouveau pour vous. Les avances et remboursements saisis ici seront supprimés. Continuer ?`)) return;
  delete c.joint;
  state.budget.forEach(b=>{ if (b.partageJoint===id) delete b.partageJoint; if (b.regulJoint===id) delete b.regulJoint; if (b.compteId===id) delete b.jointPar; });
  closeModal('modalJoint');
  notify('Le compte n\'est plus joint');
  renderAll();
}

// ── Avances et remboursements directs ──
function openJointMvt(id, preset) {
  const c = jointCourant();
  if (!c) return;
  const m = id ? (c.joint.mouvements||[]).find(x=>x.id===id) : null;
  document.getElementById('jmEditId').value = m ? m.id : '';
  document.getElementById('jmType').innerHTML = Object.entries(JOINT_MVT_TYPES).map(([k,l])=>`<option value="${k}">${esc(l)} ${esc(jointNomAutre(c))}</option>`).join('');
  document.getElementById('jmType').value = m ? m.type : (preset?.type || 'avance');
  document.getElementById('jmMontant').value = m ? m.montant : (preset?.montant ?? '');
  document.getElementById('jmDate').value = m ? m.date : today();
  document.getElementById('jmLabel').value = m ? (m.label||'') : (preset?.label || '');
  const cat = document.getElementById('jmCateg');
  cat.innerHTML = CATEG_DEPENSE.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
  cat.value = m?.categ && CATEG_DEPENSE.includes(m.categ) ? m.categ : (CATEG_DEPENSE.includes('Alimentation') ? 'Alimentation' : CATEG_DEPENSE[0]);
  majJointMvtType();
  document.getElementById('jmDeleteBtn').style.display = m ? '' : 'none';
  openModal('modalJointMvt');
}
// La catégorie ne sert qu'aux avances (votre part entre dans vos dépenses de cette catégorie).
function majJointMvtType() {
  const w = document.getElementById('jmCategWrap');
  if (w) w.style.display = document.getElementById('jmType').value==='avance' ? '' : 'none';
}
function saveJointMvt() {
  const c = jointCourant();
  if (!c) return;
  const editId = document.getElementById('jmEditId').value;
  const type = document.getElementById('jmType').value;
  const montant = centimes(parseFloat(String(document.getElementById('jmMontant').value).replace(',','.')));
  const date = document.getElementById('jmDate').value;
  const label = document.getElementById('jmLabel').value.trim().slice(0,80);
  if (!JOINT_MVT_TYPES[type]) return;
  if (!(montant>0)) { notify('Montant invalide', true); return; }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { notify('Date invalide', true); return; }
  if (!Array.isArray(c.joint.mouvements)) c.joint.mouvements = [];
  const m = editId && c.joint.mouvements.find(x=>x.id===editId);
  const categ = type==='avance' ? document.getElementById('jmCateg').value : undefined;
  const champs = {type, montant, date, label};
  if (categ) champs.categ = categ;
  if (m) { delete m.categ; Object.assign(m, champs); }
  else c.joint.mouvements.push({id:uid(), ...champs});
  closeModal('modalJointMvt');
  notify(m ? 'Mouvement modifié' : 'Mouvement enregistré');
  renderAll();
}
function deleteJointMvt(id) {
  const c = jointCourant();
  if (!c || !id) return;
  if (!confirm('Supprimer ce mouvement ?')) return;
  c.joint.mouvements = (c.joint.mouvements||[]).filter(x=>x.id!==id);
  closeModal('modalJointMvt');
  renderAll();
}

// ── Champ « compte joint » de la fenêtre Opération (js/budget.js) ──
// Revenu d'un compte joint : qui l'a versé. Dépense d'un autre compte : dépense commune ou non.
function majChampJoint(valeur) {
  const groupe = document.getElementById('bJointGroup'), sel = document.getElementById('bJoint');
  if (!groupe || !sel) return;
  const type = document.getElementById('bType').value;
  const compteId = document.getElementById('bCompte').value;
  const cj = compteJointParId(compteId), joints = comptesJoints();
  const actuel = valeur!==undefined ? valeur : sel.value;
  let options = null, label = '', hint = '';
  if (cj && type==='revenu') {
    const autre = esc(jointNomAutre(cj));
    label = 'Qui verse cet argent ?';
    options = [['commun', 'Revenu commun (remboursement, aide…)'], ['autre', `Versé par ${autre}`], ['moi', 'Versé par moi']];
    hint = `Un versement de ${jointNomAutre(cj)} compte dans ses contributions et n'est pas un revenu pour vous.`;
  } else if (!cj && type==='depense' && joints.length) {
    label = 'Dépense commune ?';
    options = [['', 'Non, dépense personnelle'],
      ...joints.map(j=>[`p:${j.id}`, `Oui, partagée avec ${esc(jointNomAutre(j))}${joints.length>1?` (${esc(j.label)})`:''}`]),
      ...joints.map(j=>[`r:${j.id}`, `Remboursement versé à ${esc(jointNomAutre(j))}${joints.length>1?` (${esc(j.label)})`:''}`])];
    hint = 'Dépense commune : elle compte dans vos contributions et seule votre part entre dans votre budget. Remboursement : il solde ce que vous deviez, sans compter comme dépense.';
  } else if (!cj && type==='revenu' && joints.length) {
    label = 'Remboursement du compte joint ?';
    options = [['', 'Non'], ...joints.map(j=>[`r:${j.id}`, `Oui, remboursement reçu de ${esc(jointNomAutre(j))}${joints.length>1?` (${esc(j.label)})`:''}`])];
    hint = 'Il solde ce que l\'autre vous devait : il ne compte pas comme revenu.';
  }
  groupe.style.display = options ? '' : 'none';
  if (!options) { sel.innerHTML = ''; return; }
  document.getElementById('bJointLabel').textContent = label;
  document.getElementById('bJointHint').textContent = hint;
  sel.innerHTML = options.map(([v,l])=>`<option value="${esc(v)}">${l}</option>`).join('');
  const defaut = cj ? jointParRevenu({categ:document.getElementById('bCateg').value, jointPar:actuel||undefined,
    rembourse:document.getElementById('bRembourse')?.value||''}) : '';
  const garde = options.some(([v])=>v===actuel);
  sel.value = garde ? actuel : defaut;
  sel.dataset.auto = garde ? (valeur!==undefined ? '0' : sel.dataset.auto||'0') : '1';
}
function jointChampChoisi() { const sel = document.getElementById('bJoint'); if (sel) sel.dataset.auto = '0'; }
// Après un choix de catégorie : recalcule la valeur par défaut tant que l'utilisateur n'a pas choisi lui-même.
function majChampJointAuto() {
  const sel = document.getElementById('bJoint');
  if (sel && sel.dataset.auto==='1') majChampJoint('');
}
// Valeur du champ pour une opération existante.
const valeurChampJoint = b => b.jointPar || (b.partageJoint ? `p:${b.partageJoint}` : b.regulJoint ? `r:${b.regulJoint}` : '');
// Champs à enregistrer sur l'opération : {jointPar}, {partageJoint} ou {regulJoint}, ou {}.
function lireChampJoint(type, compteId) {
  const groupe = document.getElementById('bJointGroup'), sel = document.getElementById('bJoint');
  if (!groupe || !sel || groupe.style.display==='none') return {};
  const v = sel.value, id = v.slice(2);
  if (compteJointParId(compteId)) return type==='revenu' && ['moi','autre','commun'].includes(v) ? {jointPar:v} : {};
  if (!compteJointParId(id)) return {};
  if (v.startsWith('p:') && type==='depense') return {partageJoint:id};
  if (v.startsWith('r:') && (type==='depense' || type==='revenu')) return {regulJoint:id};
  return {};
}

enregistrerActions({
  jointOuvrirPage: el => { jointCompteActif = el.dataset.id; showSection('joint', document.querySelector('.nav-item[data-section="joint"]')); },
  jointRegulariser: el => openJointMvt(null, {type:el.dataset.type, montant:+el.dataset.montant, label:'Régularisation'}),
  jointModifierMvt: el => openJointMvt(el.dataset.id),
  jointSupprimerMvt: el => deleteJointMvt(el.dataset.id),
});
