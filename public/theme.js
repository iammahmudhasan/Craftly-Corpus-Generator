// Before the first paint, so a dark workspace never flashes white. The choice is made in src/lib/theme.ts.
try {
  if (localStorage.getItem('craftly-theme') === 'dark') document.documentElement.classList.add('dark');
} catch {
  // Storage is off: the workspace stays white.
}
// The first manifest is made for Chrome on Android, with a white picture for its opening screen (docs/decisions/0054).
// A computer could take that picture as the icon of the app.
if (!/Android/i.test(navigator.userAgent)) document.querySelector('link[rel="manifest"]').href = '/manifest-desktop.webmanifest';
