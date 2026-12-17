Open **Settings** (gear icon in the top bar) to change how QueryDeck looks. The palette and background effect are app-wide preferences stored server-side in the `app_settings` table (`GET/PUT /api/settings/ui`) and cached in `localStorage` so the chosen theme paints immediately; they are not per-user. The light/dark/system choice is kept locally in the browser.

## Color mode

**Light**, **Dark**, or **System** to follow the operating system. Both modes have their own token values, so every surface is readable in either.

## Theme

Choose one of the 11 built-in palettes. Each palette defines the full semantic token set in both light and dark mode:

- AMOLED
- Amethyst Haze
- Bubble Gum
- Caffeine
- Claude
- Claymorphism
- Clean Slate
- Cosmic Night
- Darkmatter
- Graphite
- Vercel

## Background effect

A subtle texture rendered behind pages: **None** or **Bayer Dither**.

## Notes

- Appearance choices are saved to the server as you change them; if a save fails, the change is reverted and an error toast appears.
- Code editors and the schema canvas follow the active light/dark mode.
