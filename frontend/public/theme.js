// Runs before the page is drawn, so that it never appears in the wrong colours first.
// A file of its own because the content security policy forbids scripts inside index.html.
// Only a choice that differs from the system is stored: see src/context/ThemeContext.tsx.
(function () {
  var system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  var old = localStorage.getItem('theme');
  if (old) {
    // Older versions stored the system's theme on the first visit as if it had been chosen.
    if (old !== system && !localStorage.getItem('theme-choice')) localStorage.setItem('theme-choice', old);
    localStorage.removeItem('theme');
  }
  var choice = localStorage.getItem('theme-choice');
  var theme = choice === 'light' || choice === 'dark' ? choice : system;
  document.documentElement.classList.add(theme);
  document.documentElement.style.colorScheme = theme;
})();
