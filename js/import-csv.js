// ═══════════════════════════════════════
//  IMPORT CSV de relevés bancaires → opérations du Budget
//
//  Traitement 100 % local : le fichier est lu dans le navigateur (FileReader), jamais envoyé
//  à un service tiers. Seules les opérations que vous validez entrent dans vos données.
//  Garde-fous :
//   - taille et nombre de lignes plafonnés ;
//   - texte importé nettoyé (caractères de contrôle, < >) ET échappé à l'affichage ;
//   - aperçu obligatoire avant tout import, rien n'est écrit sans validation ;
//   - détection des doublons (réimporter le même mois ne duplique rien) ;
//   - « Annuler le dernier import » pour revenir en arrière.
// ═══════════════════════════════════════
const CSV_MAX_BYTES = 5*1024*1024;
const CSV_MAX_ROWS = 5000;
let csvImport = null; // {table, delim, headerIdx, rows, invalid, manual, toggle}

// ── Fonctions pures (testables) ──
function normTxt(s) {
  return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ').trim();
}
// Les exports bancaires français sont souvent en Windows-1252 : UTF-8 strict d'abord, repli sinon.
function csvDecode(buf) {
  try { return new TextDecoder('utf-8',{fatal:true}).decode(buf).replace(/^\uFEFF/,''); }
  catch (e) { return new TextDecoder('windows-1252').decode(buf); }
}
function csvDetectDelim(text) {
  const lines = text.split(/\r?\n/).filter(l=>l.trim()).slice(0,12);
  let best = ';', bestScore = 0;
  [';','\t',',','|'].forEach(d=>{
    const counts = lines.map(l=>l.split(d).length-1).sort((a,b)=>a-b);
    const median = counts[Math.floor(counts.length/2)] || 0;
    if (median > bestScore) { best = d; bestScore = median; }
  });
  return best;
}
function csvParse(text, delim) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i=0; i<text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i+1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i+1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
      if (rows.length > CSV_MAX_ROWS + 50) break;
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r=>r.some(c=>String(c).trim()!==''));
}
// fmt : 'dmy' (JJ/MM/AAAA, banques françaises, par défaut) ou 'mdy' (MM/JJ/AAAA, format américain).
// Les dates AAAA-MM-JJ sont lues de la même façon dans les deux cas.
function csvParseDate(s, fmt) {
  s = String(s||'').trim(); let m, y, mo, d;
  if ((m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/))) { y=+m[1]; mo=+m[2]; d=+m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4}|\d{2})(?!\d)/))) {
    if (fmt==='mdy') { mo=+m[1]; d=+m[2]; } else { d=+m[1]; mo=+m[2]; }
    y=+m[3]; if (m[3].length===2) y+=2000;
  }
  else return null;
  const dt = new Date(y, mo-1, d);
  if (dt.getFullYear()!==y || dt.getMonth()!==mo-1 || dt.getDate()!==d) return null;
  if (y < 2000 || y > new Date().getFullYear()+1) return null;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}
function csvParseAmount(s) {
  let t = String(s||'').replace(/[\s\u00a0€$]|EUR/gi,'').replace(/\u2212/g,'-');
  if (!t) return null;
  let neg = false;
  if (/^\(.*\)$/.test(t)) { neg = true; t = t.slice(1,-1); }
  const hasC = t.includes(','), hasD = t.includes('.');
  if (hasC && hasD) t = t.lastIndexOf(',') > t.lastIndexOf('.') ? t.replace(/\./g,'').replace(',','.') : t.replace(/,/g,'');
  else if (hasC) t = t.replace(',','.');
  if (!/^[+-]?\d+(\.\d+)?$/.test(t)) return null;
  const v = centimes(parseFloat(t));
  return neg ? -v : v;
}
function csvCleanLabel(s, max) {
  return String(s||'').replace(/[\u0000-\u001f\u007f<>]/g,' ').replace(/\s+/g,' ').trim().slice(0, max||140);
}
const CSV_DETAIL_MAX = 300;
// Format des dates d'une colonne : un premier nombre > 12 ne peut être qu'un jour (JJ/MM), un second > 12
// qu'un jour au format américain (MM/JJ). Sans indice (tous les nombres ≤ 12), JJ/MM, l'usage des banques françaises.
function csvDetectDateFmt(values) {
  let dmy = false, mdy = false;
  values.forEach(v=>{
    const m = String(v||'').trim().match(/^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4}|\d{2})(?!\d)/);
    if (!m) return;
    if (+m[1] > 12) dmy = true;
    if (+m[2] > 12) mdy = true;
  });
  return mdy && !dmy ? 'mdy' : 'dmy';
}
function csvKey(compteId, date, type, montant, label) {
  return [compteId||'', date, type, Number(montant).toFixed(2), normTxt(label)].join('|');
}
// Ligne d'en-tête : la 1re ligne (parmi les 20 premières) qui mentionne une date ET un montant/libellé ;
// sinon la ligne 0. Les éventuelles lignes de préambule de la banque sont ainsi ignorées.
function csvFindHeader(table) {
  for (let i=0; i<Math.min(20,table.length); i++) {
    const n = table[i].map(normTxt);
    if (n.some(c=>/date/.test(c)) && n.some(c=>/libell|montant|debit|credit|description|operation/.test(c))) return {idx:i, hasHeader:true};
  }
  return {idx:0, hasHeader: !table[0] || !table[0].some(c=>csvParseDate(c)!==null || csvParseDate(c,'mdy')!==null)};
}
function csvGuessColumns(table, headerIdx, hasHeader) {
  const ncol = Math.max(...table.slice(0,30).map(r=>r.length));
  const g = {date:-1, label:-1, detail:-1, debit:-1, credit:-1, montant:-1};
  if (hasHeader) {
    const n = (table[headerIdx]||[]).map(normTxt);
    const find = (re, not) => n.findIndex(c=>re.test(c) && !(not && not.test(c)));
    g.date = find(/date.*operation|operation.*date/); if (g.date<0) g.date = find(/date/, /valeur/); if (g.date<0) g.date = find(/date/);
    g.label = find(/libell|description|intitul|detail|reference|nom/, /date/);
    // Détail d'écriture (motif, référence SEPA…) : une seconde colonne de texte, distincte du libellé
    g.detail = n.findIndex((c,i)=>i!==g.label && /detail|complement|information|motif|description|reference|libelle (long|complet)/.test(c) && !/date/.test(c));
    g.debit = find(/debit/); g.credit = find(/credit/);
    if (g.debit<0 && g.credit<0) g.montant = find(/montant|amount|somme/);
  }
  if (g.date<0 || (g.debit<0 && g.credit<0 && g.montant<0)) { // repli : analyse des données
    const sample = table.slice(hasHeader?headerIdx+1:headerIdx, (hasHeader?headerIdx+1:headerIdx)+10);
    for (let c=0;c<ncol;c++) {
      const col = sample.map(r=>r[c]);
      if (g.date<0 && col.length && col.every(v=>csvParseDate(v)!==null || csvParseDate(v,'mdy')!==null)) g.date = c;
      else if (g.montant<0 && g.debit<0 && g.credit<0 && col.length && col.every(v=>csvParseAmount(v)!==null)) g.montant = c;
    }
  }
  if (g.label<0) {
    // Colonnes de texte (hors date et montants, hors codes courts comme « EUR ») : la plus à gauche est le
    // libellé ; une autre nettement plus longue est le détail d'écriture (motif, créancier, référence).
    const debut = hasHeader ? headerIdx+1 : headerIdx;
    const lignes = table.slice(debut, debut+10);
    const texte = [];
    for (let c=0;c<ncol;c++) {
      if ([g.date,g.debit,g.credit,g.montant].includes(c)) continue;
      const vals = lignes.map(r=>String(r[c]||'').trim()).filter(Boolean);
      if (!vals.length || vals.every(v=>csvParseAmount(v)!==null)) continue;
      const moy = vals.reduce((s,v)=>s+v.length,0) / vals.length;
      if (moy >= 4) texte.push({c, moy});
    }
    if (texte.length) {
      g.label = texte[0].c;
      const autre = texte.slice(1).sort((a,b)=>b.moy-a.moy)[0];
      if (autre && g.detail<0 && autre.moy > texte[0].moy) g.detail = autre.c;
    }
  }
  return g;
}

// ── Interface ──
function csvCategOptions(type, selected) {
  const list = type==='depense' ? CATEG_DEPENSE : CATEG_REVENU;
  return list.map(c=>`<option value="${esc(c)}"${c===selected?' selected':''}>${esc(c)}</option>`).join('');
}
// Catégorie proposée (règles, habitudes, dictionnaire d'enseignes : js/categ-auto.js).
const csvAutoCateg = (label, type, detail='', idx=null) => categSuggeree(label, detail, type, idx).categ;

// Motif proposé pour une règle créée depuis une ligne : le créancier d'un prélèvement SEPA (« DE: SFR »),
// sinon les premiers mots distinctifs du libellé, sans les mots génériques des banques (CARTE, PRLV, VIR…),
// les dates, références et numéros de carte.
const CSV_MOTS_GENERIQUES = new Set(['carte','cb','paiement','achat','prlv','prelevement','prelev','europe','europeen','sepa','vir','virement',
  'recu','emis','inst','instantane','de','du','des','le','la','les','a','au','en','sur','par','pour','ref','motif','id','retrait','dab','frais',
  'commission','facture','echeance','remise','cheque','chq','avoir','web','www','sa','sas','sarl','fr','x']);
function csvSuggestMotif(label, detail) {
  const cred = String(detail||'').match(/\bDE\s*:\s*([^:]+?)\s+(?:ID|MOTIF|REF)\s*:/i) || String(label||'').match(/\bDE\s*:\s*([^:]+?)(?:\s+(?:ID|MOTIF|REF)\s*:|$)/i);
  if (cred && normTxt(cred[1]).length>=2) return cred[1].trim().slice(0,60);
  const mots = String(label||'').split(/[\s*\/,;:()]+/).filter(m=>{
    const n = normTxt(m);
    return n.length>=2 && !CSV_MOTS_GENERIQUES.has(n) && !/\d/.test(n);
  });
  const motif = mots.slice(0, 2).join(' ');
  return (motif || String(label||'').trim()).slice(0,60);
}
// Lignes du fichier qu'une règle (motif, type) classerait : même recherche que csvAutoCateg (libellé + détail).
function csvLignesConcernees(motif, type) {
  const m = normTxt(motif);
  if (m.length<2 || !csvImport) return [];
  return csvImport.rows.filter(r=>r.type===type && normTxt(`${r.label} ${r.detail||''}`).includes(m));
}

function openImportCsv() {
  csvImport = null;
  populateCompteSelects();
  if (state.comptes.length===1) document.getElementById('csvCompte').value = state.comptes[0].id;
  document.getElementById('csvFile').value = '';
  document.getElementById('csvFileName').textContent = '';
  document.getElementById('csvMapping').style.display = 'none';
  document.getElementById('csvSummary').textContent = '';
  document.getElementById('csvPreview').innerHTML = '';
  document.getElementById('csvConfirmBtn').disabled = true;
  document.getElementById('csvConfirmBtn').textContent = 'Importer';
  csvRulesRender();
  csvUndoButtonState();
  openModal('modalImportCsv');
}

function csvOnFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > CSV_MAX_BYTES) { notify('Fichier trop volumineux (5 Mo maximum)', true); event.target.value=''; return; }
  document.getElementById('csvFileName').textContent = file.name;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const text = csvDecode(e.target.result);
      const delim = csvDetectDelim(text);
      const table = csvParse(text, delim);
      if (table.length < 2) { notify('Fichier vide ou illisible', true); return; }
      const {idx, hasHeader} = csvFindHeader(table);
      const g = csvGuessColumns(table, idx, hasHeader);
      csvImport = {table, delim, headerIdx:idx, rows:[], invalid:0, manual:{}, toggle:{}};
      const ncol = Math.max(...table.slice(0,30).map(r=>r.length));
      const head = hasHeader ? table[idx] : [];
      const opts = '<option value="">— aucune —</option>' + Array.from({length:ncol},(_,i)=>`<option value="${i}">${esc(`Col. ${i+1}${head[i]?' — '+String(head[i]).slice(0,28):''}`)}</option>`).join('');
      [['csvColDate',g.date],['csvColLabel',g.label],['csvColDetail',g.detail],['csvColMontant',g.montant],['csvColDebit',g.debit],['csvColCredit',g.credit]].forEach(([id,v])=>{
        const el = document.getElementById(id); el.innerHTML = opts; el.value = v>=0 ? String(v) : '';
      });
      document.getElementById('csvHasHeader').checked = hasHeader;
      document.getElementById('csvDateFmt').value = 'auto';
      document.getElementById('csvMapping').style.display = 'block';
      csvRebuild();
    } catch (err) {
      console.error(err);
      notify('Impossible de lire ce fichier', true);
    }
  };
  reader.readAsArrayBuffer(file);
}

// ── Virements déjà enregistrés ──
// Sur le relevé, un virement est une ligne débit ou crédit ordinaire ; ici c'est une opération « virement »
// (épargne automatique, assurance-vie, achat de titres, virement saisi…) au libellé différent. On les rapproche par
// compte, sens, montant et date à CSV_VIREMENT_JOURS près (week-end, délai de banque). Un virement enregistré ne
// correspond qu'à une seule ligne : d'abord celle dont le libellé évoque un virement, puis la plus proche en date.
// Un paiement par carte ou un retrait d'espèces n'est jamais un virement. Les dividendes crédités, eux aussi créés
// par l'application, suivent la même règle.
const CSV_VIREMENT_JOURS = 5;
const CSV_LIBELLE_VIREMENT = /\b(vir|virt|virement|versement|epargne|livret|ldds?|lep|pel|pea|cto|assurance vie|prlv|prelevement|dividendes?|coupons?)\b/;
const CSV_LIBELLE_CARTE = /\b(cb|carte|retrait|dab)\b/;
function csvRapprocherVirements(rows, compteId) {
  if (!compteId) return;
  const connus = [];
  state.budget.forEach(b=>{
    if (!b.date) return;
    if (b.type==='virement' && b.compteId===compteId) connus.push({b, type:'depense'});
    if ((b.type==='virement' && b.compteDestId===compteId) || (b._peaDivId && b.compteId===compteId)) connus.push({b, type:'revenu'});
  });
  if (!connus.length) return;
  const paires = [];
  rows.forEach(r=>{
    if (r.dup || r.dupRec) return;
    const lib = normTxt(`${r.label} ${r.detail||''}`);
    if (CSV_LIBELLE_CARTE.test(lib)) return;
    const evoque = CSV_LIBELLE_VIREMENT.test(lib) ? 0 : 1;
    connus.forEach(v=>{
      if (v.type!==r.type || Math.abs(v.b.montant - r.montant) > 0.004) return;
      const ecart = Math.abs(joursEntre(v.b.date, r.date));
      if (ecart <= CSV_VIREMENT_JOURS) paires.push({r, v, evoque, ecart});
    });
  });
  paires.sort((a,b)=>a.evoque-b.evoque || a.ecart-b.ecart);
  const pris = new Set();
  paires.forEach(({r, v})=>{ if (!r.dupVir && !pris.has(v)) { r.dupVir = v.b.label || 'Virement'; pris.add(v); } });
}

function csvRebuild() {
  const c = csvImport;
  if (!c) return;
  const col = id => { const v = document.getElementById(id).value; return v==='' ? -1 : parseInt(v); };
  const iDate=col('csvColDate'), iLabel=col('csvColLabel'), iDetail=col('csvColDetail'), iMont=col('csvColMontant'), iDeb=col('csvColDebit'), iCred=col('csvColCredit');
  const compteId = document.getElementById('csvCompte').value || null;
  const start = document.getElementById('csvHasHeader').checked ? c.headerIdx+1 : 0;
  const choixFmt = document.getElementById('csvDateFmt').value;
  const fmtDate = choixFmt==='auto' ? csvDetectDateFmt(iDate>=0 ? c.table.slice(start).map(r=>r[iDate]) : []) : choixFmt;
  const fmtInfo = document.getElementById('csvDateFmtInfo');
  if (fmtInfo) fmtInfo.textContent = choixFmt==='auto' ? `Détecté : ${fmtDate==='mdy' ? 'MM/JJ/AAAA' : 'JJ/MM/AAAA'}` : '';

  // Opérations déjà présentes (même compte) : pour repérer doublons et opérations déjà générées par un récurrent
  const existing = {}, recKeys = new Set();
  state.budget.forEach(b=>{
    if ((b.compteId||null) !== compteId) return;
    const k = csvKey(compteId, b.date, b.type, b.montant, b.label);
    existing[k] = (existing[k]||0) + 1;
    // Opérations créées automatiquement (récurrents, prélèvement d'un crédit) : la même ligne du relevé est un doublon.
    if (b._recId || b._creditId) recKeys.add([b.type, Number(b.montant).toFixed(2), b.date.slice(0,7)].join('|'));
  });

  const rows = []; let invalid = 0; const seen = {};
  const habitudes = categIndexHistorique();
  c.table.slice(start).forEach((r, k)=>{
    const i = start + k;
    const date = iDate>=0 ? csvParseDate(r[iDate], fmtDate) : null;
    let type = null, montant = null;
    if (iMont >= 0) {
      const v = csvParseAmount(r[iMont]);
      if (v !== null && v !== 0) { type = v<0 ? 'depense' : 'revenu'; montant = Math.abs(v); }
    } else {
      const d = iDeb>=0 ? csvParseAmount(r[iDeb]) : null, cr = iCred>=0 ? csvParseAmount(r[iCred]) : null;
      if (d) { type = 'depense'; montant = Math.abs(d); }
      else if (cr) { type = 'revenu'; montant = Math.abs(cr); }
    }
    if (!date || !type || rows.length >= CSV_MAX_ROWS) { invalid++; return; }
    const label = csvCleanLabel(iLabel>=0 ? r[iLabel] : '') || 'Opération importée';
    let detail = iDetail>=0 && iDetail!==iLabel ? csvCleanLabel(r[iDetail], CSV_DETAIL_MAX) : '';
    if (normTxt(detail)===normTxt(label)) detail = '';
    const key = csvKey(compteId, date, type, montant, label); // le détail n'entre pas dans la clé : imports passés reconnus
    seen[key] = (seen[key]||0) + 1;
    const dup = seen[key] <= (existing[key]||0);
    const dupRec = !dup && recKeys.has([type, montant.toFixed(2), date.slice(0,7)].join('|'));
    const sug = categSuggeree(label, detail, type, habitudes);
    rows.push({i, date, label, detail, type, montant, dup, dupRec, auto:sug.categ, source:sug.source});
  });
  csvRapprocherVirements(rows, compteId);
  c.rows = rows; c.invalid = invalid;
  csvRenderPreview();
}

// Origine de la catégorie proposée, tant qu'elle n'a pas été changée à la main.
function csvSourceBadge(r) {
  const s = csvImport.manual[r.i]===undefined && CATEG_SOURCE_LIBELLE[r.source];
  return s ? `<div class="csv-source csv-source-${r.source}" title="${esc(s[1])}">${esc(s[0])}</div>` : '';
}
const csvCategOf = r => (csvImport.manual[r.i] !== undefined ? csvImport.manual[r.i] : r.auto);
const csvIncluded = r => csvImport.toggle[r.i] !== undefined ? csvImport.toggle[r.i] : (!r.dup && !r.dupRec && !r.dupVir);

function csvRenderPreview() {
  const c = csvImport;
  const el = document.getElementById('csvPreview');
  if (!c.rows.length) {
    el.innerHTML = '<div style="text-align:center;padding:24px;color:var(--text3);font-size:13px">Aucune opération lisible avec ce mappage. Vérifiez les colonnes choisies ci-dessus.</div>';
    csvUpdateSummary();
    return;
  }
  el.innerHTML = `<table>
    <thead><tr><th style="width:34px"></th><th>Date</th><th>Libellé</th><th>Catégorie</th><th style="text-align:right">Montant</th><th>Statut</th></tr></thead>
    <tbody>${c.rows.map(r=>`
      <tr data-csv-row="${r.i}" style="${(r.dup||r.dupRec||r.dupVir)?'opacity:.6':''}">
        <td><input type="checkbox" ${csvIncluded(r)?'checked':''} data-onchange="csvToggleRow(${r.i}, this.checked)"></td>
        <td class="highlight" style="white-space:nowrap">${r.date}</td>
        <td>${esc(r.label)}${r.detail?`<div class="op-detail" title="${esc(r.detail)}">${esc(r.detail)}</div>`:''}</td>
        <td style="white-space:nowrap"><select style="padding:4px 8px;font-size:12px;width:auto" data-onchange="csvSetCateg(${r.i}, this.value)">${csvCategOptions(r.type, csvCategOf(r))}</select>
          <button type="button" class="icon-btn csv-regle-btn" data-action="csvRegleRapide" data-i="${r.i}" title="Toujours classer ce type d'opération dans une catégorie (règle automatique)">${ic('tag')}</button>${csvSourceBadge(r)}</td>
        <td class="${r.type==='revenu'?'green':'red'}" style="text-align:right">${r.type==='revenu'?'+':'−'}${fmt(r.montant)}</td>
        <td>${r.dup?'<span class="badge badge-gray">Déjà importée</span>':r.dupRec?'<span class="badge badge-gold" title="Une opération récurrente ou le prélèvement automatique d\'un crédit a déjà créé ce montant ce mois-ci">Déjà générée (automatique)</span>':r.dupVir?`<span class="badge badge-gold" title="Même montant et date proche que « ${esc(r.dupVir)} », déjà enregistré sur ce compte. Cochez la ligne si c'est une autre opération.">Virement déjà saisi</span>`:'<span class="badge badge-green">Nouvelle</span>'}</td>
      </tr>`).join('')}</tbody></table>`;
  csvUpdateSummary();
}
function csvUpdateSummary() {
  const c = csvImport;
  const n = c.rows.filter(csvIncluded).length;
  const dup = c.rows.filter(r=>r.dup).length, dupRec = c.rows.filter(r=>r.dupRec).length, dupVir = c.rows.filter(r=>r.dupVir).length;
  const parts = [`${c.rows.length} opération(s) lue(s)`, `${n} sélectionnée(s)`];
  const classees = c.rows.filter(r=>csvCategOf(r)!==CATEG_REPLI).length;
  parts.push(`${classees} catégorisée(s) automatiquement ou à la main`);
  if (dup) parts.push(`${dup} déjà importée(s)`);
  if (dupRec) parts.push(`${dupRec} déjà générée(s) par un récurrent`);
  if (dupVir) parts.push(`${dupVir} virement(s) déjà saisi(s)`);
  if (c.invalid) parts.push(`${c.invalid} ligne(s) ignorée(s) (date ou montant illisible)`);
  document.getElementById('csvSummary').textContent = parts.join(' · ');
  const btn = document.getElementById('csvConfirmBtn');
  btn.disabled = n === 0;
  btn.textContent = n ? `Importer ${n} opération${n>1?'s':''}` : 'Importer';
}
function csvToggleRow(i, checked) { csvImport.toggle[i] = checked; csvUpdateSummary(); }
function csvSetCateg(i, v) {
  csvImport.manual[i] = v;
  document.querySelector(`#csvPreview tr[data-csv-row="${i}"] .csv-source`)?.remove();
  // Catégorie changée à la main : le raccourci « règle » de la ligne est mis en évidence.
  document.querySelector(`#csvPreview tr[data-csv-row="${i}"] .csv-regle-btn`)?.classList.add('suggere');
}

// ── Règle créée depuis une ligne de l'aperçu, sans descendre jusqu'au formulaire des règles ──
function csvRegleRapide(i) {
  const tbody = document.querySelector('#csvPreview tbody');
  const ouverte = tbody?.querySelector('tr.csv-regle-edit');
  const dejaIci = ouverte && ouverte.dataset.for===String(i);
  ouverte?.remove();
  if (dejaIci || !csvImport) return;
  const r = csvImport.rows.find(x=>x.i===i);
  const tr = tbody.querySelector(`tr[data-csv-row="${i}"]`);
  if (!r || !tr) return;
  const categ = csvCategOf(r);
  const list = r.type==='depense' ? CATEG_DEPENSE : CATEG_REVENU;
  tr.insertAdjacentHTML('afterend', `<tr class="csv-regle-edit" data-for="${i}"><td colspan="6">
    <div class="csv-regle-form">
      <span>Les ${r.type==='revenu'?'revenus':'dépenses'} dont le libellé ou le détail contient</span>
      <input type="text" class="csv-regle-motif" maxlength="60" value="${esc(csvSuggestMotif(r.label, r.detail))}" aria-label="Motif recherché">
      <span>→</span>
      <select class="csv-regle-categ" aria-label="Catégorie">${csvCategOptions(r.type, categ!=='Autre' ? categ : list[0])}</select>
      <button type="button" class="btn btn-sm btn-gold" data-action="csvRegleCreer" data-i="${i}">Créer la règle</button>
      <button type="button" class="btn btn-sm" data-action="csvRegleRapide" data-i="${i}">Annuler</button>
      <span class="csv-regle-portee"></span>
    </div></td></tr>`);
  const input = tbody.querySelector('tr.csv-regle-edit .csv-regle-motif');
  csvReglePortee();
  input.focus(); input.select();
}
function csvReglePortee() {
  const tr = document.querySelector('#csvPreview tr.csv-regle-edit');
  if (!tr || !csvImport) return;
  const r = csvImport.rows.find(x=>String(x.i)===tr.dataset.for);
  const n = csvLignesConcernees(tr.querySelector('.csv-regle-motif').value, r?.type).length;
  tr.querySelector('.csv-regle-portee').textContent = normTxt(tr.querySelector('.csv-regle-motif').value).length<2
    ? '2 caractères minimum' : `${n} ligne${n>1?'s':''} de ce fichier`;
}
function csvRegleCreer(i) {
  const tr = document.querySelector('#csvPreview tr.csv-regle-edit');
  const r = csvImport?.rows.find(x=>x.i===i);
  if (!tr || !r) return;
  const motif = tr.querySelector('.csv-regle-motif').value.trim().slice(0,60);
  const categ = tr.querySelector('.csv-regle-categ').value;
  if (normTxt(motif).length < 2) { notify('Motif trop court (2 caractères minimum)', true); return; }
  if (!state.reglesCateg) state.reglesCateg = [];
  // Une règle plus ancienne passerait avant (la première qui correspond gagne) : celle-ci est placée en tête.
  state.reglesCateg.unshift({id:uid(), motif, type:r.type, categ});
  // Les lignes concernées suivent la nouvelle règle, y compris celles changées à la main dans cet aperçu.
  const touchees = csvLignesConcernees(motif, r.type);
  touchees.forEach(x=>{ delete csvImport.manual[x.i]; });
  scheduleCloudSave();
  csvRulesRender();
  csvRebuild();
  notify(`Règle créée : « ${motif} » → ${categ} · ${touchees.length} ligne${touchees.length>1?'s':''} reclassée${touchees.length>1?'s':''}`);
}
document.addEventListener('input', e=>{ if (e.target.classList?.contains('csv-regle-motif')) csvReglePortee(); });
document.addEventListener('keydown', e=>{
  if (!e.target.classList?.contains('csv-regle-motif')) return;
  const tr = e.target.closest('tr.csv-regle-edit');
  if (e.key==='Enter') { e.preventDefault(); csvRegleCreer(Number(tr.dataset.for)); }
  else if (e.key==='Escape') { e.preventDefault(); e.stopPropagation(); tr.remove(); }
}, true);
enregistrerActions({
  csvRegleRapide: el => csvRegleRapide(Number(el.dataset.i)),
  csvRegleCreer:  el => csvRegleCreer(Number(el.dataset.i)),
});

function csvConfirmImport() {
  if (!csvImport) return;
  const sel = csvImport.rows.filter(csvIncluded);
  if (!sel.length) { notify('Aucune opération sélectionnée', true); return; }
  const compteId = document.getElementById('csvCompte').value || null;
  const batch = 'imp_' + Date.now();
  sel.forEach(r=>{
    const op = {id:uid(), label:r.label, categ:csvCategOf(r), montant:r.montant, type:r.type, date:r.date, compteId, _importId:batch};
    if (r.detail) op.detail = r.detail;
    state.budget.push(op);
  });
  closeModal('modalImportCsv');
  csvImport = null;
  notify(`${sel.length} opération${sel.length>1?'s':''} importée${sel.length>1?'s':''}`);
  renderAll();
}

// ── Annulation du dernier import ──
function csvLastBatch() {
  const ids = state.budget.map(b=>b._importId).filter(Boolean).sort();
  return ids.length ? ids[ids.length-1] : null;
}
function csvUndoButtonState() {
  const btn = document.getElementById('csvUndoBtn');
  if (btn) btn.style.display = csvLastBatch() ? 'inline-block' : 'none';
}
function undoLastImport() {
  const batch = csvLastBatch();
  if (!batch) return;
  const n = state.budget.filter(b=>b._importId===batch).length;
  if (!confirm(`Supprimer les ${n} opération(s) du dernier import ?`)) return;
  state.budget = state.budget.filter(b=>b._importId!==batch);
  csvUndoButtonState();
  notify(`${n} opération(s) supprimée(s)`);
  renderAll();
}

// ── Règles de catégorisation : « le libellé contient X → catégorie Y » ──
function csvRuleTypeChanged() {
  const type = document.getElementById('csvRuleType').value;
  document.getElementById('csvRuleCateg').innerHTML = csvCategOptions(type, '');
}
function csvRulesRender() {
  csvRuleTypeChanged();
  const rules = state.reglesCateg || [];
  document.getElementById('csvRulesList').innerHTML = rules.length ? rules.map(r=>`
    <div class="alloc-row">
      <div><span style="font-family:var(--font-mono);font-size:12px;color:var(--text)">contient « ${esc(r.motif)} »</span>
        <span style="color:var(--text3);margin:0 8px">→</span>${esc(r.categ)}
        <span class="badge ${r.type==='revenu'?'badge-green':'badge-red'}" style="margin-left:8px">${r.type==='revenu'?'Revenu':'Dépense'}</span></div>
      <button class="icon-btn del" data-onclick="csvDeleteRule('${r.id}')">${ic('x')}</button>
    </div>`).join('') : '<div style="color:var(--text3);font-size:12px;padding:6px 0">Aucune règle. Exemple : « CARREFOUR » → Alimentation.</div>';
}
function csvAddRule() {
  const motif = document.getElementById('csvRuleMotif').value.trim().slice(0,60);
  if (normTxt(motif).length < 2) { notify('Motif trop court (2 caractères minimum)', true); return; }
  if (!state.reglesCateg) state.reglesCateg = [];
  state.reglesCateg.unshift({id:uid(), motif, type:document.getElementById('csvRuleType').value, categ:document.getElementById('csvRuleCateg').value});
  document.getElementById('csvRuleMotif').value = '';
  scheduleCloudSave();
  csvRulesRender();
  csvRebuild();
}
function csvDeleteRule(id) {
  state.reglesCateg = (state.reglesCateg||[]).filter(r=>r.id!==id);
  scheduleCloudSave();
  csvRulesRender();
  csvRebuild();
}
