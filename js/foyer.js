// ═══════════════════════════════════════
//  FOYER — gérer les finances d'une famille : membres, titulaire de chaque compte, page « Famille »
//
//  state.foyer = {membres:[{id, prenom, role:'moi'|'conjoint'|'enfant'|'autre', naissance?:'AAAA-MM-JJ'}]}
//    Le membre « moi » (id 'moi') existe toujours ; il n'est stocké que si son prénom a été changé.
//  Titulaire d'un élément (champ `titulaire`, absent = 'moi') : comptes courants, actifs (livrets…),
//  dettes, comptes-titres, contrats d'assurance-vie, biens immobiliers. Valeurs : 'moi', id d'un membre,
//  ou 'commun' (appartient au foyer, ex. compte joint, résidence principale).
//
//  Un compte joint (js/joint.js) dont le titulaire est « commun » est compté à 100 % dans le patrimoine et
//  le budget : le foyer entier est suivi (les comptes du ou de la partenaire sont dans l'application).
//  Sans titulaire « commun », il reste compté pour votre seule part, comme avant.
//
//  La page Famille ventile le patrimoine par personne à partir des éléments du menu latéral
//  (getSidebarAccountGroups), dont la somme est le patrimoine net : les totaux par personne retombent
//  donc exactement sur le patrimoine net. Les dettes d'un bien immobilier suivent le titulaire du bien.
// ═══════════════════════════════════════
const FOYER_ROLES = {moi:'Moi', conjoint:'Conjoint(e)', enfant:'Enfant', autre:'Autre'};
const FOYER_ORDRE = {moi:0, conjoint:1, enfant:2, autre:3};
const FOYER_COULEURS = ['#5b8def','#ec4899','#22c55e','#f59e0b','#a78bfa','#14b8a6','#ef4444','#94a3b8'];

function foyerMembresStock() {
  if (!state.foyer || typeof state.foyer!=='object' || Array.isArray(state.foyer)) state.foyer = {membres:[]};
  if (!Array.isArray(state.foyer.membres)) state.foyer.membres = [];
  return state.foyer.membres;
}
// Membres dans l'ordre : moi, conjoint(e), enfants (du plus âgé au plus jeune), autres.
function foyerMembres() {
  const stock = foyerMembresStock();
  const moi = stock.find(m=>m.id==='moi') || {id:'moi', prenom:'Moi', role:'moi'};
  return [moi, ...stock.filter(m=>m.id!=='moi')].sort((a,b)=>
    (FOYER_ORDRE[a.role]??9)-(FOYER_ORDRE[b.role]??9) || (a.naissance||'9').localeCompare(b.naissance||'9') || a.prenom.localeCompare(b.prenom));
}
const foyerActif = () => foyerMembresStock().some(m=>m.id!=='moi');
const titulaireDe = o => (o && typeof o.titulaire==='string' && o.titulaire) || 'moi';
const foyerMembre = id => foyerMembres().find(m=>m.id===id) || null;
function nomTitulaire(t) {
  if (t==='commun') return 'Commun';
  return foyerMembre(t)?.prenom || 'Moi';
}
function couleurTitulaire(t) {
  if (t==='commun') return 'var(--gold)';
  const i = foyerMembres().findIndex(m=>m.id===t);
  return FOYER_COULEURS[(i<0?0:i) % FOYER_COULEURS.length];
}
// Âge en années révolues à une date (AAAA-MM-JJ).
function ageAu(naissance, date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(naissance||'')) return null;
  const [y,m,d] = naissance.split('-').map(Number), [Y,M,D] = (date||today()).split('-').map(Number);
  return Y - y - ((M<m || (M===m && D<d)) ? 1 : 0);
}

// ── Champ « Titulaire » des formulaires (compte, actif, dette, compte-titres, assurance-vie, bien) ──
// Masqué tant que le foyer n'a qu'un membre (sauf si l'élément appartient déjà à quelqu'un d'autre).
function foyerChamp(selectId, valeur) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const v = valeur || 'moi';
  sel.innerHTML = foyerMembres().map(m=>`<option value="${esc(m.id)}">${esc(m.prenom)}${m.role!=='moi'?` (${esc(FOYER_ROLES[m.role]||'')})`:''}</option>`).join('')
    + '<option value="commun">Commun (foyer)</option>';
  sel.value = [...sel.options].some(o=>o.value===v) ? v : 'moi';
  const groupe = sel.closest('.form-group');
  if (groupe) groupe.style.display = foyerActif() || v!=='moi' ? '' : 'none';
}
// Écrit le titulaire choisi sur l'objet (rien n'est stocké pour « moi », le défaut).
function foyerAppliquer(obj, selectId) {
  const v = document.getElementById(selectId)?.value || 'moi';
  if (v==='moi' || !(v==='commun' || foyerMembre(v))) delete obj.titulaire; else obj.titulaire = v;
  return obj;
}
const foyerLire = selectId => { const v = document.getElementById(selectId)?.value || 'moi'; return v==='moi' ? undefined : v; };

// Compte joint compté à 100 % pour le foyer (titulaire « commun »).
const jointFoyer = c => !!c && titulaireDe(c)==='commun';

// ═══════════════════════════════════════
//  BILAN PAR PERSONNE (fonctions pures sur state, testées)
// ═══════════════════════════════════════
// Titulaire d'un élément du menu latéral.
function titulaireElement(kind, id) {
  const bien = bid => (state.immoBiens||[]).find(b=>b.id===bid);
  switch (kind) {
    case 'compte': return titulaireDe(state.comptes.find(c=>c.id===id));
    case 'actif':  return titulaireDe(state.actifs.find(a=>a.id===id));
    case 'pea':    return titulaireDe((state.peaComptes||[]).find(c=>c.id===id));
    case 'assv':   return titulaireDe((state.assurancesVie||[]).find(c=>c.id===id));
    case 'bien':   return titulaireDe(bien(id));
    case 'passif': {
      const p = state.passifs.find(x=>x.id===id);
      if (p && p._immoRef && bien(p._immoRef)) return titulaireDe(bien(p._immoRef)); // le crédit suit le bien
      return titulaireDe(p);
    }
  }
  return 'moi';
}
const FOYER_COLONNES = [
  {key:'comptes', label:'Comptes'},
  {key:'epargne', label:'Épargne'},
  {key:'invest',  label:'Placements'},
  {key:'immo',    label:'Immobilier & biens'},
  {key:'dettes',  label:'Dettes'},
];
// {lignes:{titulaire:{comptes, epargne, invest, immo, dettes, net, elements:[…]}}, total}
function foyerBilan() {
  const lignes = {};
  const ligne = t => lignes[t] || (lignes[t] = {comptes:0, epargne:0, invest:0, immo:0, dettes:0, net:0, elements:[]});
  foyerMembres().forEach(m=>ligne(m.id));
  getSidebarAccountGroups().forEach(g=>g.items.forEach(it=>{
    const t = titulaireElement(it.kind, it.id), l = ligne(t);
    const col = g.key==='biens' ? 'immo' : g.key;
    l[col] += it.value; l.net += it.value;
    l.elements.push({...it, groupe:g.key, groupeLabel:g.label});
  }));
  const total = Object.values(lignes).reduce((s,l)=>s+l.net, 0);
  return {lignes, total};
}
// Revenus et dépenses d'une période (préfixe de date 'AAAA-MM' ou 'AAAA') par titulaire du compte de
// l'opération (une opération sans compte est à « moi »). Mêmes règles que le budget (getBudgetOps).
function foyerFlux(prefixe) {
  const par = {};
  const p = t => par[t] || (par[t] = {revenus:0, depenses:0});
  const comptes = Object.fromEntries(state.comptes.map(c=>[c.id, titulaireDe(c)]));
  getBudgetOps().forEach(b=>{
    if (!b.date || !b.date.startsWith(prefixe) || b.date > today()) return;
    const t = b.compteId ? (comptes[b.compteId] || 'moi') : 'moi';
    if (b.type==='revenu') p(t).revenus += b.montant;
    else if (b.type==='depense') p(t).depenses += b.montant;
  });
  return par;
}
// Virements entre personnes du foyer (compte → compte, compte → livret…) sur une période.
// Retourne [{de, vers, montant, ops:[…]}] trié par montant.
function foyerTransferts(prefixe) {
  const poche = ref => {
    const [type, id] = splitPoche(ref);
    if (type==='c') return titulaireDe(state.comptes.find(c=>c.id===id));
    if (type==='a') return titulaireDe(state.actifs.find(a=>a.id===id));
    if (type==='p') return titulaireDe((state.peaComptes||[]).find(c=>c.id===id));
    return null;
  };
  const paires = {};
  state.budget.forEach(b=>{
    if (b.type!=='virement' || !b.date || !b.date.startsWith(prefixe) || b.date > today()) return;
    const src = pocheSrc(b);
    // Épargne automatique (compte → livret, sans destination explicite) : _versementActif désigne le livret.
    const dst = pocheDst(b) || (b._versementActif ? 'a:'+b._versementActif : null);
    if (!src || !dst) return;
    const de = poche(src), vers = poche(dst);
    if (!de || !vers || de===vers) return;
    const k = de+'>'+vers;
    (paires[k] || (paires[k] = {de, vers, montant:0, ops:[]})).montant += b.montant;
    paires[k].ops.push(b);
  });
  return Object.values(paires).sort((a,b)=>b.montant-a.montant);
}
// Versements reçus par les livrets d'une personne depuis le début d'une année (virements vers ses actifs).
function foyerVersementsLivrets(t, annee) {
  const ids = new Set(state.actifs.filter(a=>titulaireDe(a)===t).map(a=>a.id));
  return state.budget.filter(b=>b.type==='virement' && b.date && b.date.startsWith(annee) && b.date<=today()
    && (ids.has(b.actifDestId) || ids.has(b._versementActif))).reduce((s,b)=>s+b.montant, 0);
}

// ═══════════════════════════════════════
//  MEMBRES — ajout, modification, suppression
// ═══════════════════════════════════════
function openFoyerMembre(id) {
  const m = id ? foyerMembre(id) : null;
  document.getElementById('foyerMembreTitle').textContent = m ? `Modifier — ${m.prenom}` : 'Ajouter un membre du foyer';
  document.getElementById('fmEditId').value = m?.id || '';
  document.getElementById('fmPrenom').value = m && !(m.id==='moi' && m.prenom==='Moi') ? m.prenom : '';
  const role = document.getElementById('fmRole');
  role.innerHTML = (m?.id==='moi' ? ['moi'] : ['conjoint','enfant','autre']).map(r=>`<option value="${r}">${FOYER_ROLES[r]}</option>`).join('');
  role.value = m?.role || 'enfant';
  role.disabled = m?.id==='moi';
  document.getElementById('fmNaissance').value = m?.naissance || '';
  document.getElementById('fmDeleteBtn').style.display = m && m.id!=='moi' ? 'inline-block' : 'none';
  foyerRoleChange();
  openModal('modalFoyerMembre');
}
function foyerRoleChange() {
  const role = document.getElementById('fmRole').value;
  document.getElementById('fmNaissanceGroup').style.display = role==='enfant' ? '' : 'none';
}
function saveFoyerMembre() {
  const id = document.getElementById('fmEditId').value;
  const prenom = document.getElementById('fmPrenom').value.trim().slice(0, 40);
  const role = id==='moi' ? 'moi' : document.getElementById('fmRole').value;
  const naissance = role==='enfant' ? document.getElementById('fmNaissance').value : '';
  if (!prenom) { notify('Prénom requis', true); return; }
  if (!FOYER_ROLES[role]) return;
  if (naissance && naissance > today()) { notify('Date de naissance dans le futur', true); return; }
  if (role==='conjoint' && foyerMembres().some(m=>m.role==='conjoint' && m.id!==id)) { notify('Le foyer a déjà un(e) conjoint(e)', true); return; }
  const stock = foyerMembresStock();
  let m = stock.find(x=>x.id===(id||'∅'));
  if (!m) { m = {id: id==='moi' ? 'moi' : uid()}; stock.push(m); }
  Object.assign(m, {prenom, role});
  if (naissance) m.naissance = naissance; else delete m.naissance;
  closeModal('modalFoyerMembre');
  notify(id ? 'Membre modifié' : `${prenom} ajouté(e) au foyer — indiquez-le comme titulaire de ses comptes`);
  renderAll();
}
function deleteFoyerMembre() {
  const id = document.getElementById('fmEditId').value;
  const m = foyerMembre(id);
  if (!m || id==='moi') return;
  const tous = [...state.comptes, ...state.actifs, ...state.passifs, ...(state.peaComptes||[]), ...(state.assurancesVie||[]), ...(state.immoBiens||[])];
  const siens = tous.filter(o=>o.titulaire===id);
  if (!confirm(`Retirer ${m.prenom} du foyer ?` + (siens.length ? `\n\nSes ${siens.length} compte(s) et placement(s) restent dans l'application et passent à « ${nomTitulaire('moi')} ».` : ''))) return;
  siens.forEach(o=>{ delete o.titulaire; });
  state.foyer.membres = foyerMembresStock().filter(x=>x.id!==id);
  closeModal('modalFoyerMembre');
  renderAll();
}
// Titulaire changé depuis la page Famille (liste « à qui appartient ce compte ? »).
function setTitulaireElement(kind, id, t) {
  const listes = {compte:state.comptes, actif:state.actifs, passif:state.passifs, pea:state.peaComptes||[], assv:state.assurancesVie||[], bien:state.immoBiens||[]};
  const o = (listes[kind]||[]).find(x=>x.id===id);
  if (!o) return;
  if (t==='moi' || !(t==='commun' || foyerMembre(t))) delete o.titulaire; else o.titulaire = t;
  renderAll();
}

// ═══════════════════════════════════════
//  RENDU — page Famille
// ═══════════════════════════════════════
let familleChart = null;
function renderFamille() {
  const wrap = document.getElementById('familleContent');
  if (!wrap) return;
  const membres = foyerMembres();
  const chips = `<div class="famille-membres">${membres.map(m=>`<button type="button" class="famille-chip" data-action="foyerMembre" data-id="${esc(m.id)}" title="Modifier">
      <span class="famille-pastille" style="background:${couleurTitulaire(m.id)}">${esc((m.prenom||'?').charAt(0).toUpperCase())}</span>
      <span>${esc(m.prenom)}<span class="famille-role">${m.role==='moi'?'Vous':esc(FOYER_ROLES[m.role])}${m.role==='enfant' && ageAu(m.naissance)!==null?` · ${ageAu(m.naissance)} ans`:''}</span></span></button>`).join('')}
    <button type="button" class="btn btn-sm" data-action="foyerMembre">+ Membre</button></div>`;

  if (!foyerActif()) {
    wrap.innerHTML = chips + `<div class="empty-state"><div class="empty-state-icon">${ic('users')}</div>
      <div class="empty-state-title">Gérez les finances de toute la famille</div>
      <div class="empty-state-text">Ajoutez votre conjoint(e) et vos enfants, puis indiquez à qui appartient chaque compte, livret ou placement.
      Vous verrez le patrimoine, les revenus et les dépenses de chacun, l'épargne des enfants face aux plafonds, et l'argent qui circule entre vous.</div>
      <button class="btn btn-gold" type="button" data-action="foyerMembre" style="margin-top:14px">+ Ajouter un membre</button></div>`;
    return;
  }

  const bilan = foyerBilan();
  const mois = today().slice(0,7), annee = today().slice(0,4);
  const flux = foyerFlux(mois);
  const titulaires = [...membres.map(m=>m.id), 'commun'].filter(t=>t!=='commun' || bilan.lignes.commun);
  const cell = v => `<td class="num${v<0?' red':''}">${Math.abs(v)<0.005 ? '<span class="famille-vide">—</span>' : fmt(v,0)}</td>`;
  const tot = k => titulaires.reduce((s,t)=>s+(bilan.lignes[t]?.[k]||0), 0);
  const totFlux = k => titulaires.reduce((s,t)=>s+(flux[t]?.[k]||0), 0);
  const tableau = `<div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">Patrimoine par personne</span><span class="card-sub" style="margin:0">Mois en cours : ${esc(MOIS_LONG[+mois.slice(5)])}</span></div>
    <div class="table-wrap"><table class="famille-table">
      <thead><tr><th>Personne</th>${FOYER_COLONNES.map(c=>`<th class="num">${c.label}</th>`).join('')}<th class="num">Net</th><th class="num">Revenus du mois</th><th class="num">Dépenses du mois</th></tr></thead>
      <tbody>${titulaires.map(t=>{ const l = bilan.lignes[t] || {}, f = flux[t] || {};
        return `<tr><td class="highlight"><span class="famille-pastille sm" style="background:${couleurTitulaire(t)}"></span> ${esc(nomTitulaire(t))}</td>
          ${FOYER_COLONNES.map(c=>cell(l[c.key]||0)).join('')}<td class="num" style="font-weight:600">${fmt(l.net||0,0)}</td>
          <td class="num green">${f.revenus ? fmt(f.revenus,0) : '<span class="famille-vide">—</span>'}</td><td class="num red">${f.depenses ? fmt(f.depenses,0) : '<span class="famille-vide">—</span>'}</td></tr>`; }).join('')}
      </tbody>
      <tfoot><tr><td>Foyer</td>${FOYER_COLONNES.map(c=>cell(tot(c.key))).join('')}<td class="num" style="font-weight:700">${fmt(bilan.total,0)}</td>
        <td class="num green">${totFlux('revenus') ? fmt(totFlux('revenus'),0) : '<span class="famille-vide">—</span>'}</td><td class="num red">${totFlux('depenses') ? fmt(totFlux('depenses'),0) : '<span class="famille-vide">—</span>'}</td></tr></tfoot>
    </table></div>
    ${comptesJoints().some(c=>!jointFoyer(c)) ? `<p class="form-hint" style="margin-top:8px">${ic('info')} Compte joint compté pour votre seule part : si les comptes de votre conjoint(e) sont suivis ici, mettez son titulaire sur « Commun » pour le compter à 100 %.</p>` : ''}
  </div>`;

  // Enfants : épargne, plafonds des livrets, versements de l'année, majorité.
  const enfants = membres.filter(m=>m.role==='enfant');
  const enfantsHtml = enfants.length ? `<div class="famille-enfants">${enfants.map(m=>{
    const age = ageAu(m.naissance);
    const livrets = state.actifs.filter(a=>titulaireDe(a)===m.id && (a.category==='liquide' || a.category==='semiliquide'));
    const autres = (bilan.lignes[m.id]?.elements||[]).filter(e=>!(e.kind==='actif' && livrets.some(a=>a.id===e.id)));
    const verse = foyerVersementsLivrets(m.id, annee);
    const majorite = m.naissance ? ajouterAns(m.naissance, 18) : null;
    const aLivretJeune = livrets.some(a=>enveloppeActif(a)==='livretJeune');
    const conseil = age!==null && age>=12 && age<25 && !aLivretJeune
      ? `<div class="form-hint">${ic('info')} De 12 à 25 ans, ${esc(m.prenom)} peut ouvrir un Livret Jeune (plafond 1 600 €).</div>` : '';
    return `<div class="card famille-enfant">
      <div class="card-header"><span class="card-title"><span class="famille-pastille sm" style="background:${couleurTitulaire(m.id)}"></span> ${esc(m.prenom)}</span>
        <span class="card-sub" style="margin:0">${age!==null?`${age} ans`:'âge non renseigné'}${majorite?` · majeur(e) le ${fmtDateFr(majorite)}`:''}</span></div>
      <div class="famille-enfant-total">${fmt(bilan.lignes[m.id]?.net||0)}<span>versé cette année : ${fmt(verse,0)}</span></div>
      ${livrets.map(a=>{ const env = enveloppeActif(a), plaf = env ? ENVELOPPES[env].plafond : 0, pct = plaf ? Math.min(100, (a.valeur||0)/plaf*100) : 0;
        return `<div class="famille-livret"><div class="famille-livret-head"><span>${esc(a.label)}</span><span>${fmt(a.valeur||0,0)}${plaf?` <span class="famille-vide">/ ${fmt(plaf,0)}</span>`:''}</span></div>
          ${plaf ? `<div class="assv-barre famille-barre"><span style="width:${pct}%;background:${pct>=100?'var(--red)':couleurTitulaire(m.id)}"></span></div>` : ''}</div>`; }).join('')
        || `<div class="form-hint">Aucun livret au nom de ${esc(m.prenom)} : choisissez-le comme titulaire dans la fiche d'un livret.</div>`}
      ${autres.map(e=>`<div class="famille-livret-head" style="margin-top:6px"><span>${esc(e.label)} <span class="famille-vide">${esc(e.groupeLabel)}</span></span><span>${fmt(e.value,0)}</span></div>`).join('')}
      ${conseil}
      ${(()=>{ const r = argentPocheDe(m.id);
        return `<div class="famille-poche">${r ? `${ic('repeat')} Argent de poche : <strong>${fmt(r.montant)}</strong> le ${r.jour||1} · ${r.compteDestId ? `vers « ${esc(compteLabel(r.compteDestId))} »` : 'en espèces'}` : ''}
          <button type="button" class="btn btn-sm" data-action="argentPoche" data-id="${esc(m.id)}">${r ? 'Modifier' : '+ Argent de poche'}</button></div>`; })()}
    </div>`; }).join('')}</div>` : '';

  // Argent entre les membres (mois en cours et année).
  const trMois = foyerTransferts(mois), trAn = foyerTransferts(annee);
  const ligneTr = p => `<div class="famille-tr"><span><span class="famille-pastille sm" style="background:${couleurTitulaire(p.de)}"></span> ${esc(nomTitulaire(p.de))}
      ${ic('chevron-right')} <span class="famille-pastille sm" style="background:${couleurTitulaire(p.vers)}"></span> ${esc(nomTitulaire(p.vers))}</span>
      <span class="famille-tr-val">${fmt(p.montant)} <span class="famille-vide">· ${p.ops.length} virement${p.ops.length>1?'s':''}</span></span></div>`;
  const transferts = `<div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">Argent entre vous</span><span class="card-sub" style="margin:0">virements d'un compte ou livret à celui d'un autre membre</span></div>
    <div class="grid-2">
      <div><div class="micro-label">${esc(MOIS_LONG[+mois.slice(5)])}</div>${trMois.map(ligneTr).join('') || '<div class="form-hint">Aucun virement entre membres ce mois-ci.</div>'}</div>
      <div><div class="micro-label">Année ${annee}</div>${trAn.map(ligneTr).join('') || '<div class="form-hint">Aucun virement entre membres cette année.</div>'}</div>
    </div></div>`;

  // À qui appartient chaque compte : liste éditable, groupée par type.
  const options = sel => [...membres.map(m=>[m.id, m.prenom]), ['commun','Commun']]
    .map(([v,l])=>`<option value="${esc(v)}"${v===sel?' selected':''}>${esc(l)}</option>`).join('');
  const editable = it => it.kind!=='pea' || it.id;
  const groupes = getSidebarAccountGroups();
  const attribution = `<div class="card">
    <div class="card-header"><span class="card-title">À qui appartient chaque compte ?</span><span class="card-sub" style="margin:0">aussi modifiable dans la fiche de chaque compte</span></div>
    <div class="famille-attrib">${groupes.map(g=>`<div class="famille-attrib-groupe"><div class="micro-label">${ic(g.icon)} ${esc(g.label)}</div>
      ${g.items.filter(editable).map(it=>{ const t = titulaireElement(it.kind, it.id);
        const herite = it.kind==='passif' && state.passifs.find(p=>p.id===it.id)?._immoRef;
        return `<div class="famille-attrib-ligne"><span class="famille-attrib-nom">${esc(it.label)}</span><span class="famille-attrib-val">${fmt(it.value,0)}</span>
          ${herite ? `<span class="famille-vide" title="Le crédit suit le titulaire du bien">${esc(nomTitulaire(t))} (bien)</span>`
            : `<select data-action="foyerTitulaire" data-action-event="change" data-kind="${esc(it.kind)}" data-id="${esc(it.id)}" aria-label="Titulaire de ${esc(it.label)}">${options(t)}</select>`}</div>`; }).join('')}
    </div>`).join('')}</div></div>`;

  // Évolution du patrimoine de chacun (instantanés quotidiens, depuis l'ajout des membres du foyer).
  const histo = (state.patrimoineHistory||[]).filter(p=>p.parTitulaire && typeof p.parTitulaire==='object');
  const evolution = `<div class="card" style="margin-bottom:16px">
    <div class="card-header"><span class="card-title">Évolution par personne</span><span class="card-sub" style="margin:0">patrimoine net de chacun, relevé chaque jour d'ouverture de l'application</span></div>
    ${histo.length>=2 ? '<div class="chart-wrap" style="height:240px"><canvas id="chartFamille"></canvas></div>'
      : `<p class="form-hint">${ic('info')} L'historique se construit à partir d'aujourd'hui : la courbe apparaîtra après quelques jours.</p>`}
  </div>`;

  const echeancier = `<div class="card" style="margin-bottom:16px"><div class="card-header"><span class="card-title">Échéancier du foyer</span><span class="card-sub" style="margin:0">prélèvements, versements et revenus prévus sur tous les comptes</span></div><div id="familleEcheancier"></div></div>`;
  wrap.innerHTML = chips + tableau + echeancier + evolution + enfantsHtml + transferts + attribution;
  renderEcheancier('familleEcheancier');

  if (familleChart) { familleChart.destroy(); familleChart = null; }
  const cv = document.getElementById('chartFamille');
  if (cv && typeof Chart!=='undefined') {
    const cs = getComputedStyle(document.documentElement), coul = v => v.startsWith('var(') ? (cs.getPropertyValue(v.slice(4,-1)).trim() || '#888') : v;
    const series = titulaires.filter(t=>histo.some(p=>p.parTitulaire[t]!==undefined));
    familleChart = new Chart(cv.getContext('2d'), {type:'line',
      data:{labels:histo.map(p=>fmtDateFr(p.date)), datasets:series.map(t=>({label:nomTitulaire(t), data:histo.map(p=>p.parTitulaire[t] ?? null),
        borderColor:coul(couleurTitulaire(t)), backgroundColor:coul(couleurTitulaire(t)), pointRadius:histo.length>40?0:2, tension:.25, spanGaps:true}))},
      options:{responsive:true, maintainAspectRatio:false, interaction:{mode:'index', intersect:false},
        plugins:{legend:{labels:{boxWidth:10, color:coul('var(--text2)')}}, tooltip:{callbacks:{label:c=>`${c.dataset.label} : ${fmt(c.parsed.y,0)}`}}},
        scales:{x:{ticks:{color:coul('var(--text3)'), maxTicksLimit:8}, grid:{display:false}},
          y:{ticks:{color:coul('var(--text3)'), callback:v=>Math.abs(v)>=1000 ? `${Math.round(v/1000)} k€` : `${v} €`}}}}});
  }
}

// ═══════════════════════════════════════
//  ÉCHÉANCIER DU FOYER — prochains mouvements de tous les comptes (js/prevision.js getMouvementsFuturs) :
//  opérations datées, récurrents (dont argent de poche), épargne programmée, versements d'assurance-vie,
//  mensualités de crédit. Un virement entre deux comptes suivis n'apparaît qu'une fois (« A → B »).
// ═══════════════════════════════════════
let echeancierHorizon = 30;
function echeancierLignes(n) {
  const fin = addDaysIso(today(), n);
  const mvts = getMouvementsFuturs(fin), lignes = [], pris = new Set();
  mvts.forEach((m, i)=>{
    if (pris.has(i)) return;
    // Virement interne : la sortie et l'entrée de même libellé, même date et même montant forment une ligne.
    const j = mvts.findIndex((x, k)=>k!==i && !pris.has(k) && x.date===m.date && x.label===m.label && Math.abs(x.delta+m.delta)<0.005 && x.compteId!==m.compteId);
    if (j>=0) {
      pris.add(i); pris.add(j);
      const src = m.delta<0 ? m : mvts[j], dst = m.delta<0 ? mvts[j] : m;
      lignes.push({date:m.date, label:m.label, src:src.compteId, dst:dst.compteId, montant:Math.abs(m.delta), interne:true});
    } else {
      pris.add(i);
      lignes.push({date:m.date, label:m.label, src:m.delta<0 ? m.compteId : null, dst:m.delta>0 ? m.compteId : null, montant:Math.abs(m.delta), interne:false});
    }
  });
  return lignes.sort((a,b)=>a.date.localeCompare(b.date) || b.montant-a.montant);
}
function renderEcheancierComptes() { renderEcheancier('comptesEcheancier'); }
function renderEcheancier(elId) {
  const el = document.getElementById(elId);
  if (!el) return;
  const lignes = echeancierLignes(echeancierHorizon), foyer = foyerActif();
  const sorties = lignes.filter(l=>!l.interne && l.src).reduce((s,l)=>s+l.montant, 0);
  const entrees = lignes.filter(l=>!l.interne && l.dst).reduce((s,l)=>s+l.montant, 0);
  const qui = id => { if (!foyer || !id) return ''; const t = titulaireDe(state.comptes.find(c=>c.id===id));
    return `<span class="famille-pastille sm" style="background:${couleurTitulaire(t)}" title="${esc(nomTitulaire(t))}"></span> `; };
  const cpt = id => id ? `${qui(id)}${esc(compteLabel(id))}` : '';
  const tabs = [30,60].map(h=>`<button type="button" class="month-tab${echeancierHorizon===h?' active':''}" data-action="echeancierHorizon" data-h="${h}">${h} j</button>`).join('');
  el.innerHTML = `<div class="echeancier-head"><span class="card-sub" style="margin:0">${lignes.length} échéance${lignes.length>1?'s':''} · sorties <strong class="red">${fmt(sorties,0)}</strong> · entrées <strong class="green">${fmt(entrees,0)}</strong></span>
      <div class="month-tabs" style="margin:0">${tabs}</div></div>
    ${lignes.length ? `<div class="table-wrap"><table class="echeancier-table"><thead><tr><th>Date</th><th>Échéance</th><th>Compte</th><th class="num">Montant</th></tr></thead><tbody>
      ${lignes.map(l=>`<tr><td style="white-space:nowrap">${esc(fmtDateFr(l.date))}</td><td>${esc(l.label||'—')}</td>
        <td>${l.interne ? `${cpt(l.src)} ${ic('chevron-right')} ${cpt(l.dst)}` : cpt(l.src || l.dst)}</td>
        <td class="num ${l.interne?'':l.src?'red':'green'}">${l.interne?'':l.src?'−':'+'}${fmt(l.montant)}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="form-hint">Rien de prévu sur cette période : ajoutez vos dépenses et revenus fixes en opérations récurrentes.</p>'}`;
}

// ═══════════════════════════════════════
//  ARGENT DE POCHE — versement mensuel à un enfant, enregistré comme une opération récurrente (r.argentPoche =
//  id de l'enfant), donc généré, anticipé dans le solde prévu et l'échéancier comme les autres récurrents.
//  Différence avec un virement classique : la destination décide de ce que compte le budget.
//    · vers un compte de l'enfant suivi ici : virement (ni dépense ni revenu) ; ce que l'enfant dépense ensuite
//      sur son compte est compté au moment où il le dépense (budgétable avec une ligne à son nom) ;
//    · en espèces ou vers un compte non suivi : dépense « Argent de poche », car l'argent sort du foyer suivi.
// ═══════════════════════════════════════
const CATEG_ARGENT_POCHE = 'Argent de poche';
const argentPocheDe = id => getRecurrents().find(r=>r.argentPoche===id) || null;
function assurerCategorieDepense(nom, couleur) {
  if (CATEG_DEPENSE.includes(nom)) return;
  const cats = ensureCategState();
  const i = cats.depense.findIndex(c=>c.nom===CATEG_REPLI);
  cats.depense.splice(i<0 ? cats.depense.length : i, 0, {nom, couleur, desc:'Versé aux enfants (js/foyer.js)'});
  applyCategories();
}
function openArgentPoche(enfantId) {
  const m = foyerMembre(enfantId); if (!m) return;
  const r = argentPocheDe(enfantId);
  document.getElementById('apocheEnfant').value = enfantId;
  document.getElementById('apocheTitle').textContent = `Argent de poche — ${m.prenom}`;
  document.getElementById('apocheMontant').value = r?.montant || '';
  document.getElementById('apocheJour').value = r?.jour || 1;
  const comptes = state.comptes.filter(c=>titulaireDe(c)!==enfantId);
  document.getElementById('apocheSource').innerHTML = comptes.map(c=>`<option value="${esc(c.id)}">${esc(c.label)}${foyerActif()?` (${esc(nomTitulaire(titulaireDe(c)))})`:''}</option>`).join('');
  if (r?.compteId) document.getElementById('apocheSource').value = r.compteId;
  const siens = state.comptes.filter(c=>titulaireDe(c)===enfantId);
  document.getElementById('apocheDest').innerHTML = siens.map(c=>`<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')
    + '<option value="">Espèces / compte non suivi ici</option>';
  document.getElementById('apocheDest').value = r ? (r.compteDestId || '') : (siens[0]?.id || '');
  document.getElementById('apocheStop').style.display = r ? 'inline-block' : 'none';
  argentPocheAide();
  openModal('modalArgentPoche');
}
function argentPocheAide() {
  const dest = document.getElementById('apocheDest').value;
  const c = dest && state.comptes.find(x=>x.id===dest);
  document.getElementById('apocheAide').textContent = !c
    ? `Compté comme une dépense « ${CATEG_ARGENT_POCHE} » du foyer : l'argent sort des comptes suivis.`
    : compteHorsBudget(c)
      ? `Virement vers « ${c.label} ». Ce compte est hors budget : ce que l'enfant en dépensera ne sera pas compté (incluez-le dans le budget pour le suivre).`
      : `Virement vers « ${c.label} » : ni dépense ni revenu. Ce que l'enfant dépense ensuite est compté sur son compte (une ligne de budget à son nom permet de le suivre).`;
}
function saveArgentPoche() {
  const enfantId = document.getElementById('apocheEnfant').value, m = foyerMembre(enfantId);
  if (!m) return;
  const montant = centimes(parseFloat(document.getElementById('apocheMontant').value)||0);
  const jour = clampJourMois(document.getElementById('apocheJour').value);
  const src = document.getElementById('apocheSource').value;
  const dest = document.getElementById('apocheDest').value || null;
  if (!(montant>0)) { notify('Montant requis', true); return; }
  if (!src) { notify('Choisissez le compte qui verse', true); return; }
  if (!dest) assurerCategorieDepense(CATEG_ARGENT_POCHE, '#f59e0b');
  const prev = argentPocheDe(enfantId);
  // Premier mois : celui-ci si le jour n'est pas passé, sinon le suivant (rien n'est créé rétroactivement).
  const nowYm = today().slice(0,7), depart = prev ? `${prev.fromYear}-${pad2(prev.fromMonth)}` : (dateEcheance(nowYm, jour) >= today() ? nowYm : nextYm(nowYm));
  const rec = {id: prev?.id || ('rec_'+uid()), label:`Argent de poche ${m.prenom}`, type: dest ? 'virement' : 'depense',
    compteId:src, compteDestId:dest, categ: dest ? CATEG_TRANSFERT : CATEG_ARGENT_POCHE, montant, jour,
    fromYear:+depart.slice(0,4), fromMonth:+depart.slice(5,7), toYear:null, toMonth:null,
    lastSyncYm: prev?.lastSyncYm || null, argentPoche: enfantId};
  // Modification : les mois déjà versés restent tels quels, le nouveau montant vaut pour la suite.
  if (prev) state.recurrents = getRecurrents().map(r=>r.id===prev.id ? rec : r); else getRecurrents().push(rec);
  runAutoSync();
  closeModal('modalArgentPoche');
  notify(`Argent de poche de ${m.prenom} : ${fmt(montant)} le ${jour} de chaque mois`);
  renderAll();
}
function stopArgentPoche() {
  const r = argentPocheDe(document.getElementById('apocheEnfant').value);
  if (!r || !confirm('Arrêter l\'argent de poche ? Les versements déjà faits sont conservés.')) return;
  state.recurrents = getRecurrents().filter(x=>x.id!==r.id);
  state.budget.forEach(b=>{ if (b._recId===r.id) { delete b._recId; delete b._ym; } });
  closeModal('modalArgentPoche');
  renderAll();
}

enregistrerActions({
  echeancierHorizon: el => { echeancierHorizon = +el.dataset.h===60 ? 60 : 30; renderEcheancier('familleEcheancier'); renderEcheancier('comptesEcheancier'); },
  argentPoche:       el => openArgentPoche(el.dataset.id),
});
enregistrerActions({
  foyerMembre:    el => openFoyerMembre(el.dataset.id),
  foyerTitulaire: el => setTitulaireElement(el.dataset.kind, el.dataset.id, el.value),
});
