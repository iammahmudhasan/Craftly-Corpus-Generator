# 0054: "Craftly" is written while the workspace opens

Date: 24 December 2026. Since 1 January 2027 the word is not written any more: a loading ring took its place
([0066](0066-updates-load-by-themselves.md)). What is said here about Android's own screen and the icons still holds.

- The opening screen is white (dark in the dark theme) and writes "Craftly" in Pacifico, stroke by stroke in the order of a pen, in 1.6 s.
  The word then moves to its place on the page: the phone header, the sidebar, the sign-in page or the Code of Conduct (`data-wordmark`).
  Where the page shows no word, the screen fades.
- The word looks as in the logo everywhere: its y keeps the long last stroke (`font-feature-settings: 'calt' 0` on `.font-pacifico`).
- Letters are the font's own outlines. Each has a mask with the line of the pen, and CSS draws that line. No library, no font to wait for.
- Markup and styles are in `index.html`, outside `#root`: writing begins before the app is loaded and React does not restart it.
  `src/features/boot` only takes the screen away or brings it back. The app is rendered under it, so loading goes on meanwhile.
- It is written to the end when the page opens and when somebody has signed in. Waits between two sign-in steps end at once, and
  changing pages inside never shows it. On a slow network the finished word breathes. With "reduce motion" on, the word just stands there.
- Android draws its own screen before ours, from an icon and `background_color`; it cannot be animated or left out, so it is plain white.
  For that screen Chrome takes a `maskable` icon from 16dp up (`ShortcutInfo::UpdateBestSplashIcon`). For the home screen it takes a
  `maskable` icon only from 83 px up, else an `any` icon (`InstallableIconFetcher`). So the only `maskable` icon in
  `manifest.webmanifest` is blank and called 82 px, on every phone whatever its density. Never add a larger one there.
  The file is really 864 px: Chrome chooses by the size in the manifest, and the server that builds the app gets a picture of a normal size.
  It must not be transparent, because Android paints black behind an adaptive icon.
- A first try with a large white icon between two logos failed on a Redmi 12: that screen asks for 128dp, not 192dp, and got the logo.
- Computers may prefer `maskable` for the app icon, so `theme.js` gives them `manifest-desktop.webmanifest`.
- The picture is inside the installed app (a package built by Google), so our site cannot change it there. Chrome builds the package again
  when the manifest differs, but a new opening picture alone is not a difference (`WebApkUpdateManager.generateUpdateReasons`). A new
  `background_color` is, and so is a new file for the home screen icon that looks the same. Both were changed with the picture.
  Chrome looks once a day when the app is opened, and renews it later while the phone is charging on Wi-Fi and the app is closed.
  `chrome://webapks` shows what is inside the installed app, and has a button that asks for the renewal at once.
