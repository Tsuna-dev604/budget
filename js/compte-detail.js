// ═══════════════════════════════════════
//  DÉTAIL D'UN COMPTE — évolution du solde ou de la valeur, mouvement par mouvement
//
//  Ouvert depuis la barre latérale (clic sur un compte ou un livret), les cartes de Liquidités et les
//  lignes d'actifs du Patrimoine.
//    - Compte courant : solde reconstruit EXACTEMENT à partir des opérations du Budget (revenus, dépenses,
//      virements sortants et reçus), comme getSoldeCompte() ; une marche par jour d'opération.
//    - Livret, assurance-vie, bien… (actif) : points d'historique enregistrés à chaque virement programmé,
//      versement, retrait ou réévaluation (state.priceHistory, recordPrice) ; une marche par mouvement.
//  Courbe en escalier : la valeur reste stable entre deux mouvements. Rien n'est extrapolé.
// ═══════════════════════════════════════
let chartCompteDetail = null;
let compteDetailCible = null;   // {kind, id}
let compteDetailPeriode = 'tout';
const CD_PERIODES = [{key:'3m', label:'3 mois', mois:3}, {key:'6m', label:'6 mois', mois:6}, {key:'1a', label:'1 an', mois:12}, {key:'tout', label:'Tout', mois:null}];
const veille = iso => { const d = new Date(iso+'T00:00:00'); d.setDate(d.getDate()-1); return toLocalISO(d); };

// Série d'un compte courant : [{date, valeur}] + mouvements [{date, label, delta, apres, detail}]
function serieCompteCourant(id) {
  const c = state.comptes.find(x=>x.id===id);
  if (!c) return null;
  const t0 = today();
  const ops = state.budget.filter(b=>(b.compteId===id || (b.type==='virement' && b.compteDestId===id)) && b.date<=t0)
    .sort((a,b)=>a.date.localeCompare(b.date));
  const delta = b => b.compteId===id ? (b.type==='revenu' ? b.montant : -b.montant) : b.montant;
  let solde = c.soldeInitial||0;
  const points = [{date: ops.length ? veille(ops[0].date) : t0, valeur: solde}];
  const mouvements = [];
  ops.forEach(b=>{
    const d = delta(b);
    solde += d;
    const detail = b.type==='virement'
      ? (b.compteId===id ? (pocheDst(b) ? `Virement vers ${pocheLabel(pocheDst(b))}` : 'Virement d\'épargne') : (pocheSrc(b) ? `Virement depuis ${pocheLabel(pocheSrc(b))}` : 'Virement reçu'))
      : (b.categ || (b.type==='revenu' ? 'Revenu' : 'Dépense'));
    mouvements.push({date:b.date, label:b.label, detail, delta:d, apres:solde});
    const last = points[points.length-1];
    if (last.date===b.date) last.valeur = solde; else points.push({date:b.date, valeur:solde});
  });
  if (points[points.length-1].date < t0) points.push({date:t0, valeur:solde});
  return {titre:c.label, sous:[c.banque, compteHorsBudget(c)?'hors budget':''].filter(Boolean).join(' · ') || 'Compte courant',
    actuel:solde, points, mouvements, page:'compte'};
}

// Série d'un actif (livret, assurance-vie, PEL, bien physique…) à partir de son historique de valeurs.
function serieActif(id) {
  const a = state.actifs.find(x=>x.id===id);
  if (!a) return null;
  const t0 = today();
  const hist = (state.priceHistory||[]).filter(p=>p.id===id && p.date<=t0).sort((x,y)=>x.date.localeCompare(y.date));
  const points = hist.map(p=>({date:p.date, valeur:p.valeur}));
  if (!points.length || points[points.length-1].valeur !== (a.valeur||0) || points[points.length-1].date < t0) {
    if (points.length && points[points.length-1].date===t0) points[points.length-1].valeur = a.valeur||0;
    else points.push({date:t0, valeur:a.valeur||0});
  }
  const virements = state.budget.filter(b=>b._versementActif===id || (b.type==='virement' && (b.actifDestId===id || b.actifSrcId===id)));
  const mouvements = [];
  for (let i=1; i<points.length; i++) {
    const d = points[i].valeur - points[i-1].valeur;
    if (Math.abs(d) < 0.005) continue;
    const vir = virements.find(b=>b.date===points[i].date);
    const label = vir ? (vir.actifSrcId===id ? `Virement vers ${pocheLabel(pocheDst(vir))}` : `Virement depuis ${vir._versementActif ? compteLabel(vir.compteId) : pocheLabel(pocheSrc(vir))}`)
      : (a.mensuel>0 && a.dernierVersementDate===points[i].date) ? 'Virement programmé'
      : d>0 ? 'Versement ou hausse de valeur' : 'Retrait ou baisse de valeur';
    mouvements.push({date:points[i].date, label, detail:'', delta:d, apres:points[i].valeur});
  }
  const CAT = {liquide:'Épargne disponible', semiliquide:'Épargne / placement', immobilier:'Immobilier', physique:'Bien physique'};
  return {titre:a.label, sous:CAT[a.category]||'Actif', actuel:a.valeur||0, points, mouvements, page:'actif',
    note: hist.length<2 ? 'L\'historique se complète à chaque virement, versement, retrait ou réévaluation.' : ''};
}

function openCompteDetail(kind, id) {
  const serie = kind==='compte' ? serieCompteCourant(id) : serieActif(id);
  if (!serie) return;
  compteDetailCible = {kind, id};
  closeSidebarMobile();
  openModal('modalCompteDetail'); // d'abord visible : Chart.js mesure son canevas à la création
  renderCompteDetail();
}
function selectCompteDetailPeriode(key) {
  compteDetailPeriode = key;
  renderCompteDetail();
}
function ouvrirPageCompteDetail() {
  if (!compteDetailCible) return;
  closeModal('modalCompteDetail');
  goToSidebarAccount(compteDetailCible.kind, compteDetailCible.id);
}

function renderCompteDetail() {
  if (!compteDetailCible) return;
  const {kind, id} = compteDetailCible;
  const s = kind==='compte' ? serieCompteCourant(id) : serieActif(id);
  if (!s) { closeModal('modalCompteDetail'); return; }
  document.getElementById('cdTitle').textContent = s.titre;
  document.getElementById('cdSub').textContent = s.sous;
  document.getElementById('cdPeriodes').innerHTML = CD_PERIODES.map(p=>
    `<button type="button" class="month-tab${p.key===compteDetailPeriode?' active':''}" data-onclick="selectCompteDetailPeriode('${p.key}')">${p.label}</button>`).join('');

  // Période : on part de la valeur en vigueur au début de la période, pour que la courbe démarre au bord.
  const def = CD_PERIODES.find(p=>p.key===compteDetailPeriode);
  const debut = def.mois ? addMonths(today(), -def.mois) : null;
  let pts = s.points;
  if (debut && pts[0].date < debut) {
    const avant = pts.filter(p=>p.date<=debut).pop();
    pts = [{date:debut, valeur:avant.valeur}, ...pts.filter(p=>p.date>debut)];
  }
  const mvts = s.mouvements.filter(m=>!debut || m.date>debut);
  const v0 = pts[0].valeur, v1 = s.actuel;
  const variation = v1 - v0;
  const min = Math.min(...pts.map(p=>p.valeur)), max = Math.max(...pts.map(p=>p.valeur));
  const stat = (label, val, color) => `<div class="mini-stat"><div class="mini-stat-label">${label}</div><div class="mini-stat-val" style="color:${color}">${val}</div></div>`;
  document.getElementById('cdStats').innerHTML = [
    stat(kind==='compte'?'Solde actuel':'Valeur actuelle', fmt(v1), 'var(--text)'),
    stat('Variation sur la période', `${variation>=0?'+':''}${fmt(variation)}${v0?` · ${variation>=0?'+':''}${fmtPct(variation/Math.abs(v0)*100,1)}`:''}`, variation>=0?'var(--green)':'var(--red)'),
    stat('Plus bas · plus haut', `${fmt(min,0)} · ${fmt(max,0)}`, 'var(--text2)'),
    stat('Mouvements', String(mvts.length), 'var(--text2)'),
  ].join('');

  const ts = iso => new Date(iso+'T00:00:00').getTime();
  const dateFr = v => new Date(v).toLocaleDateString('fr-FR',{day:'2-digit',month:'short',year:'2-digit'});
  const cText3 = cssVar('--text3','#8b93a8'), cAccent = cssVar('--gold','#5b8def');
  const mono = {family:'DM Mono', size:10};
  if (chartCompteDetail) { chartCompteDetail.destroy(); chartCompteDetail = null; }
  const wrap = document.getElementById('cdChartWrap'), empty = document.getElementById('cdEmpty');
  const plat = pts.length < 2;
  wrap.style.display = plat ? 'none' : 'block';
  empty.style.display = plat ? 'block' : 'none';
  if (!plat) {
    chartCompteDetail = new Chart(document.getElementById('chartCompteDetail').getContext('2d'), {
      type:'line',
      data:{datasets:[{label:s.titre, data:pts.map(p=>({x:ts(p.date), y:Math.round(p.valeur*100)/100})), stepped:'before',
        borderColor:cAccent, backgroundColor:`color-mix(in srgb, ${cAccent} 12%, transparent)`, fill:'origin', borderWidth:2,
        pointRadius:pts.length<60?2.5:0, pointHoverRadius:4}]},
      options:{responsive:true, maintainAspectRatio:false, interaction:{mode:'nearest', intersect:false, axis:'x'},
        plugins:{legend:{display:false}, tooltip:{callbacks:{title:items=>items.length?dateFr(items[0].parsed.x):'', label:ctx=>` ${fmt(ctx.parsed.y)}`}}},
        scales:{
          x:{type:'linear', min:ts(pts[0].date), max:ts(pts[pts.length-1].date), grid:{color:'rgba(127,127,127,.08)'},
            ticks:{color:cText3, font:mono, maxTicksLimit:7, callback:v=>dateFr(v), includeBounds:true}},
          y:{grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:mono, callback:v=>fmt(v,0)}}
        }}
    });
  }
  document.getElementById('cdNote').textContent = s.note || '';
  const liste = mvts.slice().reverse().slice(0, 25);
  document.getElementById('cdMouvements').innerHTML = liste.length ? `<div class="table-wrap" style="max-height:300px;overflow-y:auto"><table>
    <thead><tr><th>Date</th><th>Mouvement</th><th style="text-align:right">Montant</th><th style="text-align:right">${kind==='compte'?'Solde':'Valeur'} après</th></tr></thead>
    <tbody>${liste.map(m=>`<tr>
      <td style="white-space:nowrap">${esc(fmtDateFr(m.date))}</td>
      <td><div class="highlight" style="color:var(--text)">${esc(m.label)}</div>${m.detail?`<div class="form-hint" style="font-size:11px">${esc(m.detail)}</div>`:''}</td>
      <td class="${m.delta>=0?'green':'red'}" style="text-align:right;white-space:nowrap">${m.delta>=0?'+':'−'}${fmt(Math.abs(m.delta))}</td>
      <td style="text-align:right;white-space:nowrap;font-family:var(--font-mono)">${fmt(m.apres)}</td>
    </tr>`).join('')}</tbody></table></div>${mvts.length>25?`<p class="form-hint" style="margin-top:6px">${mvts.length-25} mouvement(s) plus ancien(s) sur la période.</p>`:''}`
    : '<p class="form-hint">Aucun mouvement sur la période.</p>';
}
