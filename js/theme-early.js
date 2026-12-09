// ═══════════════════════════════════════
//  Anti-flash du thème : pose data-theme, la couleur d'accent et sidebar-collapsed avant le premier affichage.
//  Chargé de façon synchrone dans <head> (fichier séparé : la CSP interdit les scripts en ligne).
// ═══════════════════════════════════════
(function(){
  try {
    var themes = ['dark','black','slate','light','cream','blue','editorial','neon','imaginaire'];
    // Polices des thèmes graphiques (mêmes URL que THEMES dans js/theme.js, vérifié par tests/themes.test.js)
    var fonts = {
      editorial: 'https://fonts.googleapis.com/css2?family=Archivo:wght@400;500;600;700;800;900&family=IBM+Plex+Mono:wght@400;500&display=swap',
      neon: 'https://fonts.googleapis.com/css2?family=Anton&family=Space+Grotesk:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap',
      imaginaire: 'https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght,SOFT,WONK@9..144,600..900,0..100,0..1&family=Fredoka:wght@400;500;600&display=swap'
    };
    var theme = localStorage.getItem('theme');
    if (themes.indexOf(theme) < 0) theme = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
    var root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (fonts[theme]) {
      var link = document.createElement('link');
      link.id = 'themeFonts'; link.rel = 'stylesheet'; link.href = fonts[theme];
      document.head.appendChild(link);
    }
    // Couleur d'accent personnalisée (même calcul que applyAccentVars, js/theme.js)
    var a = localStorage.getItem('accent');
    if (a && /^#[0-9a-f]{6}$/i.test(a)) {
      var lum = [1,3,5].map(function(i){ var v = parseInt(a.slice(i,i+2),16)/255; return v<=0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); });
      root.style.setProperty('--gold', a);
      root.style.setProperty('--gold2', 'color-mix(in srgb, '+a+' 80%, white)');
      root.style.setProperty('--on-accent', (0.2126*lum[0]+0.7152*lum[1]+0.0722*lum[2]) > 0.45 ? '#111111' : '#ffffff');
    }
    if (localStorage.getItem('sidebarCollapsed') === '1') document.documentElement.classList.add('sidebar-collapsed');
  } catch(e) {}
})();
