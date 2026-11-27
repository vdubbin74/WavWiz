#!/bin/sh
# Runs the browser-side pure-logic tests with node (>= 18). The web files are copied next to a package.json that marks them as ES modules.
set -e
here="$(cd "$(dirname "$0")" && pwd)"; tmp="$(mktemp -d)"
mkdir -p "$tmp"
cp -r "$here/../../src/WavWiz.Server/wwwroot/js" "$tmp/js"
cp "$here/../../src/WavWiz.Server/wwwroot/"*.css "$tmp/"
cp "$here/../../src/WavWiz.Server/wwwroot/"*.html "$tmp/"   # 0.7.0 item 5c: page tests (e.g. F260 calmic.html) read the HTML next to js/
echo '{"type":"module"}' > "$tmp/js/package.json"
# every shipped script must at least parse as a module (a syntax error in one file blanks the whole page)
for f in "$tmp"/js/*.js; do node --check "$f" 2>/dev/null || { node --input-type=module --check < "$f" || { echo "SYNTAX ERROR in $f"; exit 1; }; }; done
# 0.8.0: some files open UI that keeps an app timer running (AirPlay / Cast setup poll, the slider-fill sweep, the phone-link poll); their tests
# pass but the file never exits, so a plain run waited forever at 0% CPU. Force the exit once a file's tests are done (node >= 20.14 / 22).
fx=""; node --help 2>/dev/null | grep -q -- --test-force-exit && fx="--test-force-exit"
cd "$tmp" && JS_DIR="$tmp/js" node --test $fx "$here"/*.test.mjs
rm -rf "$tmp"
