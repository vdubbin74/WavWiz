// 0.8.2 (older LG webOS TVs): generates src/WavWiz.Server/wwwroot/legacy/ - served ONLY to browsers that can't run the normal app
// (js/legacyboot.js decides at runtime; modern browsers never fetch these files).
//   main.legacy.js / jukebox-guest.legacy.js : js/main.js (index.html) or js/jukebox-guest.js (jukebox.html) + everything it imports (dynamic import() too) bundled by esbuild into one classic script, compiled to ES5 by
//                    Babel (async -> regenerator), with core-js, regenerator-runtime, whatwg-fetch and tools/legacy/dom-polyfills.js in front.
//   <name>.css     : each stylesheet with native nesting flattened and newer syntax lowered (esbuild), plus a static fallback in front of every
//                    var() declaration, resolved from the :root/html defaults (engines older than Chromium 49 have no CSS variables).
// Usage (from the repo root or anywhere):  cd tools/legacy && npm ci && node build-legacy.mjs     (or set LEGACY_NODE_MODULES=/path/to/node_modules)
// tests/js/legacybuild.test.mjs fails when any input changed since the last run, so re-run this after editing wwwroot JS/CSS.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const web = path.join(repo, 'src/WavWiz.Server/wwwroot');
const outDir = path.join(web, 'legacy');
const nm = process.env.LEGACY_NODE_MODULES || path.join(here, 'node_modules');
const req = createRequire(path.join(nm, 'x.js'));
const esbuild = req('esbuild'), babel = req('@babel/core'), postcss = req('postcss'), safeParse = req('postcss-safe-parser');   // tolerant: recovers from stray braces like browsers do
const pkg = n => path.dirname(req.resolve(n + '/package.json'));

export const ENTRIES = ['main', 'jukebox-guest'];
export const CSS_FILES = ['app.css', 'mini.css', 'jukebox-palette.css', 'jukebox.css', 'ss-premium.css', 'eq-premium.css', 'panel-rail.css'];
export const TARGETS = { esbuild: ['chrome34', 'safari9'], babel: { chrome: '34', safari: '9' } };
const rel = p => path.relative(repo, p).split(path.sep).join('/');

/** The inputs whose content decides the output: every module in the bundle, the CSS files, the polyfills and this script. */
export function inputHash(files) {
  const h = createHash('sha256');
  for (const f of [...new Set(files)].sort()) { h.update(f + '\0'); h.update(readFileSync(path.join(repo, f))); h.update('\0'); }
  return h.digest('hex');
}

// ---- CSS: resolve var() from the :root / html defaults (first definition wins; later theme overrides are runtime-only)
function cssVarDefaults(root, vars = {}) {
  root.walkRules(r => {   // :root / html defaults first (app.css's Default theme, the jukebox palette)
    if (!r.selectors.some(s => /^(:root|html)$/.test(s.trim()))) return;
    r.walkDecls(/^--/, d => { if (d.parent === r && !(d.prop in vars)) vars[d.prop] = d.value.trim(); });
  });
  return vars;
}
function cssVarAnywhere(root, vars) {   // then any other first declaration (e.g. .jbg{--radius:3px}) for names still missing
  root.walkDecls(/^--/, d => { if (!(d.prop in vars)) vars[d.prop] = d.value.trim(); });
  return vars;
}
function resolveVars(value, vars, depth = 0) {
  if (depth > 12) return null;
  let out = '', i = 0, ok = true;
  while (i < value.length) {
    const j = value.indexOf('var(', i);
    if (j < 0) { out += value.slice(i); break; }
    out += value.slice(i, j);
    let k = j + 4, lvl = 1; while (k < value.length && lvl) { if (value[k] === '(') lvl++; else if (value[k] === ')') lvl--; k++; }
    const inner = value.slice(j + 4, k - 1), comma = topComma(inner);
    const name = (comma < 0 ? inner : inner.slice(0, comma)).trim(), fb = comma < 0 ? null : inner.slice(comma + 1).trim();
    let v = vars[name] != null ? resolveVars(vars[name], vars, depth + 1) : null;
    if (v == null && fb != null) v = resolveVars(fb, vars, depth + 1);
    if (v == null || v === '') { ok = false; break; }
    out += v; i = k;
  }
  return ok ? out : null;
}
function topComma(s) { let l = 0; for (let i = 0; i < s.length; i++) { if (s[i] === '(') l++; else if (s[i] === ')') l--; else if (s[i] === ',' && !l) return i; } return -1; }
// ---- static color-mix(in srgb, A p%, B q%) -> rgba() for engines before Chromium 111 (premultiplied alpha, CSS Color 5). Only runs on values
// whose colors are all literal (after var() resolution), so a theme colour that is set at runtime keeps working where color-mix() exists.
const NAMED = { transparent: [0, 0, 0, 0], white: [255, 255, 255, 1], black: [0, 0, 0, 1], red: [255, 0, 0, 1] };
function parseColor(c) {
  c = c.trim().toLowerCase();
  if (NAMED[c]) return NAMED[c];
  let m = /^#([0-9a-f]{3,8})$/.exec(c);
  if (m) {
    let h = m[1]; if (h.length === 3 || h.length === 4) h = [...h].map(x => x + x).join('');
    if (h.length !== 6 && h.length !== 8) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
  }
  m = /^rgba?\(\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*[, ]\s*([\d.]+)\s*(?:[,/]\s*([\d.]+%?)\s*)?\)$/.exec(c);
  if (m) { let a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]); return [+m[1], +m[2], +m[3], a]; }
  return null;
}
const COL = '(#[0-9a-fA-F]{3,8}|rgba?\\([^()]*\\)|[a-zA-Z]+)';
const MIX_RE = new RegExp('color-mix\\(\\s*in\\s+srgb\\s*,\\s*' + COL + '(?:\\s+([\\d.]+)%)?\\s*,\\s*' + COL + '(?:\\s+([\\d.]+)%)?\\s*\\)');
export function lowerColorMix(v) {
  for (let guard = 0; guard < 8 && v.includes('color-mix('); guard++) {
    const m = MIX_RE.exec(v); if (!m) return v;
    const c1 = parseColor(m[1]), c2 = parseColor(m[3]); if (!c1 || !c2) return v;
    let p1 = m[2] == null ? null : +m[2], p2 = m[4] == null ? null : +m[4];
    if (p1 == null && p2 == null) { p1 = 50; p2 = 50; } else if (p1 == null) p1 = 100 - p2; else if (p2 == null) p2 = 100 - p1;
    const sum = p1 + p2; if (sum <= 0) return v;
    const f1 = p1 / sum, f2 = p2 / sum, mult = Math.min(sum, 100) / 100;
    const a = c1[3] * f1 + c2[3] * f2; if (a === 0) { v = v.replace(m[0], 'rgba(0,0,0,0)'); continue; }
    const ch = i => Math.round((c1[i] * c1[3] * f1 + c2[i] * c2[3] * f2) / a);
    v = v.replace(m[0], `rgba(${ch(0)},${ch(1)},${ch(2)},${+(a * mult).toFixed(3)})`);
  }
  return v;
}
// A declaration that contains var() is ALWAYS accepted by the parser; if its color-mix() is unknown (Chromium 49-110) it only fails at
// computed-value time and the property resets - an earlier static declaration does NOT act as a fallback. So the static twins of color-mix
// declarations go in a copy of the rule inside @supports not (color-mix), right after the original (same specificity and order position).
const NO_MIX = '(color: color-mix(in srgb, red, blue))';
function addVarFallbacks(css, vars) {
  const root = safeParse(css), twins = new Map();
  root.walkDecls(d => {
    if (d.prop.startsWith('--')) return;
    const hasVar = d.value.includes('var('), hasMix = d.value.includes('color-mix(');
    if (!hasVar && !hasMix) return;
    let v = hasVar ? resolveVars(d.value, vars) : d.value;
    if (v == null) return;
    v = lowerColorMix(v);
    if (/var\(|color-mix\(/.test(v) || v === d.value) return;
    const rule = d.parent;
    if (hasMix && rule && rule.type === 'rule' && !(rule.parent && rule.parent.type === 'atrule' && /keyframes/i.test(rule.parent.name))) {
      if (!twins.has(rule)) twins.set(rule, []);
      twins.get(rule).push({ prop: d.prop, value: v, important: d.important });
      return;
    }
    const prev = d.prev();
    if (prev && prev.type === 'decl' && prev.prop === d.prop && prev.value === v) return;
    d.cloneBefore({ value: v });   // no color-mix: engines without var() (before Chromium 49) drop the var() line and take this one
  });
  for (const [rule, ds] of twins) {
    const at = postcss.atRule({ name: 'supports', params: 'not ' + NO_MIX });
    const copy = postcss.rule({ selector: rule.selector });
    for (const x of ds) copy.append(postcss.decl({ prop: x.prop, value: x.value, important: x.important }));
    at.append(copy); rule.after(at);
  }
  return root.toString();
}

export async function build({ write = true, cssOnly = false } = {}) {
  // CSS. var() fallbacks come from ONE map over all the stylesheets (jukebox.html doesn't load app.css, but its theme variables are the
  // same names the JS theme sets at runtime, so app.css's Default theme values are the right static fallback there too).
  const css = {}, lowered = {};
  for (const f of CSS_FILES) lowered[f] = (await esbuild.transform(readFileSync(path.join(web, f), 'utf8'), { loader: 'css', target: TARGETS.esbuild, legalComments: 'none', charset: 'utf8' })).code;
  const vars = {};
  for (const f of CSS_FILES) cssVarDefaults(safeParse(lowered[f]), vars);   // parse esbuild's output with the safe parser: stray braces recovered like browsers do
  for (const f of CSS_FILES) cssVarAnywhere(safeParse(lowered[f]), vars);
  for (const f of CSS_FILES) css[f] = addVarFallbacks(lowered[f], vars);
  // JS: one classic ES5 script per page entry
  const poly = [
    readFileSync(path.join(pkg('core-js-bundle'), 'minified.js'), 'utf8'),
    readFileSync(req.resolve('regenerator-runtime/runtime.js'), 'utf8'),
    readFileSync(path.join(pkg('whatwg-fetch'), 'dist/fetch.umd.js'), 'utf8'),
    readFileSync(path.join(here, 'dom-polyfills.js'), 'utf8'),
  ].join('\n;\n');
  const js = {}, jsInputs = [];
  for (const entry of (cssOnly ? [] : ENTRIES)) {
    const r = await esbuild.build({
      entryPoints: [path.join(web, 'js', entry + '.js')], bundle: true, format: 'iife', write: false, metafile: true, splitting: false,
      target: ['es2017'], supported: { 'dynamic-import': false }, legalComments: 'none', minify: false, charset: 'utf8', logLevel: 'error',
    });
    jsInputs.push(...Object.keys(r.metafile.inputs).map(p => rel(path.resolve(process.cwd(), p))));
    const es5 = babel.transformSync(r.outputFiles[0].text, {
      babelrc: false, configFile: false, compact: true, comments: false, sourceType: 'script',
      // loose MUST stay false: loose spread turns [...el.children] into [].concat(el.children) (an array holding the HTMLCollection)
    presets: [[req.resolve('@babel/preset-env'), { targets: TARGETS.babel, modules: false, bugfixes: true, loose: false, exclude: ['transform-typeof-symbol'] }]],
    }).code;
    js[entry] = poly + '\n;\n' + (await esbuild.transform(es5, { minify: true, target: 'es5', legalComments: 'none', charset: 'utf8' })).code;
  }
  const inputs = [...jsInputs, ...CSS_FILES.map(f => rel(path.join(web, f))), 'tools/legacy/dom-polyfills.js', 'tools/legacy/build-legacy.mjs', 'tools/legacy/package.json'];
  const hash = inputHash(inputs);
  const banner = `/* WavWiz legacy build (old LG webOS / Chromium 34+ browsers) - GENERATED by tools/legacy/build-legacy.mjs, do not edit. inputs sha256 ${hash} */\n`;
  const files = {};
  for (const entry of ENTRIES) if (js[entry]) files[entry + '.legacy.js'] = banner + js[entry];
  for (const f of CSS_FILES) files[f] = banner + css[f];
  if (write) {
    mkdirSync(outDir, { recursive: true });
    for (const [n, t] of Object.entries(files)) writeFileSync(path.join(outDir, n), t);
    if (!cssOnly) writeFileSync(path.join(here, 'legacy-inputs.json'), JSON.stringify({ hash, inputs: [...new Set(inputs)].sort() }, null, 1) + '\n');
  }
  return { hash, inputs, files };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const t = Date.now(); const cssOnly = process.argv.includes('--css-only');   // quick CSS-only pass while iterating (the hash is not recorded)
  const { hash, files } = await build({ cssOnly, write: true });
  for (const [n, t2] of Object.entries(files)) console.log(`legacy/${n}  ${(t2.length / 1024).toFixed(0)} KB`);
  console.log(`inputs sha256 ${hash}  (${Date.now() - t} ms)`);
}
