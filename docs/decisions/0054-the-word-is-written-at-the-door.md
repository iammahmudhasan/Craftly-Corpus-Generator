# 0054: "Craftly" is written while the workspace opens

Date: 24 December 2026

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
  Chrome takes the smallest `maskable` icon that is not under the size it wants: 83dp for the home screen, 192dp for that screen
  (`ShortcutInfo::UpdateBestSplashIcon` in Chromium). The manifest therefore has the logo at 380 px, a white picture
  (`craftly-opening.png`) at 864 px, and the logo again at 1024 px for browsers that take the largest. Do not add a size between 380 and 864.
- Phones that already have the app get the new pictures when Chrome renews it by itself; adding it again is quicker.
