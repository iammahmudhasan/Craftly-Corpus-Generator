# 0039: Dark mode

Status: accepted, 23 December 2026.

- **White is the default.** A switch in Profile turns dark on for this device (`craftly-theme` in localStorage). The setting of the
  phone or computer is not followed: the team asked for white unless somebody chooses otherwise.
- **One palette, turned over.** Every class stays as it is; `src/theme.css` gives the colour variables other values under
  `<html class="dark">`. Greys are set by hand, tints are Tailwind's own scale mirrored. So `bg-white text-black` and
  `bg-ink text-white` are both right in both themes, and new screens need nothing extra.
- **Write colours as names,** never as `#hex`: `ink` (our black), `paper` (page grey), `field` (inputs). A hex value does not change.
- **What is dark in both themes** (calls, pictures, second step, terminal) or must stay white paper (the signature box) carries
  `theme-fixed`. `shade` and `snow` are black and white that never change, for backdrops and for signs on top of pictures.
- `public/theme.js` runs before the first paint; the content policy allows no inline script.
