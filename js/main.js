// ═══════════════════════════════════════
//  POINT D'ENTRÉE — lance l'authentification, qui charge ensuite les données
//  et déclenche le premier rendu (voir auth.js → onAuthReady)
// ═══════════════════════════════════════
initAuth();

// Session laissée ouverte (passage minuit / nouveau mois) ou onglet qui reprend le focus :
// on récupère d'abord une éventuelle version plus récente (autre onglet / appareil), puis on
// applique les récurrences devenues échues.
async function checkAutoSync() {
  if (!document.body.classList.contains('authed')) return;
  let changed = false;
  try { changed = await refreshFromCloudIfChanged(); }
  catch (e) { console.error('Vérification de la version en ligne impossible :', e); }
  if (changed) {
    sansHistorique(()=>{ runAutoSync(); renderAll(); }); // la sauvegarde qui suit part de la version qu'on vient de lire : pas de conflit
    undoReset(); // l'historique local ne s'applique pas à la version d'un autre appareil
    notify('Données actualisées depuis un autre appareil');
  } else sansHistorique(()=>{ if (runAutoSync()) renderAll(); });
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checkAutoSync();
  else flushCloudSave(); // onglet masqué ou fermé : on n'attend pas la temporisation de 1,2 s
});
window.addEventListener('pagehide', () => { flushCloudSave(); });
window.addEventListener('online', () => { flushCloudSave(); }); // réseau revenu : essai immédiat
// Fermeture avec des modifications pas encore en ligne : le navigateur demande confirmation, et l'envoi part tout de suite.
window.addEventListener('beforeunload', e => {
  if (!modificationsNonEnregistrees()) return;
  flushCloudSave();
  e.preventDefault();
  e.returnValue = ''; // exigé par les navigateurs plus anciens
});
setInterval(checkAutoSync, 30*60*1000);
