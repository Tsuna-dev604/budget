// ═══════════════════════════════════════
//  INVESTISSEMENTS — frais et gain net (onglet « Frais & gain net »)
//
//  1. Cascade « du gain brut à ce que je touche » : variation des cours (hors frais), puis chaque frais payé,
//     les dividendes, l'impôt si l'on vendait tout aujourd'hui, et le net en poche.
//       variation des cours = valeur actuelle + ventes (brutes) − achats (bruts)
//       gain avant impôt    = variation − courtage − change − TTF − frais de vente − droits de garde + dividendes
//                           = plus-value latente + plus-value réalisée + dividendes − droits de garde
//     Le TER des ETF n'est pas une ligne de la cascade : le fonds le prélève sur sa propre valeur, il est donc
//     déjà dans la variation des cours. Son montant estimé est affiché à part, pour information.
//     Impôt estimé, par compte : PEA → taux selon l'ancienneté (31,4 % avant 5 ans, 18,6 % après) sur le gain
//     total du plan ; CTO → PFU 31,4 % sur la plus-value latente (le réalisé est supposé déjà déclaré, les
//     dividendes sont saisis nets).
//  2. Seuil de rentabilité par ligne : cours à partir duquel une vente rembourse tout ce qui a été payé
//     (prix de revient frais inclus + droits de garde + frais de sortie estimés). Au seuil, la plus-value est
//     nulle : l'impôt ne change donc pas ce cours.
//  3. PEA : cap des 5 ans (date, temps restant, impôt évité en attendant).
// ═══════════════════════════════════════
let chartInvCascade = null;
let invFraisScope = 'all';

function invTitresScope(scope) {
  const tous = state.peaTitres || [];
  if (!scope || scope==='all') return tous;
  if (scope.startsWith('c:')) return tous.filter(t=>t.compteId===scope.slice(2));
  if (scope.startsWith('t:')) return tous.filter(t=>t.id===scope.slice(2));
  return tous;
}

// Impôt si tout était vendu aujourd'hui, pour un ensemble de lignes (regroupées par compte).
function invImpotSiVente(rows) {
  const parCompte = new Map();
  rows.forEach(r=>{ const k = r.t.compteId||''; if (!parCompte.has(k)) parCompte.set(k, []); parCompte.get(k).push(r); });
  let impot = 0;
  parCompte.forEach((rs, compteId)=>{
    const compte = state.peaComptes.find(c=>c.id===compteId);
    const rate = getCompteFiscalInfo(compte).rate;
    const base = compte && compte.type!=='CTO'
      ? rs.reduce((s,r)=>s + r.pv + r.realise + r.dividendes - r.gardeCumul, 0) // gain du plan, taxé au retrait
      : rs.reduce((s,r)=>s + r.pv, 0);                                          // CTO : plus-value latente
    impot += Math.max(0, base)*rate;
  });
  return impot;
}

function invCascade(titres) {
  const rows = titres.map(peaPositionRow);
  const c = {achatsBrut:0, ventesBrut:0, valeur:0, courtage:0, change:0, ttf:0, fraisVentes:0, garde:0, dividendes:0, ter:0};
  rows.forEach(r=>{
    r.achats.forEach(x=>{ c.achatsBrut += x.brut; c.courtage += x.courtage; c.change += x.fx; c.ttf += x.ttf; });
    peaVentes(r.t).forEach(v=>{ c.ventesBrut += (v.quantite||0)*(v.prix||0)*peaTaux(r.t, v); });
    c.fraisVentes += r.fraisVentes; c.valeur += r.valeur; c.garde += r.gardeCumul; c.dividendes += r.dividendes; c.ter += r.terCumul;
  });
  c.marche = c.valeur + c.ventesBrut - c.achatsBrut;
  c.fraisTotal = c.courtage + c.change + c.ttf + c.fraisVentes + c.garde;
  c.investi = c.achatsBrut + c.courtage + c.change + c.ttf; // tout l'argent placé depuis le début
  c.avantImpot = c.marche - c.fraisTotal + c.dividendes;
  c.impot = invImpotSiVente(rows);
  c.net = c.avantImpot - c.impot;
  c.rows = rows;
  return c;
}

function invCascadeEtapes(c) {
  const e = [{label:'Variation des cours', sub:'valeur + ventes − achats, hors frais', v:c.marche}];
  const frais = [['Courtage', c.courtage], ['Frais de change', c.change], ['Taxe sur les transactions (TTF)', c.ttf],
    ['Frais de vente', c.fraisVentes], ['Droits de garde (estimés)', c.garde]];
  frais.forEach(([label, v])=>{ if (v>0.005) e.push({label, v:-v}); });
  if (c.dividendes>0.005) e.push({label:'Dividendes perçus', v:c.dividendes});
  e.push({label:'Gain avant impôt', v:c.avantImpot, total:true});
  e.push({label:'Impôt si vente aujourd\'hui', v:-c.impot});
  e.push({label:'Net en poche', v:c.net, total:true, final:true});
  return e;
}

function invSeuilRow(r) {
  const compte = r.compte;
  const achatsDevise = r.achats.filter(x=>x.fx>0);
  const fxPct = r.t.devise && r.t.devise!=='EUR' && achatsDevise.length
    ? achatsDevise.reduce((s,x)=>s+(x.a.fxFraisPct||0),0)/achatsDevise.length : 0;
  const sortiePct = ((compte?.courtagePct||0) + fxPct)/100;
  const fraisSortie = r.valeur*sortiePct;
  const cout = r.investi + r.gardeCumul;
  const seuilEur = r.quantite>0 && sortiePct<1 ? cout/(r.quantite*(1-sortiePct)) : 0;
  const taux = r.coursActuel>0 ? r.coursEur/r.coursActuel : 1;
  const nbOrdres = r.achats.length + peaVentes(r.t).length;
  const courtageOrdres = r.fraisCourtage + r.fraisVentes;
  const montantOrdres = r.achats.reduce((s,x)=>s+x.brut,0) + peaVentes(r.t).reduce((s,v)=>s+(v.quantite||0)*(v.prix||0)*peaTaux(r.t, v),0);
  const qAchetee = r.achats.reduce((s,x)=>s+(x.a.quantite||0),0);
  return {
    r, fraisSortie, sortiePct, prixMoyen: qAchetee>0 ? r.achats.reduce((s,x)=>s+x.brutDevise,0)/qAchetee : 0, seuilEur, seuilDevise: seuilEur/taux,
    ecart: r.coursEur>0 && seuilEur>0 ? seuilEur/r.coursEur - 1 : null, // > 0 : hausse nécessaire ; < 0 : marge
    fraisPayes: r.totalFrais + r.gardeCumul,
    fraisPct: r.totalAchete>0 ? (r.totalFrais + r.gardeCumul)/r.totalAchete*100 : 0,
    coutOrdre: nbOrdres ? courtageOrdres/nbOrdres : 0,
    coutOrdrePct: montantOrdres>0 ? courtageOrdres/montantOrdres*100 : 0,
  };
}

// ── PEA : cap des 5 ans ──
function ajouterAns(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y+n, m-1, d);
  if (dt.getMonth()!==m-1) dt.setDate(0); // 29 février → 28 février
  return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
}
function dureeTexte(jours) {
  if (jours < 62) return `dans ${jours} jour${jours>1?'s':''}`;
  const mois = Math.round(jours/30.44), ans = Math.floor(mois/12), m = mois%12;
  if (!ans) return `dans ${mois} mois`;
  return `dans ${ans} an${ans>1?'s':''}${m?` et ${m} mois`:''}`;
}
function peaCinqAns(compte) {
  if (!compte || compte.type==='CTO') return null;
  const debut = peaDebutFiscal(compte);
  if (!debut) return null;
  const dateCinqAns = ajouterAns(debut.date, 5), auj = today();
  const total = joursEntre(debut.date, dateCinqAns), ecoules = Math.max(0, joursEntre(debut.date, auj));
  const reste = Math.max(0, joursEntre(auj, dateCinqAns));
  return {debut: debut.date, estimee: debut.estimee, dateCinqAns, atteint: auj>=dateCinqAns, reste,
    resteTexte: dureeTexte(reste), progression: Math.min(100, ecoules/total*100)};
}

// ═══════════════════════════════════════
//  RENDU
// ═══════════════════════════════════════
function renderInvFrais() {
  renderInvCascade();
  renderInvSeuils();
  renderInvPeaCinqAns();
}

function setInvFraisScope(v) { invFraisScope = v; renderInvCascade(); }

function renderInvCascade() {
  const wrap = document.getElementById('invCascadeContent');
  if (!wrap) return;
  if (chartInvCascade) { chartInvCascade.destroy(); chartInvCascade = null; }
  const titres = state.peaTitres || [];
  if (!titres.length) {
    wrap.innerHTML = `<div class="empty-state"><div class="empty-state-icon">${ic('coins')}</div><div class="empty-state-title">Aucune position</div><div class="empty-state-text">Ajoutez un achat pour voir où partent vos frais et ce qu'il vous resterait après impôt.</div></div>`;
    return;
  }
  // Sélecteur de périmètre : tout, un compte ou une ligne
  const valides = new Set(['all', ...state.peaComptes.map(c=>'c:'+c.id), ...titres.map(t=>'t:'+t.id)]);
  if (!valides.has(invFraisScope)) invFraisScope = 'all';
  const options = [`<option value="all">Tout le portefeuille</option>`,
    ...state.peaComptes.filter(c=>titres.some(t=>t.compteId===c.id)).map(c=>`<option value="c:${c.id}">Compte · ${esc(c.nom)}</option>`),
    ...titres.map(t=>`<option value="t:${t.id}">Ligne · ${esc(t.nom)}</option>`)]
    .map(o=>o.replace(`value="${invFraisScope}"`, `value="${invFraisScope}" selected`)).join('');
  const c = invCascade(invTitresScope(invFraisScope));
  const etapes = invCascadeEtapes(c);
  const pct = v => c.investi>0 ? fmtPct(v/c.investi*100, 1) : '—';
  const signe = v => (v>=0?'+':'−')+fmt(Math.abs(v));
  const lignes = etapes.map(e=>`<tr${e.total?' style="font-weight:600"':''}>
      <td>${esc(e.label)}${e.sub?`<div style="font-size:10px;color:var(--text3);font-weight:400">${esc(e.sub)}</div>`:''}</td>
      <td style="font-family:var(--font-mono);text-align:right;color:${e.total?(e.v>=0?'var(--green)':'var(--red)'):(e.v>=0?'var(--green)':'var(--red)')}">${signe(e.v)}</td>
      <td style="font-family:var(--font-mono);text-align:right;color:var(--text3)">${pct(e.v)}</td>
    </tr>`).join('');
  wrap.innerHTML = `
    <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:10px">
      <select id="invFraisScope" data-onchange="setInvFraisScope(this.value)" style="max-width:320px">${options}</select>
      <span class="form-hint" style="margin:0">${fmt(c.investi)} placés depuis le début (achats et frais d'achat)</span>
    </div>
    <div class="inv-cascade-grid">
      <div class="chart-wrap" style="height:${Math.max(240, etapes.length*34+40)}px"><canvas id="chartInvCascade"></canvas></div>
      <div class="table-wrap"><table>
        <thead><tr><th>Étape</th><th style="text-align:right">Montant</th><th style="text-align:right">% du placé</th></tr></thead>
        <tbody>${lignes}</tbody>
      </table></div>
    </div>
    <p class="form-hint" style="margin-top:10px">
      ${c.ter>0.005?`<strong>Frais des ETF (TER) ≈ ${fmt(c.ter)}</strong> depuis l'achat : déjà retirés par les fonds de leur propre valeur, ils sont compris dans « Variation des cours » et ne s'ajoutent pas aux frais ci-dessus. `:''}
      Impôt estimé : PEA selon l'ancienneté (31,4 % avant 5 ans, 18,6 % après) sur le gain total du plan ; CTO : 31,4 % sur la plus-value latente (les ventes passées sont supposées déjà déclarées, les dividendes sont saisis nets). Droits de garde estimés sur le prix de revient.
    </p>`;

  // Cascade horizontale : barres flottantes [début, fin]
  let cumul = 0;
  const data = etapes.map(e=>{
    if (e.total) { cumul = e.v; return [0, e.v]; }
    const d = [cumul, cumul+e.v]; cumul += e.v; return d;
  });
  const cGreen = cssVar('--green','#22c55e'), cRed = cssVar('--red','#ef4444'), cAccent = cssVar('--gold','#5b8def'), cText3 = cssVar('--text3','#8b93a8');
  const couleurs = etapes.map(e=>e.total ? cAccent : (e.v>=0 ? cGreen : cRed));
  const mono = {family:'DM Mono', size:10};
  chartInvCascade = new Chart(document.getElementById('chartInvCascade').getContext('2d'), {
    type:'bar',
    data:{labels:etapes.map(e=>e.label), datasets:[{data, backgroundColor:couleurs, borderRadius:3, borderSkipped:false, barPercentage:0.7, minBarLength:3}]},
    options:{indexAxis:'y', responsive:true, maintainAspectRatio:false,
      plugins:{legend:{display:false}, tooltip:{callbacks:{label:ctx=>` ${signe(etapes[ctx.dataIndex].v)} (${pct(etapes[ctx.dataIndex].v)} du placé)`}}},
      scales:{
        x:{grid:{color:'rgba(127,127,127,.08)'}, ticks:{color:cText3, font:mono, callback:v=>fmt(v,0)}},
        y:{grid:{display:false}, ticks:{color:cText3, font:{size:11}}},
      }}
  });
}

function renderInvSeuils() {
  const wrap = document.getElementById('invSeuilsContent');
  if (!wrap) return;
  const rows = (state.peaTitres||[]).map(peaPositionRow).filter(r=>r.quantite>0).sort((a,b)=>b.valeur-a.valeur);
  if (!rows.length) { wrap.innerHTML = '<div style="color:var(--text3);font-size:13px">Aucune position détenue</div>'; return; }
  const mono = 'font-family:var(--font-mono)';
  const corps = rows.map(invSeuilRow).map(s=>{
    const r = s.r;
    const ecart = s.ecart===null ? '—'
      : s.ecart>0 ? `<span style="color:var(--red)">+${fmtPct(s.ecart*100,1)} à regagner</span>`
      : `<span style="color:var(--green)">marge de ${fmtPct(-s.ecart*100,1)}</span>`;
    return `<tr>
      <td class="highlight">${esc(r.t.nom)}<div style="${mono};font-size:9px;color:var(--text3)">${esc(r.compte?.nom||'')}</div></td>
      <td style="${mono};color:var(--red)">${fmt(s.fraisPayes)}<div style="font-size:10px;color:var(--text3)">${fmtPct(s.fraisPct,2)} du placé</div></td>
      <td style="${mono}">${fmt(s.coutOrdre)}<div style="font-size:10px;color:var(--text3)">${fmtPct(s.coutOrdrePct,2)} du montant</div></td>
      <td style="${mono}" title="Courtage ${fmtPct((r.compte?.courtagePct||0),2)}${s.sortiePct*100>(r.compte?.courtagePct||0)+1e-9?' + change':''} de la valeur actuelle">${fmt(s.fraisSortie)}</td>
      <td style="${mono}">${s.prixMoyen>0?fmtDevise(s.prixMoyen, r.t.devise):'—'}</td>
      <td style="${mono};color:var(--gold)">${s.seuilEur>0?fmtDevise(s.seuilDevise, r.t.devise):'—'}</td>
      <td style="${mono}">${fmtDevise(r.coursActuel, r.t.devise)}</td>
      <td style="${mono};font-size:12px">${ecart}</td>
    </tr>`;
  }).join('');
  wrap.innerHTML = `<div class="table-wrap"><table>
      <thead><tr><th>Ligne</th><th title="Courtage, change, TTF, frais de vente et droits de garde payés depuis le premier achat">Frais payés</th><th title="Courtage moyen par ordre d'achat ou de vente">Coût moyen d'un ordre</th><th title="Courtage (et change) estimés si vous vendiez tout aujourd'hui">Frais de sortie</th><th title="Prix d'achat moyen, hors frais">Prix d'achat moyen</th><th title="Cours à partir duquel une vente rembourse tout ce qui a été payé, frais de sortie compris">Seuil de rentabilité</th><th>Cours actuel</th><th>Écart</th></tr></thead>
      <tbody>${corps}</tbody></table></div>
    <p class="form-hint" style="margin-top:10px">Seuil de rentabilité = (prix de revient frais inclus + droits de garde) ÷ (quantité × (1 − frais de sortie)). L'écart entre le prix d'achat moyen et le seuil, c'est ce que les frais vous coûtent en hausse de cours à regagner. Au seuil, la plus-value est nulle : l'impôt ne le modifie pas. Un petit ordre avec un courtage minimum coûte en proportion plus cher : voir « Coût moyen d'un ordre ».</p>`;
}

function renderInvPeaCinqAns() {
  const wrap = document.getElementById('invPeaContent');
  if (!wrap) return;
  const peas = state.peaComptes.filter(c=>c.type!=='CTO');
  if (!peas.length) { wrap.innerHTML = '<div style="color:var(--text3);font-size:13px">Aucun PEA ou PEA-PME.</div>'; return; }
  const pfu = FISCALITE.flat314.rate, ps = FISCALITE.ps186.rate;
  wrap.innerHTML = peas.map(c=>{
    const info = peaCinqAns(c);
    if (!info) return `<div class="pea-5ans"><div class="pea-5ans-head"><strong>${esc(c.nom)}</strong><span class="form-hint" style="margin:0">Aucun achat ni date d'ouverture</span></div></div>`;
    const rows = state.peaTitres.filter(t=>t.compteId===c.id).map(peaPositionRow);
    const gain = rows.reduce((s,r)=>s + r.pv + r.realise + r.dividendes - r.gardeCumul, 0);
    const base = Math.max(0, gain);
    const impotAvant = base*pfu, impotApres = base*ps;
    return `<div class="pea-5ans">
      <div class="pea-5ans-head">
        <div><strong>${esc(c.nom)}</strong> <span class="badge badge-gold" style="margin-left:4px">${compteTypeLabel(c.type)}</span></div>
        <div style="font-family:var(--font-mono);font-size:12px">${info.atteint?`<span style="color:var(--green)">${ic('check')} 5 ans atteints le ${fmtDateFr(info.dateCinqAns)}</span>`:`5 ans le <strong>${fmtDateFr(info.dateCinqAns)}</strong> · ${info.resteTexte}`}</div>
      </div>
      <div class="fire-bar-wrap" style="margin:8px 0 4px"><div class="fire-bar" style="width:${info.progression}%"></div></div>
      <div style="display:flex;justify-content:space-between;font-family:var(--font-mono);font-size:10px;color:var(--text3)">
        <span>${info.estimee?'Premier achat':'Ouverture'} : ${fmtDateFr(info.debut)}${info.estimee?` · <a href="#" data-onclick="event.preventDefault();openEditPeaCompte('${c.id}')">renseigner la date d'ouverture</a>`:''}</span><span>${fmtPct(info.progression,0)}</span>
      </div>
      <div class="pea-5ans-grid">
        <div class="mini-stat"><div class="mini-stat-label">Gain du plan</div><div class="mini-stat-val" style="color:${gain>=0?'var(--green)':'var(--red)'}">${gain>=0?'+':''}${fmt(gain)}</div><div class="mini-stat-sub">latent + réalisé + dividendes − garde</div></div>
        ${info.atteint
          ? `<div class="mini-stat"><div class="mini-stat-label">Impôt si retrait aujourd'hui</div><div class="mini-stat-val" style="color:var(--red)">${base>0?'−'+fmt(impotApres):'—'}</div><div class="mini-stat-sub">prélèvements sociaux seuls (${fmtPct(ps*100,1)})</div></div>
             <div class="mini-stat"><div class="mini-stat-label">Avantage du PEA</div><div class="mini-stat-val" style="color:var(--green)">${base>0?'+'+fmt(impotAvant-impotApres):'—'}</div><div class="mini-stat-sub">par rapport à un CTO (PFU ${fmtPct(pfu*100,1)})</div></div>`
          : `<div class="mini-stat"><div class="mini-stat-label">Impôt si retrait aujourd'hui</div><div class="mini-stat-val" style="color:var(--red)">${base>0?'−'+fmt(impotAvant):'—'}</div><div class="mini-stat-sub">PFU ${fmtPct(pfu*100,1)} · le retrait clôture le plan</div></div>
             <div class="mini-stat"><div class="mini-stat-label">En attendant le ${fmtDateFr(info.dateCinqAns)}</div><div class="mini-stat-val" style="color:var(--green)">${base>0?fmt(impotAvant-impotApres)+' d\'impôt évité':'—'}</div><div class="mini-stat-sub">${fmtPct(ps*100,1)} au lieu de ${fmtPct(pfu*100,1)}, sur le gain actuel</div></div>`}
      </div>
    </div>`;
  }).join('') + `<p class="form-hint" style="margin-top:6px">Les 5 ans courent depuis le premier versement sur le plan. Avant ce cap, un retrait entraîne en principe la clôture du plan et les gains sont soumis au PFU de 31,4 % ; après, seuls les prélèvements sociaux (18,6 % depuis le 1er janvier 2026) restent dus. Estimation sur le gain actuel, qui évoluera d'ici là.</p>`;
}
