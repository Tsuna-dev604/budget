// ═══════════════════════════════════════
//  FLUX D'ARGENT (diagramme de Sankey, page Opérations)
//
//  Période et compte = filtres de la page (le type, la catégorie et la recherche sont ignorés :
//  le diagramme montre toujours l'ensemble). Comptes hors budget exclus, comme les totaux.
//    Colonne 1 : revenus par catégorie (+ « Pris sur l'épargne » si les dépenses dépassent les revenus)
//    Colonne 2 : total des ressources
//    Colonne 3 : Dépenses / Épargne
//    Colonne 4 : dépenses par catégorie ; épargne → « Placé » (virements vers livrets, assurance-vie…)
//                et « Conservé sur les comptes ».
//  Chaque nœud vaut exactement la somme de ses flux entrants et sortants : rien n'est créé ni perdu.
//  Dessin SVG maison (aucune dépendance), redessiné quand la largeur du bloc change.
// ═══════════════════════════════════════
let fluxTop = 8;
function getFluxPeriode() {
  const year = anneeFiltre(); // js/budget.js
  const prefixe = prefixePeriodeBudget(); // '' = toutes les années
  const compte = document.getElementById('filterBudgetCompte')?.value || 'all';
  const ops = state.budget.filter(b=>b.date && b.date.startsWith(prefixe)).filter(b=>{
    if (compte==='all' || compte==='budget') return compteDansBudget(b.compteId);
    if (compte==='none' || compte==='__none__') return !b.compteId;
    if (compte.startsWith('m:')) return compteDansBudget(b.compteId) && opDePersonne(b, compte.slice(2));
    return b.compteId===compte;
  }).map(vueAnalyse); // remboursements : en moins de la dépense remboursée
  const label = year===TOUTES_ANNEES ? libelleToutesAnnees(ops)
    : currentBudgetMonth==='all' ? `Année ${year}` : `${MOIS_LONG[+currentBudgetMonth]} ${year}`;
  return {ops, label};
}
function regrouper(ops, type, top) {
  const m = Object.create(null);
  ops.filter(b=>b.type===type).forEach(b=>{ const c = b.categ||CATEG_REPLI; m[c] = (m[c]||0)+b.montant; });
  const tri = Object.entries(m).filter(([,v])=>v>0.004).sort((a,b)=>b[1]-a[1]);
  if (tri.length <= top) return tri;
  const reste = tri.slice(top-1).reduce((s,[,v])=>s+v, 0);
  return [...tri.slice(0, top-1), [`Autres (${tri.length-top+1})`, reste]];
}
function getFluxDonnees() {
  const {ops, label} = getFluxPeriode();
  const revenus = regrouper(ops, 'revenu', 6), depenses = regrouper(ops, 'depense', fluxTop);
  const rev = revenus.reduce((s,[,v])=>s+v, 0), dep = depenses.reduce((s,[,v])=>s+v, 0);
  // Virements vers l'épargne (sans compte destination : livret, PEA…) ; les virements entre comptes courants
  // ne font que déplacer de l'argent et n'apparaissent pas.
  const place = ops.filter(b=>b.type==='virement' && !b.compteDestId && b.compteId).reduce((s,b)=>s+b.montant, 0);
  const epargne = Math.max(0, rev-dep), deficit = Math.max(0, dep-rev);
  const placeDansEpargne = Math.min(place, epargne);
  return {label, revenus, depenses, rev, dep, epargne, deficit, place, placeDansEpargne, conserve: epargne-placeDansEpargne};
}

function renderFlux() {
  const wrap = document.getElementById('fluxWrap');
  if (!wrap) return;
  const d = getFluxDonnees();
  document.getElementById('fluxLabel').textContent = d.label;
  document.querySelectorAll('.flux-top').forEach(b=>b.classList.toggle('active', +b.dataset.top===fluxTop));
  const kpi = document.getElementById('fluxKpis');
  const taux = d.rev>0 ? (d.rev-d.dep)/d.rev*100 : null;
  kpi.innerHTML = `
    <div class="flux-kpi"><span class="flux-dot" style="background:var(--green)"></span><span>Revenus</span><strong>${fmt(d.rev)}</strong></div>
    <div class="flux-kpi"><span class="flux-dot" style="background:var(--red)"></span><span>Dépenses</span><strong>${fmt(d.dep)}</strong>${d.rev>0?`<small>${fmtPct(d.dep/d.rev*100,0)} des revenus</small>`:''}</div>
    <div class="flux-kpi"><span class="flux-dot" style="background:var(--blue)"></span><span>${d.deficit>0?'Déficit':'Épargné'}</span><strong style="color:${d.deficit>0?'var(--red)':'var(--text)'}">${d.deficit>0?'−'+fmt(d.deficit):fmt(d.epargne)}</strong>${taux!==null?`<small>taux d'épargne ${fmtPct(taux,0)}</small>`:''}</div>`;
  if (d.rev<=0 && d.dep<=0) {
    wrap.innerHTML = `<div class="empty-state"><div class="empty-state-icon">${ic('bar-chart')}</div><div class="empty-state-text">Aucun revenu ni dépense sur la période.</div></div>`;
    return;
  }
  const W = Math.max(640, wrap.clientWidth || 900);
  wrap.innerHTML = fluxSvg(d, W);
}

function fluxSvg(d, W) {
  const padY = 10, nodeW = 14, gap = 8, LABEL_H = 32; // hauteur réservée à une étiquette (nom + montant)
  const nbMax = Math.max(d.revenus.length + 1, d.depenses.length + 2);
  const H = Math.max(400, nbMax*LABEL_H + 2*padY);
  const cGreen = cssVar('--green','#22c55e'), cRed = cssVar('--red','#ef4444'), cBlue = cssVar('--blue','#3b82f6'), cText = cssVar('--text','#e5e7eb'), cText3 = cssVar('--text3','#8b93a8');
  const cGold = cssVar('--gold','#5b8def');
  const total = Math.max(d.rev + d.deficit, 1e-9);           // ressources = revenus + prélèvement sur l'épargne
  const colX = [0, W*0.30, W*0.52, W-190];
  // Échelle commune : la plus haute colonne remplit la hauteur disponible.
  const nCol = [d.revenus.length + (d.deficit>0?1:0), 1, (d.dep>0?1:0)+(d.epargne>0?1:0), d.depenses.length + (d.placeDansEpargne>0?1:0) + (d.conserve>0.004?1:0)];
  const k = (H - 2*padY - gap*Math.max(0, Math.max(...nCol)-1)) / total;
  const nodes = [];
  const colonne = (x, items) => {
    const h = items.reduce((s,it)=>s+it.v*k, 0) + gap*(items.length-1);
    let y = padY + (H-2*padY-h)/2;
    items.forEach(it=>{ const n = {...it, x, y, h:Math.max(1, it.v*k), inY:0, outY:0}; nodes.push(n); y += it.v*k + gap; });
  };
  const src = d.revenus.map(([c,v])=>({id:'r:'+c, label:c, v, color:categColor(c)||cGreen}));
  if (d.deficit>0) src.push({id:'deficit', label:'Pris sur l\'épargne', v:d.deficit, color:cText3});
  colonne(colX[0], src);
  colonne(colX[1], [{id:'total', label:d.deficit>0?'Ressources':'Total des revenus', v:total, color:cGreen}]);
  const mid = [];
  if (d.dep>0) mid.push({id:'dep', label:'Dépenses', v:d.dep, color:cRed});
  if (d.epargne>0) mid.push({id:'ep', label:'Épargne', v:d.epargne, color:cBlue});
  colonne(colX[2], mid);
  const dst = d.depenses.map(([c,v])=>({id:'d:'+c, label:c, v, color:categColor(c)||cRed, parent:'dep'}));
  if (d.placeDansEpargne>0) dst.push({id:'place', label:'Placé (livrets, PEA…)', v:d.placeDansEpargne, color:cGold, parent:'ep'});
  if (d.conserve>0.004) dst.push({id:'conserve', label:'Conservé sur les comptes', v:d.conserve, color:cText3, parent:'ep'});
  colonne(colX[3], dst);
  const N = id => nodes.find(n=>n.id===id);
  const liens = [];
  const lien = (a, b, v, color) => { if (v<=0.004) return; const A = N(a), B = N(b); if (!A || !B) return;
    const h = v*k; liens.push({x0:A.x+nodeW, y0:A.y+A.outY+h/2, x1:B.x, y1:B.y+B.inY+h/2, h, color}); A.outY += h; B.inY += h; };
  src.forEach(s=>lien(s.id, 'total', s.v, s.color));
  mid.forEach(m=>lien('total', m.id, m.v, m.color));
  dst.forEach(t=>lien(t.parent, t.id, t.v, t.color));
  const pct = v => total>0 ? fmtPct(v/total*100, 0) : '';
  // Étiquettes des colonnes extérieures : centrées sur leur nœud, puis écartées pour ne jamais se chevaucher.
  const placer = col => {
    const ns = nodes.filter(n=>n.x===col).sort((a,b)=>a.y-b.y);
    ns.forEach((n,i)=>{ n.yLabel = Math.max(n.y+n.h/2, i ? ns[i-1].yLabel+LABEL_H : padY+LABEL_H/2); });
    for (let i=ns.length-1; i>=0; i--) {
      const max = i===ns.length-1 ? H-padY-LABEL_H/2 : ns[i+1].yLabel-LABEL_H;
      if (ns[i].yLabel > max) ns[i].yLabel = max;
    }
  };
  placer(colX[0]); placer(colX[3]);
  const path = l => { const cx = (l.x0+l.x1)/2; return `M${l.x0},${l.y0} C${cx},${l.y0} ${cx},${l.y1} ${l.x1},${l.y1}`; };
  const txt = (n, cote) => {
    const xT = cote==='droite' ? n.x+nodeW+8 : n.x-8, anchor = cote==='droite' ? 'start' : 'end';
    const yC = n.yLabel!==undefined ? n.yLabel : n.y+n.h/2, court = n.label.length>26 ? n.label.slice(0,25)+'…' : n.label;
    return `<text x="${xT}" y="${yC-2}" text-anchor="${anchor}" fill="${cText}" font-size="12" font-weight="600"><title>${esc(n.label)} : ${esc(fmt(n.v))}</title>${esc(court)}</text>
      <text x="${xT}" y="${yC+12}" text-anchor="${anchor}" fill="${cText3}" font-size="11" font-family="DM Mono, monospace">${esc(fmt(n.v,0))} <tspan opacity=".75">(${pct(n.v)})</tspan></text>`;
  };
  return `<svg class="flux-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Flux d'argent de la période">
    <g fill="none">${liens.map(l=>`<path d="${path(l)}" stroke="${l.color}" stroke-opacity=".28" stroke-width="${Math.max(1,l.h)}"><title>${esc(fmt(l.h/k))}</title></path>`).join('')}</g>
    ${nodes.map(n=>`<rect x="${n.x}" y="${n.y}" width="${nodeW}" height="${n.h}" rx="3" fill="${n.color}"><title>${esc(n.label)} : ${esc(fmt(n.v))}</title></rect>`).join('')}
    ${nodes.map(n=>{
      if (n.x===colX[0]) return txt(n, 'droite');
      if (n.x===colX[3]) return txt(n, 'droite');
      // Colonnes centrales : étiquette sur fond, au centre du nœud
      const yC = n.y+n.h/2, w = Math.max(n.label.length, fmt(n.v,0).length)*7+16;
      return `<g><rect x="${n.x+nodeW/2-w/2}" y="${yC-19}" width="${w}" height="36" rx="6" fill="var(--bg2)" opacity=".92"/>
        <text x="${n.x+nodeW/2}" y="${yC-3}" text-anchor="middle" fill="${cText}" font-size="12" font-weight="600">${esc(n.label)}</text>
        <text x="${n.x+nodeW/2}" y="${yC+11}" text-anchor="middle" fill="${cText3}" font-size="11" font-family="DM Mono, monospace">${esc(fmt(n.v,0))}</text></g>`;
    }).join('')}
  </svg>`;
}
function setFluxTop(n) { fluxTop = n; renderFlux(); }
// Redessin à la largeur du bloc (redimensionnement de la fenêtre ou du bloc).
if (typeof ResizeObserver!=='undefined') {
  let largeur = 0, timer = null;
  const obs = new ResizeObserver(entries=>{
    const w = Math.round(entries[0].contentRect.width);
    if (Math.abs(w-largeur) < 8) return;
    largeur = w; clearTimeout(timer); timer = setTimeout(renderFlux, 120);
  });
  document.addEventListener('DOMContentLoaded', ()=>{ const el = document.getElementById('fluxWrap'); if (el) obs.observe(el); });
}
