// ═══════════════════════════════════════
//  INVESTISSEMENTS — performance réelle (TRI, TWR) et rééquilibrage
//
//  TRI (taux de rendement interne, « money-weighted ») : taux annuel r tel que la somme actualisée des flux
//  soit nulle. Flux, vus de l'investisseur : achat = −montant investi (frais inclus), vente = +produit net,
//  dividende = +montant, droits de garde estimés = −montant, valeur actuelle = +valeur au jour du calcul. Il dit ce qu'a rapporté VOTRE argent,
//  compte tenu du moment où il a été placé.
//
//  TWR (rendement pondéré par le temps) : performance des placements indépendamment du calendrier des apports,
//  comparable à un indice. Calcul par sous-périodes entre deux relevés de valeur du portefeuille
//  (instantanés quotidiens '__pea_portefeuille__'), méthode de Dietz modifiée :
//    r_i = (V_fin − V_début − F) / (V_début + Σ w_j·F_j)   avec F = apports nets de la période,
//    w_j = part de la période restant après le flux j ;   TWR = Π(1 + r_i) − 1.
//  Les relevés n'existent que pour les jours où l'application a été ouverte : la TWR démarre au premier relevé.
// ═══════════════════════════════════════
const JOUR_MS = 86400000;
const joursEntre = (a, b) => Math.round((new Date(b+'T00:00:00') - new Date(a+'T00:00:00'))/JOUR_MS);

// Flux d'un ensemble de positions (en euros). Valeur actuelle ajoutée en dernier flux.
function perfFlux(titres) {
  const flux = [];
  titres.forEach(t=>{
    peaAchats(t).forEach(a=>{ if (a.date) flux.push({date:a.date, montant:-peaAchatCout(t, a).investi}); });
    peaVentes(t).forEach(v=>{ if (v.date) flux.push({date:v.date, montant:peaVenteProduit(t, v)}); });
    peaDividendes(t).forEach(d=>{ if (d.date) flux.push({date:d.date, montant:d.montant||0}); });
    // Droits de garde (estimés) : sortie d'argent au 31 décembre de chaque année, prorata de l'année en cours.
    const compte = (state.peaComptes||[]).find(c=>c.id===t.compteId);
    peaFraisCourus(t, compte?.gardePct).flux.forEach(f=>flux.push({date:f.date, montant:-f.montant, garde:true}));
  });
  const valeur = titres.reduce((s,t)=>s+peaValeurEur(t), 0);
  if (valeur>0) flux.push({date:today(), montant:valeur});
  return flux.sort((a,b)=>a.date.localeCompare(b.date));
}

// TRI annualisé. Retourne null si non calculable (pas d'entrée ou de sortie, période < 30 jours).
function xirr(flux) {
  if (!flux.length || !flux.some(f=>f.montant<0) || !flux.some(f=>f.montant>0)) return null;
  const d0 = flux[0].date;
  if (joursEntre(d0, flux[flux.length-1].date) < 30) return null;
  const pts = flux.map(f=>({t:joursEntre(d0, f.date)/365.25, c:f.montant}));
  const npv = r => pts.reduce((s,p)=>s + p.c/Math.pow(1+r, p.t), 0);
  // Recherche par dichotomie : robuste, sans dérivée ni point de départ.
  let lo = -0.9999, hi = 10, flo = npv(lo), fhi = npv(hi);
  if (!isFinite(flo) || !isFinite(fhi) || flo*fhi > 0) return null;
  for (let i=0; i<200 && hi-lo>1e-9; i++) {
    const mid = (lo+hi)/2, fm = npv(mid);
    if (fm*flo > 0) { lo = mid; flo = fm; } else { hi = mid; }
  }
  return (lo+hi)/2;
}

// TWR (Dietz modifié chaîné sur les relevés quotidiens). null si moins de deux relevés exploitables.
function calcTWR() {
  const releves = (state.priceHistory||[]).filter(p=>p.id==='__pea_portefeuille__' && p.date && p.valeur>=0)
    .sort((a,b)=>a.date.localeCompare(b.date));
  if (releves.length < 2) return null;
  // Apports nets datés : achats (+), ventes et dividendes (−, ils sortent des positions).
  const apports = [];
  (state.peaTitres||[]).forEach(t=>{
    peaAchats(t).forEach(a=>a.date && apports.push({date:a.date, f:peaAchatCout(t, a).investi}));
    peaVentes(t).forEach(v=>v.date && apports.push({date:v.date, f:-peaVenteProduit(t, v)}));
    peaDividendes(t).forEach(d=>d.date && apports.push({date:d.date, f:-(d.montant||0)}));
  });
  let cumul = 1, debut = null;
  for (let i=1; i<releves.length; i++) {
    const a = releves[i-1], b = releves[i];
    const duree = joursEntre(a.date, b.date);
    if (duree<=0) continue;
    const dedans = apports.filter(x=>x.date>a.date && x.date<=b.date);
    const F = dedans.reduce((s,x)=>s+x.f, 0);
    const FW = dedans.reduce((s,x)=>s + x.f*joursEntre(x.date, b.date)/duree, 0);
    const base = a.valeur + FW;
    if (base <= 1e-6) continue; // portefeuille vide en début de période : pas de rendement mesurable
    const r = (b.valeur - a.valeur - F)/base;
    if (!isFinite(r) || r <= -1) continue;
    cumul *= 1+r;
    if (!debut) debut = a.date;
  }
  if (!debut) return null;
  const fin = releves[releves.length-1].date, jours = joursEntre(debut, fin);
  return {cumul: cumul-1, annuel: jours>=365 ? Math.pow(cumul, 365.25/jours)-1 : null, debut, fin, jours, nb: releves.length};
}

function perfSynthese(titres) {
  const flux = perfFlux(titres);
  const verse = -flux.filter(f=>f.montant<0 && !f.garde).reduce((s,f)=>s+f.montant, 0); // achats, frais inclus
  const garde = -flux.filter(f=>f.garde).reduce((s,f)=>s+f.montant, 0);
  const recu = flux.filter(f=>f.montant>0).reduce((s,f)=>s+f.montant, 0); // ventes, dividendes, valeur actuelle
  const valeur = titres.reduce((s,t)=>s+peaValeurEur(t), 0);
  return {flux, verse, garde, gain: recu - verse - garde, valeur, tri: xirr(flux), debut: flux[0]?.date || null};
}
const pctSigne = (v, d=1) => v===null || v===undefined ? '—' : (v>=0?'+':'') + fmtPct(v*100, d);
const couleurSigne = v => v===null || v===undefined ? 'var(--text3)' : (v>=0?'var(--green)':'var(--red)');

function renderPerformance() {
  const wrap = document.getElementById('perfContent');
  if (!wrap) return;
  const titres = state.peaTitres||[];
  if (!titres.length) {
    wrap.innerHTML = '<div class="empty-state"><div class="empty-state-icon">'+ic('line-chart')+'</div><div class="empty-state-title">Aucune position</div><div class="empty-state-text">Ajoutez des achats pour calculer la performance réelle.</div></div>';
    return;
  }
  const g = perfSynthese(titres);
  const twr = calcTWR();
  const ans = g.debut ? joursEntre(g.debut, today())/365.25 : 0;
  const lignes = state.peaComptes.map(c=>{
    const s = perfSynthese(titres.filter(t=>t.compteId===c.id));
    return s.flux.length ? `<tr>
      <td class="highlight">${esc(c.nom)} <span class="badge ${c.type==='CTO'?'badge-blue':'badge-gold'}" style="margin-left:4px">${compteTypeLabel(c.type)}</span></td>
      <td>${fmt(s.verse)}</td><td class="blue">${fmt(s.valeur)}</td>
      <td style="color:${couleurSigne(s.gain)}">${s.gain>=0?'+':''}${fmt(s.gain)}</td>
      <td style="color:${couleurSigne(s.tri)};font-weight:600">${pctSigne(s.tri)}</td>
    </tr>` : '';
  }).join('');
  const manquants = titres.filter(peaTauxManquant).map(t=>t.devise);
  wrap.innerHTML = `
    <div class="perf-kpis">
      <div class="mini-stat"><div class="mini-stat-label">TRI annualisé</div><div class="mini-stat-val" style="color:${couleurSigne(g.tri)}">${g.tri===null?'—':pctSigne(g.tri)+' /an'}</div>
        <div class="mini-stat-sub">${g.tri===null?'Période trop courte (moins de 30 jours)':'Rendement de votre argent, selon les dates de vos achats et ventes'}</div></div>
      <div class="mini-stat"><div class="mini-stat-label">Rendement pondéré par le temps</div><div class="mini-stat-val" style="color:${couleurSigne(twr?twr.cumul:null)}">${twr?pctSigne(twr.cumul):'—'}${twr&&twr.annuel!==null?` <span style="font-size:12px;color:var(--text3)">· ${pctSigne(twr.annuel)} /an</span>`:''}</div>
        <div class="mini-stat-sub">${twr?`Depuis le ${fmtDateFr(twr.debut)} (${twr.nb} relevés) · comparable à un indice`:'Disponible après au moins deux jours de relevés de la valeur du portefeuille'}</div></div>
      <div class="mini-stat"><div class="mini-stat-label">Gain total</div><div class="mini-stat-val" style="color:${couleurSigne(g.gain)}">${g.gain>=0?'+':''}${fmt(g.gain)}</div>
        <div class="mini-stat-sub">${fmt(g.verse)} investis${ans>0?` en ${ans<1?Math.max(1,Math.round(ans*12))+' mois':ans.toLocaleString('fr-FR',{maximumFractionDigits:1})+' ans'}`:''} · plus-values, ventes et dividendes</div></div>
    </div>
    ${lignes ? `<div class="table-wrap" style="margin-top:14px"><table>
      <thead><tr><th>Compte</th><th>Investi (achats)</th><th>Valeur</th><th>Gain total</th><th>TRI annualisé</th></tr></thead>
      <tbody>${lignes}</tbody></table></div>` : ''}
    <p class="form-hint" style="margin-top:10px">Le TRI répond à « combien a rapporté mon argent ? » ; le rendement pondéré par le temps neutralise le calendrier de vos versements. Les deux sont bruts d'impôts.${ans<1&&g.tri!==null?' Sur moins d\'un an, un taux annualisé amplifie les variations : à lire avec prudence.':''}${manquants.length?` <span style="color:var(--red)">Taux ${esc([...new Set(manquants)].join(', '))} inconnu : voir Paramètres › Devises.</span>`:''}</p>`;
}
// TRI d'un compte, affiché sur sa carte (js/pea.js).
const triCompte = compteId => xirr(perfFlux((state.peaTitres||[]).filter(t=>t.compteId===compteId)));

// ═══════════════════════════════════════
//  Rééquilibrage : % cible par position (t.cible), montant à placer, achats seuls ou avec ventes.
// ═══════════════════════════════════════
let reeqMontant = 0, reeqVentes = false;
function calcReequilibrage(rows, montant, avecVentes) {
  const V = rows.reduce((s,r)=>s+r.valeur, 0), T = V + montant;
  const cibles = rows.map(r=>(r.t.cible||0)/100);
  const ideal = rows.map((r,i)=>cibles[i]*T - r.valeur); // écart à combler pour être pile sur la cible
  if (avecVentes) return ideal;
  // Achats seuls : on comble d'abord les lignes sous-pondérées, au prorata de leur retard ;
  // s'il reste de l'argent une fois tout le monde à la cible, il est réparti selon les cibles.
  const retards = ideal.map(x=>Math.max(0, x)), totalRetard = retards.reduce((s,x)=>s+x, 0);
  if (montant <= 0) return rows.map(()=>0);
  if (totalRetard >= montant) return retards.map(x=>montant*x/totalRetard);
  const reste = montant - totalRetard;
  return retards.map((x,i)=>x + reste*cibles[i]);
}
function renderReequilibrage() {
  const wrap = document.getElementById('reeqContent');
  if (!wrap) return;
  const rows = (state.peaTitres||[]).map(peaPositionRow).filter(r=>r.quantite>0).sort((a,b)=>b.valeur-a.valeur);
  if (!rows.length) { wrap.innerHTML = '<p class="form-hint">Aucune position détenue.</p>'; return; }
  const V = rows.reduce((s,r)=>s+r.valeur, 0);
  const somme = rows.reduce((s,r)=>s+(r.t.cible||0), 0);
  const pret = Math.abs(somme-100) < 0.05;
  const ops = pret ? calcReequilibrage(rows, reeqMontant, reeqVentes) : rows.map(()=>null);
  const totalApres = V + reeqMontant;
  const lignes = rows.map((r,i)=>{
    const op = ops[i], cours = r.coursEur;
    const qte = op && cours>0 ? Math.floor(Math.abs(op)/cours) : 0;
    const pctApres = op!==null && totalApres>0 ? (r.valeur+op)/totalApres*100 : null;
    const ecart = (r.t.cible||0) - (V>0?r.valeur/V*100:0);
    return `<tr>
      <td class="highlight">${esc(r.t.nom)}<div style="font-family:var(--font-mono);font-size:9px;color:var(--text3)">${esc(r.compte?r.compte.nom:'')}</div></td>
      <td class="blue">${fmt(r.valeur)}</td>
      <td>${fmtPct(V>0?r.valeur/V*100:0,1)}</td>
      <td><input type="number" class="reeq-input" min="0" max="100" step="0.5" value="${r.t.cible>0?r.t.cible:''}" placeholder="—" data-cible-id="${esc(r.t.id)}" aria-label="% cible ${esc(r.t.nom)}"></td>
      <td style="color:${r.t.cible>0?(ecart>=0?'var(--green)':'var(--red)'):'var(--text3)'}">${r.t.cible>0?(ecart>=0?'+':'')+fmtPct(ecart,1):'—'}</td>
      <td style="color:${op===null?'var(--text3)':op>0.5?'var(--green)':op<-0.5?'var(--red)':'var(--text3)'}">${op===null?'—':Math.abs(op)<0.5?'—':(op>0?'Acheter ':'Vendre ')+fmt(Math.abs(op),0)}</td>
      <td style="color:var(--text3)">${op===null||Math.abs(op)<0.5?'':qte>0?'≈ '+qte+' titre'+(qte>1?'s':''):'< 1 titre'}</td>
      <td>${pctApres===null?'—':fmtPct(pctApres,1)}</td>
    </tr>`;
  }).join('');
  wrap.innerHTML = `
    <div class="reeq-controls">
      <div class="form-group" style="margin:0"><label for="reeqMontant">Montant à placer (€)</label><input type="number" id="reeqMontant" min="0" step="50" value="${reeqMontant||''}" placeholder="0"></div>
      <label class="check-row" style="margin:0"><input type="checkbox" id="reeqVentes" ${reeqVentes?'checked':''}> Autoriser les ventes</label>
      <span class="form-hint" style="margin:0;color:${pret?'var(--text3)':'var(--red)'}">Somme des cibles : <strong>${fmtPct(somme,1)}</strong>${pret?'':' — elle doit faire 100 %'}</span>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>Position</th><th>Valeur</th><th>Actuel</th><th>Cible %</th><th>Écart</th><th>Opération</th><th>Quantité</th><th>Après</th></tr></thead>
      <tbody>${lignes}</tbody>
    </table></div>
    <p class="form-hint" style="margin-top:8px">${reeqVentes?'Avec ventes : chaque ligne est ramenée exactement à sa cible.':'Achats seuls : le montant va d\'abord aux lignes en retard sur leur cible.'} Quantités arrondies à l'unité inférieure, au cours connu et hors frais. Une vente sur CTO peut être imposée.</p>`;
}
document.addEventListener('change', e=>{
  const id = e.target.dataset && e.target.dataset.cibleId;
  if (id) {
    const t = (state.peaTitres||[]).find(x=>x.id===id);
    if (!t) return;
    const v = parseFloat(e.target.value);
    if (v>0 && v<=100) t.cible = Math.round(v*100)/100; else delete t.cible;
    renderAll();
    return;
  }
  if (e.target.id==='reeqVentes') { reeqVentes = e.target.checked; renderReequilibrage(); }
});
document.addEventListener('input', e=>{
  if (e.target.id!=='reeqMontant') return;
  reeqMontant = Math.max(0, parseFloat(e.target.value)||0);
  // Re-rendu sans perdre le focus ni la position du curseur.
  const pos = e.target.selectionStart;
  renderReequilibrage();
  const champ = document.getElementById('reeqMontant');
  if (champ) { champ.focus(); try { champ.setSelectionRange(pos, pos); } catch {} }
});
