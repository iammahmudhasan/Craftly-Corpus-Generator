// Before the first paint, so a dark workspace never flashes white. The choice is made in src/lib/theme.ts.
try {
  if (localStorage.getItem('craftly-theme') === 'dark') document.documentElement.classList.add('dark');
} catch {
  // Storage is off: the workspace stays white.
}
