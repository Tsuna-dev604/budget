// ═══════════════════════════════════════
//  COPIES DE SECOURS SUR CET APPAREIL — en cas de problème côté Supabase (panne, données abîmées)
//
//  Après chaque modification (au plus une écriture toutes les 20 s), une copie complète des données est
//  gardée dans le navigateur (IndexedDB), une par jour : celle du jour est remplacée par la plus récente.
//  Les 7 derniers jours sont conservés, par utilisateur. Même format que l'export JSON (enveloppe avec
//  empreinte SHA-256, clé API retirée) : une copie se télécharge ou se restaure par le chemin d'import
//  habituel (validation, aperçu, confirmation).
//  Aucune copie n'est écrite tant que le chargement depuis le cloud n'a pas réussi (cloudReady, js/auth.js) :
//  un état vide ne remplace jamais une bonne copie. Désactivable (Paramètres › Import / Export), ce qui
//  efface aussi les copies de cet appareil.
// ═══════════════════════════════════════
const SECOURS_DB = 'budget-secours', SECOURS_STORE = 'copies', SECOURS_JOURS = 7;
const secoursActif = () => { try { return localStorage.getItem('secoursLocal')!=='off'; } catch { return false; } };
let secoursTimer = null;

function secoursDb() {
  return new Promise((resolve, reject)=>{
    if (typeof indexedDB==='undefined') { reject(new Error('IndexedDB indisponible')); return; }
    const req = indexedDB.open(SECOURS_DB, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(SECOURS_STORE)) db.createObjectStore(SECOURS_STORE, {keyPath:'cle'}); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function secoursTx(mode, fn) {
  const db = await secoursDb();
  try {
    return await new Promise((resolve, reject)=>{
      const tx = db.transaction(SECOURS_STORE, mode), st = tx.objectStore(SECOURS_STORE);
      let res;
      Promise.resolve(fn(st)).then(r=>{ res = r; });
      tx.oncomplete = () => resolve(res);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
const idbReq = req => new Promise((resolve, reject)=>{ req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

// Copies de l'utilisateur connecté, de la plus récente à la plus ancienne (sans le contenu).
async function listerSecours() {
  if (!currentUser) return [];
  const toutes = await secoursTx('readonly', st=>idbReq(st.getAll()));
  return (toutes||[]).filter(x=>x.uid===currentUser.id).sort((a,b)=>b.date.localeCompare(a.date))
    .map(({cle, date, savedAt, taille, counts})=>({cle, date, savedAt, taille, counts}));
}
async function ecrireSecours() {
  secoursTimer = null;
  if (!secoursActif() || !currentUser || typeof cloudReady==='undefined' || !cloudReady) return;
  try {
    const env = await buildExportEnvelope();
    const json = JSON.stringify(env), uidUser = currentUser.id, date = today();
    await secoursTx('readwrite', async st=>{
      st.put({cle:`${uidUser}|${date}`, uid:uidUser, date, savedAt:new Date().toISOString(), taille:json.length, counts:env.counts, json});
      const toutes = await idbReq(st.getAll());
      toutes.filter(x=>x.uid===uidUser).sort((a,b)=>b.date.localeCompare(a.date)).slice(SECOURS_JOURS).forEach(x=>st.delete(x.cle));
    });
    if (document.getElementById('secoursListe')) renderSecours();
  } catch (e) { console.warn('Copie de secours locale impossible :', e); }
}
// Appelée à chaque modification (scheduleCloudSave) : regroupe les écritures.
function planifierSecoursLocal() {
  if (!secoursActif() || secoursTimer) return;
  secoursTimer = setTimeout(ecrireSecours, 20000);
}
async function lireSecours(cle) {
  const x = await secoursTx('readonly', st=>idbReq(st.get(cle)));
  if (!x || !currentUser || x.uid!==currentUser.id) throw new Error('Copie introuvable');
  return x;
}
async function telechargerSecours(cle) {
  try { const x = await lireSecours(cle); downloadJson(JSON.parse(x.json), `budget-patrimoine-secours-${x.date}.json`); }
  catch (e) { console.error(e); notify('Copie illisible', true); }
}
async function restaurerSecours(cle) {
  try { const x = await lireSecours(cle); await importFromText(x.json); } // même parcours que l'import : validation et confirmation
  catch (e) { console.error(e); notify('Restauration impossible', true); }
}
async function setSecoursActif(on) {
  try { localStorage.setItem('secoursLocal', on ? 'on' : 'off'); } catch {}
  if (!on) {
    if (secoursTimer) { clearTimeout(secoursTimer); secoursTimer = null; }
    try { await secoursTx('readwrite', st=>idbReq(st.clear())); } catch (e) { console.warn(e); }
    notify('Copies de secours désactivées et effacées de cet appareil');
  } else {
    await ecrireSecours();
    notify('Copies de secours activées');
  }
  renderSecours();
}

async function renderSecours() {
  const el = document.getElementById('secoursListe'), chk = document.getElementById('secoursToggle');
  if (!el) return;
  if (chk) chk.checked = secoursActif();
  if (!secoursActif()) { el.innerHTML = '<span class="set-row-sub">Désactivées sur cet appareil.</span>'; return; }
  let copies = [];
  try { copies = await listerSecours(); } catch { el.innerHTML = '<span class="set-row-sub">Ce navigateur ne permet pas de garder des copies.</span>'; return; }
  el.innerHTML = copies.length ? copies.map(c=>`<div class="secours-ligne">
      <span>${esc(fmtDateFr(c.date))} <span class="set-row-sub">· ${new Date(c.savedAt).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})} · ${c.counts?.budget ?? '?'} opérations · ${Math.max(1, Math.round(c.taille/1024))} Ko</span></span>
      <span class="secours-actions"><button type="button" class="btn btn-sm" data-action="secoursTelecharger" data-cle="${esc(c.cle)}">${ic('download')} Télécharger</button>
      <button type="button" class="btn btn-sm" data-action="secoursRestaurer" data-cle="${esc(c.cle)}">${ic('rotate-ccw')} Restaurer</button></span></div>`).join('')
    : '<span class="set-row-sub">Aucune copie pour l\'instant : la première est faite après votre prochaine modification.</span>';
}
enregistrerActions({
  secoursTelecharger: el => telechargerSecours(el.dataset.cle),
  secoursRestaurer:   el => restaurerSecours(el.dataset.cle),
  secoursToggle:      el => setSecoursActif(el.checked),
});
