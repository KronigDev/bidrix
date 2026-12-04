// Setzt Theme und Sprache vor dem ersten Paint (externe Datei wegen strikter CSP).
(function () {
  var root = document.documentElement;
  var stored;
  try {
    stored = localStorage.getItem('bidrix.theme');
  } catch {
    stored = null;
  }
  var theme = stored === 'light' || stored === 'dark' ? stored : 'system';
  var dark =
    theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.colorScheme = dark ? 'dark' : 'light';
  try {
    var lang = localStorage.getItem('bidrix.lang');
    if (lang === 'de' || lang === 'en') root.lang = lang;
  } catch {
    /* Speicher gesperrt: Standard bleibt */
  }
})();
