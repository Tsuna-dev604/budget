// ═══════════════════════════════════════
//  PAIEMENTS RÉCURRENTS — frise des 30 prochains jours (Synthèse, Budget, Liquidités)
//
//  Débits récurrents actifs : dépenses récurrentes, virements récurrents entre comptes (js/salaire.js)
//  et virements d'épargne programmés vers un livret (js/epargne.js). Les crédits immobiliers ne sont
//  comptés que s'ils ont été saisis en dépense récurrente (comme recommandé), pour éviter les doublons.
//  Rien n'est inventé : chaque barre est une échéance réellement programmée, à son jour.
// ═══════════════════════════════════════
const REC_WINDOW = 30;
let recTips = []; // contenu des infobulles de la frise, par jour (rempli à chaque rendu)
const addDaysIso = (iso, n) => { const d = new Date(iso+'T00:00:00'); d.setDate(d.getDate()+n); return toLocalISO(d); };
const fmtJourCourt = iso => new Date(iso+'T00:00:00').toLocaleDateString('fr-FR',{day:'numeric',month:'short'});

// Débits récurrents actifs, ramenés au mois : [{label, montant, jour, kind, ...}]
function getDebitsRecurrents() {
  const out = [];
  getRecurrents().forEach(r=>{
    const type = r.type||'revenu';
    if (type==='revenu' || !(r.montant>0) || !getRecurrentProchaineEcheance(r)) return;
    out.push({kind:type==='virement'?'virement':'depense', label:r.label, montant:r.montant, jour:r.jour||1, rec:r,
      detail: type==='virement' ? `${pocheLabel(pocheSrc(r))} → ${pocheLabel(pocheDst(r))}` : (r.categ||'')});
  });
  epargneCibles().filter(a=>a.mensuel>0).forEach(a=>{
    out.push({kind:'epargne', label:`Épargne → ${a.label}`, montant:a.mensuel, jour:a.jourVersement||1, actif:a,
      detail: compteExiste(a.compteSourceId) ? `depuis ${compteLabel(a.compteSourceId)}` : 'hors comptes suivis'});
  });
  return out;
}

// Échéances datées dans [aujourd'hui, aujourd'hui + n − 1].
function getEcheancesAVenir(n=REC_WINDOW) {
  const debut = today(), fin = addDaysIso(debut, n-1);
  const mois = [debut.slice(0,7)];
  while (mois[mois.length-1] < fin.slice(0,7)) mois.push(nextYm(mois[mois.length-1]));
  const res = [];
  getDebitsRecurrents().forEach(d=>{
    mois.forEach(ym=>{
      const date = dateEcheance(ym, d.jour);
      if (date < debut || date > fin) return;
      if (d.rec) {
        const r = d.rec;
        if (`${r.fromYear}-${pad2(r.fromMonth)}` > ym) return;
        if (r.toYear && r.toMonth && `${r.toYear}-${pad2(r.toMonth)}` < ym) return;
      }
      res.push({...d, date});
    });
  });
  return res.sort((a,b)=>a.date.localeCompare(b.date) || b.montant-a.montant);
}

function renderRecurrentsWidgets() {
  const cibles = [...document.querySelectorAll('.recurrents-widget')];
  if (!cibles.length) return;
  const debits = getDebitsRecurrents();
  const mensuel = debits.reduce((s,d)=>s+d.montant, 0);
  const {rev} = getRevDep12(4);
  const complets = rev.slice(0,3).filter(v=>v>0);
  const revMoy = complets.length ? complets.reduce((a,v)=>a+v,0)/complets.length : 0;
  const pct = revMoy>0 ? mensuel/revMoy*100 : null;
  const ech = getEcheancesAVenir();
  const total30 = ech.reduce((s,e)=>s+e.montant, 0);
  const debut = today();
  const jours = Array.from({length:REC_WINDOW}, (_,i)=>addDaysIso(debut, i));
  const parJour = new Map(jours.map(j=>[j, []]));
  ech.forEach(e=>parJour.get(e.date)?.push(e));
  const max = Math.max(1, ...[...parJour.values()].map(l=>l.reduce((s,e)=>s+e.montant,0)));

  recTips = [];
  const strip = jours.map((j,i)=>{
    const items = parJour.get(j);
    const tot = items.reduce((s,e)=>s+e.montant,0);
    // Infobulle affichée au survol (ou au toucher) : date, montant débité ce jour-là, détail des échéances.
    recTips[i] = `<div class="rec-tip-head"><span>${esc(i===0 ? "Aujourd'hui" : fmtJourCourt(j))}</span>`
      + (items.length ? `<strong>−${esc(fmt(tot))}</strong></div>`
        + items.map(e=>`<div class="rec-tip-row"><span>${esc(e.label)}</span><span>−${esc(fmt(e.montant))}</span></div>`).join('')
        : `</div><div class="rec-tip-empty">Aucun débit</div>`);
    const aria = items.length ? `${fmtJourCourt(j)} : ${fmt(tot)} débités` : `${fmtJourCourt(j)} : aucun débit`;
    return `<div class="rec-day${i===0?' today':''}${items.length?' has':''}" data-rec-tip="${i}" aria-label="${esc(aria)}">${items.length ? `<div class="rec-bar" style="height:${Math.max(18, tot/max*100)}%"></div>` : ''}</div>`;
  }).join('');
  const kindIcon = {depense:ic('arrow-down'), virement:ic('transfer'), epargne:ic('coins')};
  const prochaines = ech.slice(0,5).map(e=>`
    <div class="rec-item" title="${esc(e.detail)}">
      <span class="rec-date">${e.date===debut ? 'Auj.' : esc(fmtJourCourt(e.date))}</span>
      <span class="rec-label">${kindIcon[e.kind]||''} ${esc(e.label)}</span>
      <span class="rec-val" style="color:${e.kind==='depense'?'var(--red)':'var(--blue)'}">−${fmt(e.montant)}</span>
    </div>`).join('');

  const html = debits.length ? `
    <div class="card-header" style="margin-bottom:10px">
      <span class="card-title">Paiements récurrents</span>
      <button class="icon-btn" type="button" data-onclick="openRecurrentsModal()" title="Gérer les opérations récurrentes">${ic('sliders')}</button>
    </div>
    <div class="rec-head"><div><span class="rec-amount">${fmt(mensuel)}</span>${pct!==null?`<span class="rec-pct${pct>50?' warn':''}" title="Part du revenu mensuel moyen (3 derniers mois complets)">${fmtPct(pct,1)} du revenu moyen</span>`:''}</div></div>
    <div class="rec-sub">${debits.length} actif${debits.length>1?'s':''} · ~${fmt(mensuel*12,0)} par an</div>
    <div class="rec-strip-head"><span>30 prochains jours</span><span><span style="font-family:var(--font-mono);color:var(--text)">${fmt(total30)}</span> à débiter</span></div>
    <div class="rec-strip" role="img" aria-label="Échéances des 30 prochains jours : ${esc(fmt(total30))} au total">${strip}</div>
    <div class="rec-axis"><span>Aujourd'hui</span><span>${esc(fmtJourCourt(jours[14]))}</span><span>${esc(fmtJourCourt(jours[REC_WINDOW-1]))}</span></div>
    ${prochaines ? `<div class="rec-list">${prochaines}</div>` : '<p class="form-hint" style="margin-top:12px">Aucune échéance dans les 30 prochains jours.</p>'}`
  : `
    <div class="card-header"><span class="card-title">Paiements récurrents</span></div>
    <div class="empty-state" style="padding:24px 12px">
      <div class="empty-state-icon">${ic('calendar')}</div>
      <div class="empty-state-text">Aucune dépense ni virement récurrent. Ajoutez vos abonnements, loyer ou mensualités de crédit pour les voir sur les 30 prochains jours.</div>
      <button class="btn" style="margin-top:12px" data-onclick="openRecurrentsModal()">${ic('repeat')} Opérations récurrentes</button>
    </div>`;
  cibles.forEach(el=>{ el.innerHTML = html; });
}

// ── Infobulle de la frise : survol à la souris, toucher sur mobile ──
function recTipEl() {
  let t = document.getElementById('recTip');
  if (!t) { t = document.createElement('div'); t.id = 'recTip'; t.className = 'rec-tip'; t.setAttribute('role','tooltip'); t.hidden = true; document.body.appendChild(t); }
  return t;
}
function showRecTip(day) {
  const html = recTips[parseInt(day.dataset.recTip)];
  if (!html) return;
  const t = recTipEl();
  t.innerHTML = html;
  t.hidden = false;
  const r = day.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
  const left = Math.min(window.innerWidth - w - 8, Math.max(8, r.left + r.width/2 - w/2));
  const top = r.top - h - 8 < 8 ? r.bottom + 8 : r.top - h - 8;
  t.style.left = left+'px'; t.style.top = top+'px';
  document.querySelectorAll('.rec-day.hover').forEach(d=>d.classList.remove('hover'));
  day.classList.add('hover');
}
function hideRecTip() {
  const t = document.getElementById('recTip');
  if (t) t.hidden = true;
  document.querySelectorAll('.rec-day.hover').forEach(d=>d.classList.remove('hover'));
}
document.addEventListener('mouseover', e=>{
  const day = e.target.closest?.('[data-rec-tip]');
  if (day) showRecTip(day); else if (!e.target.closest?.('#recTip')) hideRecTip();
});
document.addEventListener('click', e=>{
  const day = e.target.closest?.('[data-rec-tip]');
  if (day) showRecTip(day); else hideRecTip();
});
window.addEventListener('scroll', hideRecTip, true);
