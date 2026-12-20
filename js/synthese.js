// ═══════════════════════════════════════
//  SYNTHÈSE — cockpit patrimonial (Phase 2)
//  5 KPI essentiels → évolution du patrimoine → où va/où est l'argent →
//  flux du mois → points à surveiller. Rien d'autre : cf. §24/§39.
// ═══════════════════════════════════════
let chartAlloc = null;
let chartPatrimoineEvol = null;
let synthesePeriod = '1a'; // '1m','3m','6m','1a','3a','5a','tout'
// passifs : null = automatique (affiché seulement si une dette existe ou a existé), sinon choix de l'utilisateur.
let syntheseSeries = { net:true, actifs:true, passifs:null };
const serieDettesAuto = () => getTotalPassifs() > 0 || (state.patrimoineHistory||[]).some(p=>(p.passifs||0) > 0);
const serieVisible = key => syntheseSeries[key]===null ? serieDettesAuto() : syntheseSeries[key];
let syntheseDepPeriode = 'mois'; // 'mois' | 'trimestre' | 'annee'

function renderSynthese() {
  document.getElementById('lastUpdated').textContent = 'Dernière mise à jour : '+new Date().toLocaleString('fr-FR');
  renderSyntheseKpis();
  renderPatrimoineChart();
  renderAllocationWidget();
  renderDepensesWidget();
  renderFluxMois();
  renderPointsSurveiller();
}

// ── Ligne 1 : 5 KPI essentiels ──
function renderSyntheseKpis() {
  const net = getPatrimoineNet();
  const dette = getTotalPassifs();
  const liq = getLiquidity();
  const epMois = getEpargneMoisCourant();
  const var12 = getVariationPatrimoine(12);
  const var1 = getVariationPatrimoine(1);

  const brut = vuePatrimoine()==='brut';
  document.getElementById('kpi-net').textContent = fmt(brut ? getPatrimoineBrut() : net);
  const titre = document.getElementById('kpi-net-title');
  if (titre) titre.textContent = brut ? 'Patrimoine brut' : 'Patrimoine net';
  document.querySelectorAll('[data-action="vuePatrimoine"]').forEach(b=>{
    const actif = b.dataset.v===(brut ? 'brut' : 'net');
    b.classList.toggle('active', actif); b.setAttribute('aria-pressed', String(actif));
  });
  const subNet = document.getElementById('kpi-net-sub');
  if (subNet) {
    subNet.textContent = brut
      ? (dette>0 ? `net ${fmt(net)} · dettes ${fmt(dette)}` : 'Aucune dette : brut = net')
      : var1 ? `${var1.delta>=0?'+':''}${fmt(var1.delta)} sur le mois` : 'Historique en cours de constitution';
  }

  const var12El = document.getElementById('kpi-var12');
  if (var12) {
    var12El.textContent = (var12.delta>=0?'+':'')+fmt(var12.delta);
    var12El.className = 'card-value '+(var12.delta>=0?'green':'red');
  } else {
    var12El.textContent = '—';
    var12El.className = 'card-value';
  }
  const var12Sub = document.getElementById('kpi-var12-sub');
  if (var12Sub) var12Sub.textContent = var12 && var12.pct!==null ? `${var12.pct>=0?'+':''}${fmtPct(var12.pct,1)} sur 12 mois` : 'Pas assez d\'historique';

  const epEl = document.getElementById('kpi-epargne');
  epEl.textContent = fmt(epMois.solde);
  epEl.className = 'card-value '+(epMois.solde>=0?'green':'red');

  document.getElementById('kpi-liquid2').textContent = fmt(liq.liquid);
  const liqSub = document.getElementById('kpi-liquid2-sub');
  if (liqSub) liqSub.textContent = liq.exclu>0 ? `Comptes et livrets, ${texteHorsDispo()}` : 'Livrets, cash, comptes';
  document.getElementById('kpi-dette').textContent = fmt(dette);
}

// ── Ligne 2 : graphique d'évolution du patrimoine ──
function selectPeriode(key) {
  synthesePeriod = key;
  document.querySelectorAll('.periode-btn').forEach(b=>b.classList.toggle('active', b.dataset.periode===key));
  renderPatrimoineChart();
}
function toggleSerie(key) {
  syntheseSeries[key] = !serieVisible(key);
  renderPatrimoineChart();
}
function renderPatrimoineChart() {
  const wrap = document.getElementById('patrimoineChartWrap');
  const empty = document.getElementById('patrimoineChartEmpty');
  const hist = state.patrimoineHistory || [];

  if (hist.length < 2) {
    wrap.style.display = 'none';
    empty.style.display = 'block';
    return;
  }
  wrap.style.display = 'block';
  empty.style.display = 'none';

  const periodeDef = PERIODES.find(p=>p.key===synthesePeriod) || PERIODES[3];
  const cutoff = periodeDef.mois ? addMonths(today(), -periodeDef.mois) : null;
  const points = cutoff ? hist.filter(p=>p.date>=cutoff) : hist;
  // Période trop courte (moins de 2 instantanés) : on montre les 2 derniers points connus.
  const displayPoints = points.length>=2 ? points : hist.slice(-2);

  // Axe X en temps réel (millisecondes) : les instantanés ne sont enregistrés que les jours d'utilisation,
  // un axe par catégories donnait la même largeur à 1 jour et à 3 mois d'écart.
  const ts = iso => new Date(iso+'T00:00:00').getTime();
  const dateFr = v => new Date(v).toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'2-digit'});
  const serie = champ => displayPoints.map(p=>({x:ts(p.date), y:p[champ]}));
  const styleColor = getComputedStyle(document.documentElement);
  const cGold = styleColor.getPropertyValue('--gold').trim() || '#5b8def';
  const cGreen = styleColor.getPropertyValue('--green').trim() || '#22c55e';
  const cRed = styleColor.getPropertyValue('--red').trim() || '#ef4444';
  const cText3 = styleColor.getPropertyValue('--text3').trim() || '#8a8680';

  // Cases à cocher alignées sur ce qui est réellement affiché (la série « dettes » est automatique par défaut).
  ['net','actifs','passifs'].forEach(k=>{ const cb = document.getElementById('serieToggle-'+k); if (cb) cb.checked = serieVisible(k); });
  const datasets = [];
  if (serieVisible('net')) datasets.push({label:'Patrimoine net', data:serie('net'), borderColor:cGold, backgroundColor:'transparent', tension:.3, borderWidth:2.5, pointRadius:2});
  if (serieVisible('actifs')) datasets.push({label:'Patrimoine brut (actifs)', data:serie('actifs'), borderColor:cGreen, backgroundColor:'transparent', tension:.3, borderWidth:1.5, borderDash:[4,3], pointRadius:0});
  if (serieVisible('passifs')) datasets.push({label:'Total dettes', data:serie('passifs'), borderColor:cRed, backgroundColor:'transparent', tension:.3, borderWidth:1.5, borderDash:[4,3], pointRadius:0});

  if (chartPatrimoineEvol) { chartPatrimoineEvol.destroy(); chartPatrimoineEvol=null; }
  chartPatrimoineEvol = new Chart(document.getElementById('chartPatrimoineEvol').getContext('2d'), {
    type:'line',
    data:{datasets},
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{ legend:{display:false}, tooltip:{callbacks:{
        title:items=>items.length ? dateFr(items[0].parsed.x) : '',
        label:ctx=>` ${ctx.dataset.label}: ${fmt(ctx.parsed.y)}`}} },
      scales:{
        // Bornes = premier et dernier point : la courbe part du bord gauche, sans marge vide arrondie par Chart.js.
        x:{type:'linear', min:ts(displayPoints[0].date), max:ts(displayPoints[displayPoints.length-1].date), offset:false,
          grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:{family:'DM Mono',size:10}, maxTicksLimit:8, callback:v=>dateFr(v), includeBounds:true}},
        y:{grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:{family:'DM Mono',size:10}, callback:v=>fmt(v,0)}}
      }
    }
  });
}

// ── Ligne 3 : où est mon argent (allocation factuelle, sans score) ──
function renderAllocationWidget() {
  // Les biens physiques sont exclus de cette vue (« argent en banque ») et affichés dans leur propre carte.
  const {groups: allGroups} = getAllocationClasses();
  const {physique, ...groups} = allGroups;
  const total = Object.values(groups).reduce((a,v)=>a+v,0);
  const pea = getTotalPeaPortefeuille();
  const CAT_LABELS = {liquide:'Liquidités',semiliquide:'Financier (PEA/CTO, AV…)',immobilier:'Immobilier'};
  const CAT_COLORS = {liquide:'#22c55e',semiliquide:cssVar('--gold','#5b8def'),immobilier:'#f59e0b'}; // immobilier : ambre, distinct du bleu financier
  const labels=[], vals=[], bgs=[], notes=[];
  Object.entries(groups).forEach(([k,v])=>{
    if (v>0) {
      labels.push(CAT_LABELS[k]); vals.push(v); bgs.push(CAT_COLORS[k]);
      const av = k==='semiliquide' ? getTotalAssuranceVie() : 0;
      notes.push(k==='semiliquide' ? [pea>0 ? `PEA/CTO : ${fmt(pea)}` : '', av>0 ? `assurance-vie : ${fmt(av)}` : ''].filter(Boolean).join(' · ').replace(/^(.)/, 'dont $1') : '');
    }
  });
  renderPhysiquesWidget(physique);

  if (chartAlloc) { chartAlloc.destroy(); chartAlloc=null; }
  if (vals.length>0) {
    chartAlloc = new Chart(document.getElementById('chartAlloc').getContext('2d'), {
      type:'doughnut',
      data:{labels, datasets:[{data:vals, backgroundColor:bgs, borderWidth:0}]},
      options:{responsive:true, maintainAspectRatio:false, plugins:{legend:{display:false}, tooltip:{callbacks:{label:ctx=>` ${ctx.label}: ${fmt(ctx.raw)} (${fmtPct(ctx.raw/total*100,0)})`}}}, cutout:'68%'}
    });
  }
  document.getElementById('allocList').innerHTML = labels.map((l,i)=>`
    <div class="alloc-row">
      <div><span class="alloc-dot" style="background:${bgs[i]}"></span>${l}${notes[i]?`<div style="font-family:var(--font-mono);font-size:10px;color:var(--text3);margin:2px 0 0 18px">${notes[i]}</div>`:''}</div>
      <div style="font-family:var(--font-mono);font-size:12px">${fmtPct(total>0?vals[i]/total*100:0,0)} <span style="color:var(--text3);margin-left:8px">${fmt(vals[i])}</span></div>
    </div>`).join('') || '<div style="color:var(--text3);font-size:13px">Aucun actif enregistré</div>';
}

// Carte séparée : biens physiques (montres, art, voitures…), non comptés dans « Où est mon argent ? ».
function renderPhysiquesWidget(totalPhysique) {
  const el = document.getElementById('physiquesWidget');
  if (!el) return;
  const items = state.actifs.filter(a=>a.category==='physique').sort((a,b)=>(b.valeur||0)-(a.valeur||0));
  if (!items.length) {
    el.innerHTML = '<div style="color:var(--text3);font-size:13px">Aucun bien physique enregistré</div>';
    return;
  }
  el.innerHTML = `
    <div class="montant-moyen" style="font-size:24px;color:var(--purple);margin-bottom:8px">${fmt(totalPhysique)}</div>
    ${items.map(a=>`<div class="alloc-row">
      <div>${ic(SUBTYPE_ICONS[a.subtype]||'package')} ${esc(a.label)}</div>
      <div style="font-family:var(--font-mono);font-size:12px">${fmt(a.valeur||0)}</div>
    </div>`).join('')}`;
}

// ── Ligne 3 (suite) : où va mon argent (dépenses du mois/trimestre/année) ──
function selectDepPeriode(key) {
  syntheseDepPeriode = key;
  document.querySelectorAll('.dep-periode-btn').forEach(b=>b.classList.toggle('active', b.dataset.depPeriode===key));
  renderDepensesWidget();
}
function renderDepensesWidget() {
  // Mêmes bornes que le récapitulatif du Budget : mois calendaires complets, jamais une fenêtre glissante en jours.
  const nowYm = today().slice(0,7);
  let debutYm = nowYm;
  if (syntheseDepPeriode==='trimestre') debutYm = prevYm(prevYm(nowYm)); // mois en cours + 2 précédents
  else if (syntheseDepPeriode==='annee') debutYm = nowYm.slice(0,4)+'-01';
  const items = getBudgetOps().filter(b=>{ const m=b.date.slice(0,7); return m>=debutYm && m<=nowYm; });
  const lbl = document.getElementById('depensesPeriodeLabel');
  if (lbl) lbl.textContent = formatPeriodeMois(debutYm, nowYm);
  document.getElementById('depensesWidgetList').innerHTML = categBarListHtml(items, 'depense');
}

// ── Ligne 4 : flux du mois ──
function renderFluxMois() {
  const {rev, dep, solde} = getEpargneMoisCourant();
  const {cash, investi} = getCashInvestiSplit(solde);

  const step = (label, val, color) => `
    <div class="flux-step" style="text-align:center;flex:1">
      <div class="micro-label" style="color:var(--text3);margin-bottom:6px">${label}</div>
      <div class="montant-moyen" style="color:${color}">${fmt(val)}</div>
    </div>`;
  const arrow = `<div class="flux-arrow" aria-hidden="true">→</div>`;

  document.getElementById('fluxMoisWrap').innerHTML = `
    <div style="display:flex;align-items:center;flex-wrap:wrap;gap:4px;justify-content:center">
      ${step('Revenus', rev, 'var(--green)')}
      ${arrow}
      ${step('Dépenses', dep, 'var(--red)')}
      ${arrow}
      ${step('Épargne', solde, solde>=0?'var(--gold)':'var(--red)')}
    </div>
    <hr class="divider">
    <div style="display:flex;gap:16px;justify-content:center;flex-wrap:wrap">
      ${step('Cash conservé', cash, 'var(--text)')}
      ${step('Viré vers l\'épargne', investi, 'var(--blue)')}
    </div>
    `;
}

// ── Ligne 5 : points à surveiller (règles simples, explicables, max 5) ──
function renderPointsSurveiller() {
  const points = [];
  const net = getPatrimoineNet();
  const dette = getTotalPassifs();
  const {liquid} = getLiquidity();
  const depMens = getMoyenneDepensesMensuelles(3);
  const {groups, total} = getAllocationClasses();

  if (net < 0) {
    points.push({icon:ic('alert-circle','ic-danger'), text:'Le patrimoine net est actuellement négatif.'});
  }
  if (depMens>0) {
    const moisCouverts = liquid/depMens;
    if (moisCouverts < 3) {
      points.push({icon:ic('alert','ic-warn'), text:`Trésorerie limitée : environ ${moisCouverts.toFixed(1)} mois de dépenses couvertes par les liquidités disponibles.`});
    }
  }
  if (total>0 && dette>0) {
    const brut = getTotalActifs()+getTotalComptes();
    const ratioDette = brut>0 ? dette/brut*100 : 0;
    if (ratioDette > 50) points.push({icon:ic('alert','ic-warn'), text:`Les dettes représentent ${fmtPct(ratioDette,0)} du patrimoine brut.`});
  }
  if (total>0 && groups.immobilier/total > 0.70) {
    points.push({icon:ic('info','ic-info'), text:`L'immobilier représente ${fmtPct(groups.immobilier/total*100,0)} du patrimoine total — une part importante d'actifs peu liquides.`});
  }
  const epMois = getEpargneMoisCourant();
  const moyDepPrec = getMoyenneDepensesMensuelles(3, 1); // décalée d'un mois pour comparer au mois en cours
  if (moyDepPrec>0 && epMois.dep > moyDepPrec*1.3) {
    points.push({icon:ic('alert','ic-warn'), text:`Dépenses du mois en cours supérieures d'environ ${fmtPct((epMois.dep/moyDepPrec-1)*100,0)} à la moyenne des 3 derniers mois.`});
  }

  const nbCoh = nbPointsCoherence(); // js/coherence.js
  if (nbCoh) points.push({icon:ic('alert','ic-warn'), text:`${nbCoh} point${nbCoh>1?'s':''} de cohérence du patrimoine à vérifier (doublon possible ou argent crédité sans débit) : voir Patrimoine › Contrôle de cohérence.`});
  getPlafondsEnveloppes().forEach(l=>{ if (l.alerte) points.push({icon:ic('info','ic-info'), text:esc(l.alerte)}); }); // js/plafonds.js
  getAlertesDecouvert().forEach(a=>points.unshift({icon:ic('alert-circle','ic-danger'), text:a})); // js/prevision.js

  const final = points.slice(0,5);
  document.getElementById('pointsSurveillerList').innerHTML = final.length
    ? final.map(p=>`<div style="display:flex;gap:10px;align-items:flex-start;margin-bottom:10px"><span style="flex-shrink:0">${p.icon}</span><span style="color:var(--text2);font-size:13px;line-height:1.6">${p.text}</span></div>`).join('')
    : '<div style="color:var(--text3);font-size:13px">Aucun point particulier à signaler pour le moment.</div>';
}

// Moyenne des dépenses mensuelles sur les N derniers mois complets (hors mois en cours par défaut).
// offset=0 inclut le mois en cours dans la fenêtre ; offset=1 l'exclut (fenêtre glissée d'un mois).
function getMoyenneDepensesMensuelles(nbMois, offsetMois=1) {
  const now = new Date();
  let total = 0, count = 0;
  for (let i=offsetMois; i<offsetMois+nbMois; i++) {
    const d = new Date(now.getFullYear(), now.getMonth()-i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
    const dep = getBudgetOps().filter(b=>b.type==='depense'&&b.date.startsWith(ym)).reduce((s,b)=>s+b.montant,0);
    if (dep>0) { total += dep; count++; }
  }
  return count>0 ? total/count : 0;
}
