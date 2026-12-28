// Runs before first paint so the page never flashes the wrong theme.
// A classic script on purpose: module scripts are deferred until after parsing.
(function () {
  var system = matchMedia('(prefers-color-scheme: dark)');
  function set() {
    var saved = null;
    try {
      saved = localStorage.getItem('sitegraph-theme');
    } catch (error) {
      /* storage unavailable: fall back to the system setting */
    }
    var dark = saved ? saved === 'dark' : system.matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }
  set();
  system.addEventListener('change', set); // such as a phone that goes dark in the evening
})();
