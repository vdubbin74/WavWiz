// 0.8.2 legacy build: DOM / browser APIs that core-js does not cover, for the old LG webOS browsers (Chromium 34-79). ES5 only.
// Each shim installs only when the API is missing, so a newer engine that happens to load the legacy build keeps its native versions.
(function () {
  'use strict';
  var W = window, D = document;
  function def(proto, name, fn) { if (proto && !(name in proto)) Object.defineProperty(proto, name, { value: fn, configurable: true, writable: true }); }
  function toNode(args) {
    var f = D.createDocumentFragment();
    for (var i = 0; i < args.length; i++) { var a = args[i]; f.appendChild(a instanceof Node ? a : D.createTextNode(String(a))); }
    return f;
  }
  [Element.prototype, Document.prototype, DocumentFragment.prototype].forEach(function (p) {
    def(p, 'append', function () { this.appendChild(toNode(arguments)); });
    def(p, 'prepend', function () { this.insertBefore(toNode(arguments), this.firstChild); });
    def(p, 'replaceChildren', function () { var f = toNode(arguments); while (this.lastChild) this.removeChild(this.lastChild); this.appendChild(f); });
  });
  [Element.prototype, CharacterData.prototype, DocumentType.prototype].forEach(function (p) {
    def(p, 'before', function () { if (this.parentNode) this.parentNode.insertBefore(toNode(arguments), this); });
    def(p, 'after', function () { if (this.parentNode) this.parentNode.insertBefore(toNode(arguments), this.nextSibling); });
    def(p, 'replaceWith', function () { if (this.parentNode) this.parentNode.replaceChild(toNode(arguments), this); });
    def(p, 'remove', function () { if (this.parentNode) this.parentNode.removeChild(this); });
  });
  def(Element.prototype, 'matches', Element.prototype.webkitMatchesSelector);
  def(Element.prototype, 'closest', function (sel) { var e = this; while (e && e.nodeType === 1) { if (e.matches(sel)) return e; e = e.parentElement || e.parentNode; } return null; });
  def(Element.prototype, 'toggleAttribute', function (n, force) { var on = force === undefined ? !this.hasAttribute(n) : !!force; if (on) this.setAttribute(n, ''); else this.removeAttribute(n); return on; });
  def(Element.prototype, 'getAttributeNames', function () { var r = []; for (var i = 0; i < this.attributes.length; i++) r.push(this.attributes[i].name); return r; });
  if (!('isConnected' in Node.prototype)) Object.defineProperty(Node.prototype, 'isConnected', { configurable: true, get: function () { return D.documentElement.contains(this) || this === D; } });
  function scrollShim(by) {
    return function (a, b) {
      var x, y; if (a && typeof a === 'object') { x = a.left; y = a.top; } else { x = a; y = b; }
      if (this === W) { var sx = x === undefined ? (by ? 0 : W.pageXOffset) : x, sy = y === undefined ? (by ? 0 : W.pageYOffset) : y; (by ? W.__wwScrollBy : W.__wwScrollTo).call(W, sx, sy); return; }
      if (x !== undefined) this.scrollLeft = (by ? this.scrollLeft : 0) + x;
      if (y !== undefined) this.scrollTop = (by ? this.scrollTop : 0) + y;
    };
  }
  def(Element.prototype, 'scrollTo', scrollShim(false)); def(Element.prototype, 'scrollBy', scrollShim(true));
  try { // window.scrollTo({top}) (object form) is Chrome 61+
    var test = true; W.scrollTo({ get top() { test = false; return 0; } });
    if (test) { W.__wwScrollTo = W.scrollTo; W.__wwScrollBy = W.scrollBy; W.scrollTo = scrollShim(false); W.scrollBy = scrollShim(true); }
  } catch (e) { /* ignore */ }
  // scrollIntoView({block:...}) on old engines takes a boolean; an options object is truthy = align to top, which is fine.
  // focus({preventScroll}) is ignored by old engines (the argument is dropped), fine.

  // addEventListener options object ({once, passive, capture}) is Chrome 55+; older engines read the object as useCapture=true.
  var optsOk = false;
  try { var o = Object.defineProperty({}, 'once', { get: function () { optsOk = true; return false; } }); W.addEventListener('ww-probe', null, o); W.removeEventListener('ww-probe', null, o); } catch (e) { /* ignore */ }
  if (!optsOk && W.EventTarget) {
    var ET = EventTarget.prototype, add = ET.addEventListener, rem = ET.removeEventListener, KEY = '__wwOnce';
    ET.addEventListener = function (type, fn, opt) {
      if (opt && typeof opt === 'object') {
        var cap = !!opt.capture;
        if (opt.once && fn) {
          var self = this, wrap = function (ev) { rem.call(self, type, wrap, cap); return typeof fn === 'function' ? fn.call(this, ev) : fn.handleEvent(ev); };
          (fn[KEY] || (fn[KEY] = [])).push({ t: type, c: cap, w: wrap, o: this });
          return add.call(this, type, wrap, cap);
        }
        return add.call(this, type, fn, cap);
      }
      return add.call(this, type, fn, opt);
    };
    ET.removeEventListener = function (type, fn, opt) {
      var cap = opt && typeof opt === 'object' ? !!opt.capture : !!opt;
      if (fn && fn[KEY]) for (var i = fn[KEY].length - 1; i >= 0; i--) { var r = fn[KEY][i]; if (r.t === type && r.c === cap && r.o === this) { rem.call(this, type, r.w, cap); fn[KEY].splice(i, 1); } }
      return rem.call(this, type, fn, cap);
    };
  }

  // KeyboardEvent.key is Chrome 51+; the TV remote's D-pad sends keyCode 37-40, OK = 13, Back = 461 (webOS).
  if (W.KeyboardEvent && !('key' in KeyboardEvent.prototype)) {
    var KEYS = { 8: 'Backspace', 9: 'Tab', 13: 'Enter', 27: 'Escape', 32: ' ', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 46: 'Delete', 461: 'GoBack', 415: 'MediaPlay', 19: 'MediaPause', 413: 'MediaStop', 417: 'MediaFastForward', 412: 'MediaRewind' };
    Object.defineProperty(KeyboardEvent.prototype, 'key', { configurable: true, get: function () {
      var c = this.keyCode || this.which; if (KEYS[c]) return KEYS[c];
      if (c >= 112 && c <= 123) return 'F' + (c - 111);
      var ch = this.keyIdentifier && /^U\+/.test(this.keyIdentifier) ? String.fromCharCode(parseInt(this.keyIdentifier.slice(2), 16)) : (c ? String.fromCharCode(c) : '');
      return this.shiftKey ? ch : ch.toLowerCase();
    } });
  }
  if (W.KeyboardEvent && !('code' in KeyboardEvent.prototype)) Object.defineProperty(KeyboardEvent.prototype, 'code', { configurable: true, get: function () { return ''; } });

  // AbortController (Chrome 66): enough for fetch(…, {signal}) callers and timeouts; whatwg-fetch honours signal.aborted / 'abort'.
  if (!W.AbortController) {
    var Sig = function () { this.aborted = false; this.reason = undefined; this.onabort = null; this._l = []; };
    Sig.prototype.addEventListener = function (t, f) { if (t === 'abort') this._l.push(f); };
    Sig.prototype.removeEventListener = function (t, f) { var i = this._l.indexOf(f); if (i >= 0) this._l.splice(i, 1); };
    Sig.prototype.throwIfAborted = function () { if (this.aborted) throw this.reason; };
    Sig.prototype.dispatchEvent = function (ev) { if (this.onabort) this.onabort(ev); for (var i = 0; i < this._l.length; i++) this._l[i].call(this, ev); };
    W.AbortSignal = Sig;
    W.AbortController = function () { this.signal = new Sig(); };
    W.AbortController.prototype.abort = function (reason) { var s = this.signal; if (s.aborted) return; s.aborted = true; s.reason = reason || new Error('Aborted'); s.reason.name = 'AbortError'; s.dispatchEvent({ type: 'abort', target: s }); };
  }
  // ResizeObserver (Chrome 64): approximate with window resize + a light poll of the observed boxes' sizes.
  if (!W.ResizeObserver) {
    W.ResizeObserver = function (cb) { this._cb = cb; this._t = []; var self = this; this._tick = function () { self._check(); }; };
    var RP = W.ResizeObserver.prototype;
    RP.observe = function (el) { for (var i = 0; i < this._t.length; i++) if (this._t[i].el === el) return; this._t.push({ el: el, w: -1, h: -1 }); if (!this._iv) { this._iv = setInterval(this._tick, 250); W.addEventListener('resize', this._tick); } var s = this; setTimeout(function () { s._check(); }, 0); };
    RP.unobserve = function (el) { this._t = this._t.filter(function (t) { return t.el !== el; }); if (!this._t.length) this.disconnect(); };
    RP.disconnect = function () { this._t = []; clearInterval(this._iv); this._iv = 0; W.removeEventListener('resize', this._tick); };
    RP._check = function () {
      var out = [];
      for (var i = 0; i < this._t.length; i++) { var t = this._t[i], w = t.el.clientWidth, h = t.el.clientHeight; if (w !== t.w || h !== t.h) { t.w = w; t.h = h; var r = { x: 0, y: 0, top: 0, left: 0, width: w, height: h, right: w, bottom: h }; out.push({ target: t.el, contentRect: r, borderBoxSize: [{ inlineSize: t.el.offsetWidth, blockSize: t.el.offsetHeight }], contentBoxSize: [{ inlineSize: w, blockSize: h }] }); } }
      if (out.length) try { this._cb(out, this); } catch (e) { setTimeout(function () { throw e; }); }
    };
  }
  if (!W.IntersectionObserver) { // Chrome 58: report everything as visible once (lazy art loads immediately)
    W.IntersectionObserver = function (cb) { this._cb = cb; };
    W.IntersectionObserver.prototype.observe = function (el) { var s = this; setTimeout(function () { s._cb([{ target: el, isIntersecting: true, intersectionRatio: 1, boundingClientRect: el.getBoundingClientRect(), rootBounds: null }], s); }, 0); };
    W.IntersectionObserver.prototype.unobserve = function () {}; W.IntersectionObserver.prototype.disconnect = function () {}; W.IntersectionObserver.prototype.takeRecords = function () { return []; };
  }
  if (!W.requestIdleCallback) { W.requestIdleCallback = function (f) { return setTimeout(function () { f({ didTimeout: false, timeRemaining: function () { return 8; } }); }, 1); }; W.cancelIdleCallback = clearTimeout; }
  if (W.HTMLDialogElement === undefined) { // <dialog> (Chrome 37): open/close/showModal on a plain element
    def(HTMLElement.prototype, 'showModal', function () { this.setAttribute('open', ''); this.__wwModal = true; });
    def(HTMLElement.prototype, 'show', function () { this.setAttribute('open', ''); });
    def(HTMLElement.prototype, 'close', function (v) { if (!this.hasAttribute('open')) return; this.removeAttribute('open'); if (v !== undefined) this.returnValue = v; var e = D.createEvent('Event'); e.initEvent('close', false, false); this.dispatchEvent(e); });
  }
  if (W.CSS === undefined) W.CSS = {};
  if (!W.CSS.supports) W.CSS.supports = function () { return false; };
  if (!W.CSS.escape) W.CSS.escape = function (s) { return String(s).replace(/([^\w-])/g, '\\$1'); };
  if (W.performance && !W.performance.now) W.performance.now = function () { return Date.now(); };
  if (!W.matchMedia) W.matchMedia = function () { return { matches: false, addListener: function () {}, removeListener: function () {}, addEventListener: function () {}, removeEventListener: function () {} }; };
  else { // MediaQueryList.addEventListener('change') is Chrome 79+ (Safari 14); older ones only have addListener
    try { var mq = W.matchMedia('all'); if (!mq.addEventListener) { var MQ = Object.getPrototypeOf(mq); MQ.addEventListener = function (t, f) { if (t === 'change') this.addListener(f); }; MQ.removeEventListener = function (t, f) { if (t === 'change') this.removeListener(f); }; } } catch (e) { /* ignore */ }
  }
  if (W.DOMTokenList) { // classList.add/remove with several names (Chrome 26 ok) and replace (Chrome 61)
    def(DOMTokenList.prototype, 'replace', function (a, b) { if (!this.contains(a)) return false; this.remove(a); this.add(b); return true; });
  }
  if (!('dataset' in HTMLElement.prototype)) { /* Chrome 8+: always present */ }
  if (W.Element && !Element.prototype.getAnimations) def(Element.prototype, 'getAnimations', function () { return []; });
  if (W.Element && !Element.prototype.animate) def(Element.prototype, 'animate', function () { var a = { finished: Promise.resolve(), onfinish: null, cancel: function () {}, finish: function () {}, play: function () {}, pause: function () {}, reverse: function () {}, addEventListener: function () {}, removeEventListener: function () {} }; setTimeout(function () { if (a.onfinish) a.onfinish(); }, 0); return a; });
  // Proxy (Chromium 49) can't be polyfilled in general. The app uses one get-trap Proxy (listtable.js: the queue table reads S.queue/S.now
  // through it). This shim covers a get (and optional set) trap for the keys the target has when the proxy is made; other reads fall
  // through to the target (it is the prototype) and writes of known keys go to the target, like a real Proxy without a set trap.
  if (!W.Proxy) {
    W.Proxy = function (target, handler) {
      var p = Object.create(target), seen = {}, o = target;
      while (o && o !== Object.prototype) {
        Object.getOwnPropertyNames(o).forEach(function (k) {
          if (seen[k]) return; seen[k] = 1;
          Object.defineProperty(p, k, { configurable: true, enumerable: true,
            get: function () { return handler.get ? handler.get(target, k, p) : target[k]; },
            set: function (v) { if (handler.set) handler.set(target, k, v, p); else target[k] = v; } });
        });
        o = Object.getPrototypeOf(o);
      }
      return p;
    };
  }
})();
