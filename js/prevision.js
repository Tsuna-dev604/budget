// ═══════════════════════════════════════
//  SOLDE PRÉVU DES COMPTES (30 / 60 / 90 jours)
//
//  Point de départ : solde de chaque compte aujourd'hui (getSoldeCompte). On y applique, jour après jour :
//   - les opérations déjà saisies avec une date future ;
//   - les occurrences à venir des opérations récurrentes (revenus, dépenses, virements entre comptes),
//     sauf celles déjà générées dans le Budget (même _recId et même mois) ;
//   - les virements d'épargne programmés (compte → livret) ;
//   - les mensualités des crédits prélevées automatiquement (js/passifs.js, p.compteId) ;
//   - en option, les dépenses courantes non récurrentes, estimées par la moyenne des 3 derniers mois
//     complets de chaque compte et étalées uniformément (sinon le solde prévu ne baisserait qu'aux
//     prélèvements fixes, ce qui l'embellit).
//  Aucune autre hypothèse : pas de revenus variables, pas d'inflation.
// ═══════════════════════════════════════
let prevHorizon = 30;
const prevAvecVariables = () => !(state.settings && state.settings.prevVariables===false);

// Mouvements futurs datés, par compte : [{date, compteId, delta, label}]
function getMouvementsFuturs(fin) {
  const debut = today(), out = [];
  const ajouter = (date, compteId, delta, label) => { if (compteId && date>debut && date<=fin) out.push({date, compteId, delta, label}); };
  // 1. Opérations déjà saisies dans le futur
  (state.budget||[]).forEach(b=>{
    if (!(b.date>debut && b.date<=fin)) return;
    if (b.type==='revenu') ajouter(b.date, b.compteId, b.montant, b.label);
    else ajouter(b.date, b.compteId, -b.montant, b.label);
    if (b.type==='virement' && b.compteDestId) ajouter(b.date, b.compteDestId, b.montant, b.label);
  });
  // 2. Récurrents non encore générés
  const mois = [debut.slice(0,7)];
  while (mois[mois.length-1] < fin.slice(0,7)) mois.push(nextYm(mois[mois.length-1]));
  getRecurrents().forEach(r=>{
    if (!r.fromYear || !r.fromMonth || !(r.montant>0)) return;
    const depart = `${r.fromYear}-${pad2(r.fromMonth)}`, arret = (r.toYear && r.toMonth) ? `${r.toYear}-${pad2(r.toMonth)}` : null;
    mois.forEach(ym=>{
      if (ym<depart || (arret && ym>arret)) return;
      const date = dateEcheance(ym, r.jour);
      if (date<=debut || date>fin) return;
      if ((state.budget||[]).some(b=>b._recId===r.id && b._ym===ym)) return;
      const type = r.type||'revenu';
      if (type==='revenu') ajouter(date, r.compteId, r.montant, r.label);
      else ajouter(date, r.compteId, -r.montant, r.label);
      if (type==='virement' && r.compteDestId) ajouter(date, r.compteDestId, r.montant, r.label);
    });
  });
  // 3. Épargne programmée (débite le compte source)
  epargneCibles().filter(a=>a.mensuel>0 && compteExiste(a.compteSourceId)).forEach(a=>{
    let ym = a.lastVersementYm ? nextYm(a.lastVersementYm) : debut.slice(0,7);
    for (let i=0; i<6 && ym<=fin.slice(0,7); i++, ym=nextYm(ym)) {
      const date = dateEcheance(ym, a.jourVersement);
      if ((state.budget||[]).some(b=>b._versementActif===a.id && b._ym===ym)) continue;
      ajouter(date, a.compteSourceId, -a.mensuel, `Versement ${a.label}`);
    }
  });
  // 4. Versements programmés sur une assurance-vie
  assvVersementsFuturs(fin).forEach(v=>ajouter(v.date, v.compteId, -v.montant, v.label));
  // 5. Crédits prélevés automatiquement : prochaines échéances, tant que le capital n'est pas remboursé.
  (state.passifs||[]).filter(p=>p.compteId && p.mensualite>0 && p.crd>0 && compteExiste(p.compteId)).forEach(p=>{
    const ech = creditEcheancier(p);
    (ech ? ech.mois : []).slice(0, 6).forEach(m=>{
      if ((state.budget||[]).some(b=>b._creditId===p.id && b._ym===m.ym)) return;
      ajouter(dateEcheance(m.ym, p.jour||1), p.compteId, -(m.capital + m.interet + (p.assurance||0)), `Échéance ${p.label}`);
    });
  });
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}

// Dépenses courantes (hors récurrents et virements) : moyenne mensuelle des 3 derniers mois complets.
function depensesVariablesMensuelles(compteId) {
  const ymCourant = today().slice(0,7), m1 = prevYm(ymCourant), m3 = prevYm(prevYm(m1));
  const total = (state.budget||[]).map(vueAnalyse).filter(b=>b.compteId===compteId && b.type==='depense' && !b._recId && !b._creditId && b.date
    && b.date.slice(0,7)>=m3 && b.date.slice(0,7)<=m1).reduce((s,b)=>s+b.montant, 0);
  return total/3;
}

// Prévision par compte : {compte, depart, fin, min, minDate, decouvertDate, points:[{date, solde}]}
function getPrevisionComptes(n=prevHorizon) {
  const debut = today(), fin = addDaysIso(debut, n);
  const mvts = getMouvementsFuturs(fin);
  const variables = prevAvecVariables();
  return (state.comptes||[]).map(c=>{
    const depart = getSoldeCompte(c.id);
    const parJour = variables ? depensesVariablesMensuelles(c.id)*12/365 : 0;
    const miens = mvts.filter(m=>m.compteId===c.id);
    let solde = depart, min = depart, minDate = debut, decouvertDate = depart<0 ? debut : null, k = 0;
    const points = [{date:debut, solde:depart}];
    for (let j=1; j<=n; j++) {
      const date = addDaysIso(debut, j);
      solde -= parJour;
      while (k<miens.length && miens[k].date<=date) solde += miens[k++].delta;
      solde = centimes(solde); // un résidu de 1e-12 ne doit pas déclencher d'alerte de découvert
      points.push({date, solde});
      if (solde<min) { min = solde; minDate = date; }
      if (solde<0 && !decouvertDate) decouvertDate = date;
    }
    return {compte:c, depart, fin:solde, min, minDate, decouvertDate, parJour, mouvements:miens, points};
  });
}

// Alertes pour Synthèse › Points à surveiller (horizon 30 jours, comptes du budget).
function getAlertesDecouvert() {
  try {
    return getPrevisionComptes(30).filter(p=>p.decouvertDate && p.depart>=0 && compteDansBudget(p.compte.id))
      .map(p=>`Découvert prévu sur <strong>${esc(p.compte.label)}</strong> vers le ${esc(fmtDateFr(p.decouvertDate))} (point bas ${fmt(p.min,0)} le ${esc(fmtDateFr(p.minDate))}), d'après les opérations programmées.`);
  } catch (e) { console.error('Prévision des soldes :', e); return []; }
}

let chartPrevision = null;
function setPrevHorizon(n) { prevHorizon = n; renderPrevision(); }
function togglePrevVariables(on) {
  if (!state.settings) state.settings = {};
  state.settings.prevVariables = !!on;
  renderAll();
}
function renderPrevision() {
  const wrap = document.getElementById('prevChartWrap');
  if (!wrap) return;
  document.querySelectorAll('.prev-horizon-btn').forEach(b=>b.classList.toggle('active', +b.dataset.h===prevHorizon));
  const cb = document.getElementById('prevVariables');
  if (cb) cb.checked = prevAvecVariables();
  const prev = getPrevisionComptes(prevHorizon).filter(p=>p.depart!==0 || p.mouvements.length || p.parJour>0);
  const liste = document.getElementById('prevList');
  if (chartPrevision) { chartPrevision.destroy(); chartPrevision = null; }
  if (!prev.length) {
    wrap.style.display = 'none';
    liste.innerHTML = '<p class="form-hint">Ajoutez un compte courant pour voir son solde prévu.</p>';
    return;
  }
  wrap.style.display = 'block';
  const palette = [cssVar('--gold','#5b8def'),'#22c55e','#f59e0b','#8b7cf6','#06b6d4','#ec4899','#84cc16','#14b8a6'];
  const cText3 = cssVar('--text3','#8b93a8'), cRed = cssVar('--red','#ef4444');
  const mono = {family:'DM Mono', size:10};
  const ts = d => new Date(d+'T00:00:00').getTime();
  const dateFr = v => new Date(v).toLocaleDateString('fr-FR',{day:'2-digit',month:'short'});
  const ctx = document.getElementById('chartPrevision');
  const tousNeg = prev.some(p=>p.min<0);
  chartPrevision = new Chart(ctx.getContext('2d'), {
    type:'line',
    data:{datasets: prev.map((p,i)=>({label:p.compte.label, data:p.points.map(x=>({x:ts(x.date), y:Math.round(x.solde*100)/100})),
      borderColor:palette[i%palette.length], backgroundColor:palette[i%palette.length], borderWidth:2, pointRadius:0, pointHoverRadius:4, tension:0, stepped:p.parJour>0?false:'before'}))},
    options:{responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
      plugins:{legend:{display:prev.length>1, labels:{color:cText3, font:mono, boxWidth:10}},
        tooltip:{callbacks:{title:items=>items.length?dateFr(items[0].parsed.x):'', label:c=>` ${c.dataset.label} : ${fmt(c.parsed.y)}`}}},
      scales:{
        x:{type:'linear', min:ts(today()), max:ts(addDaysIso(today(), prevHorizon)), grid:{color:'rgba(127,127,127,.08)'},
          ticks:{color:cText3, font:mono, maxTicksLimit:7, callback:v=>dateFr(v)}},
        y:{grid:{color:c=>c.tick && c.tick.value===0 ? cRed : 'rgba(127,127,127,.08)', lineWidth:c=>c.tick && c.tick.value===0 ? 1.5 : 1},
          ticks:{color:cText3, font:mono, callback:v=>fmt(v,0)}, ...(tousNeg?{}:{suggestedMin:0})}
      }}
  });
  liste.innerHTML = prev.map((p,i)=>{
    const delta = p.fin-p.depart;
    return `<div class="mini-stat" style="border-left:3px solid ${palette[i%palette.length]}">
      <div class="mini-stat-label">${esc(p.compte.label)}</div>
      <div class="mini-stat-val" style="color:${p.fin<0?'var(--red)':'var(--text)'}">${fmt(p.fin,0)} <span style="font-size:11px;color:${delta>=0?'var(--green)':'var(--red)'}">${delta>=0?'+':'−'}${fmt(Math.abs(delta),0)}</span></div>
      <div class="mini-stat-sub">Aujourd'hui ${fmt(p.depart,0)} · point bas ${fmt(p.min,0)} le ${fmtDateFr(p.minDate)}</div>
      ${p.decouvertDate ? `<div class="mini-stat-sub" style="color:var(--red)">${ic('alert-circle')} Découvert dès le ${fmtDateFr(p.decouvertDate)}</div>` : ''}
      <div class="mini-stat-sub">${p.mouvements.length} opération${p.mouvements.length>1?'s':''} programmée${p.mouvements.length>1?'s':''}${p.parJour>0?` · dépenses courantes ≈ ${fmt(p.parJour*30.44,0)}/mois`:''}</div>
    </div>`;
  }).join('');
}
