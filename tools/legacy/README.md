# Legacy build for older TV browsers (0.8.2)

Older LG webOS TVs (webOS 1-6: Chromium 34-79) and other pre-2023 browsers can't run the normal web app:
`js/*.js` uses ES2020+ syntax (`?.`, `??`, class fields, …) and the stylesheets use native CSS nesting (Chromium 112+).
One syntax error in a module graph means none of it runs, so those TVs only ever showed the "WavWiz is still starting" page.

`src/WavWiz.Server/wwwroot/legacy/` holds a GENERATED copy that those browsers get instead. Modern browsers never download it.

| file | what |
|---|---|
| `main.legacy.js` | `js/main.js` + every module it imports (dynamic `import()` too), one classic ES5 script, with core-js, regenerator-runtime, whatwg-fetch and `dom-polyfills.js` in front |
| `jukebox-guest.legacy.js` | same for `jukebox.html` (`js/jukebox-guest.js`) |
| `*.css` | each stylesheet with nesting flattened, newer syntax lowered, and a static fallback before every `var()` |

**Who gets it** (`js/legacyboot.js`, a classic ES5 script in both pages):
- CSS: a 1-element probe checks whether native nesting works; if not, the `<link>`s point at `/legacy/*.css`.
- JS: `main.js` / `jukebox-guest.js` import `./modok.js` first, which sets `window.__wwModOk`. Module scripts run before
  `DOMContentLoaded`; if the flag is missing then, the module graph didn't run (no modules, or a syntax error) and
  `/legacy/<entry>.legacy.js` is loaded. `<html data-ww-legacy="css js">` shows what was used.

**Regenerate after every wwwroot JS/CSS change** (`tests/js/legacybuild.test.mjs` fails while it is stale):

```sh
cd tools/legacy && npm ci && node build-legacy.mjs        # ~2.5 min; --css-only for a quick CSS pass while iterating
```

Commit `src/WavWiz.Server/wwwroot/legacy/` and `tools/legacy/legacy-inputs.json` together.

Known limits on very old engines (Chromium < 57, e.g. webOS 3.x): no CSS Grid, `display: contents`, flex `gap` or
`aspect-ratio`, so panels stack instead of sitting side by side; Now Playing, transport, the menus, queue and the Jukebox
pages work. Theme colours follow the Default theme there (no CSS variables before Chromium 49).
