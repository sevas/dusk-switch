// Recolours a light page: backgrounds, text and borders get a dark version of their own colour.
// Images are only dimmed, except dark logos and icons, which are turned light. content.js decides when to call darken()/undarken().

const BASE = `
  :root { color-scheme: dark !important; }
  iframe { color-scheme: dark !important; } /* the same as inside, or Firefox makes see-through frames opaque */
  img, video, canvas, embed, object, image { filter: brightness(0.8) !important; }`;
const FREEZE = "*, ::before, ::after { transition: none !important; }";
const framed = window !== window.top;
const SKIP = new Set(["head", "script", "style", "link", "meta", "title", "template", "noscript", "br"]);

// For !important rules the first layer of the page wins, over any selector and any later layer. So all our
// styles go in a layer, and are prepended to come before the page's own.
const LAYER = "@layer dusk{";
const makeStyle = css => {
  const s = document.createElementNS("http://www.w3.org/1999/xhtml", "style");
  s.textContent = LAYER + css + "}";
  return s;
};

// --- Colours ---------------------------------------------------------------------------------

// [r, g, b, a] of any computed colour. Non-rgb() ones (oklch, color(), ...) are converted by a canvas.
function rgba(color) {
  if (color.startsWith("rgb")) {
    const [r, g, b, a = 1] = color.match(/[\d.]+/g).map(Number);
    return [r, g, b, a];
  }
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b, a / 255];
}

// New OKLab lightness (0 black, 1 white). Backgrounds end up in 0-0.46 and text in 0.75-0.93, so text
// stays readable on any background. Already dark backgrounds stay dark. 0.191 is #141414.
const LIGHTNESS = {
  bg: L => (L > 0.55 ? 0.191 + (1 - L) * 0.6 : L * 0.84),
  text: L => (L < 0.6 ? 0.93 - L * 0.3 : 0.75 + (L - 0.6) * 0.45),
  border: L => 0.3 + (1 - L) * 0.5,
};

const cache = new Map();
function recolor(color, kind) {
  const key = kind + color;
  let out = cache.get(key);
  if (out === undefined) {
    const [r, g, b, alpha] = rgba(color);
    if (alpha === 0) out = null; // nothing to recolour
    else {
      const [R, G, B] = [r, g, b].map(v => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
      const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
      const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
      const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
      const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
      const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
      const L2 = LIGHTNESS[kind](L);
      const c = Math.min(1, L2 / (L || 1)); // darker colours can hold less saturation
      out = `oklab(${L2.toFixed(3)} ${(A * c).toFixed(3)} ${(Bb * c).toFixed(3)} / ${alpha})`;
    }
    cache.set(key, out);
  }
  return out;
}

// --- Measuring an element --------------------------------------------------------------------

const COLOR_IN_LIST = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g;

// url -> is it a dark logo, or the elements waiting for the answer
const logos = new Map();
function isDarkLogo(url, el) {
  const known = logos.get(url);
  if (typeof known === "boolean") return known;
  if (known) known.add(el);
  else {
    const waiting = new Set([el]);
    logos.set(url, waiting);
    browser.runtime.sendMessage({ image: url }).catch(() => false).then(dark => {
      logos.set(url, dark);
      if (!dark || !on) return;
      for (const e of waiting) queue.add(e);
      schedule();
    });
  }
  return false;
}

// The address of the image el consists of, if it's small enough for a logo or an icon.
function logoUrl(el, s, pseudo) {
  const isImg = !pseudo && el.localName === "img";
  const height = pseudo ? parseFloat(s.height) : el.getBoundingClientRect().height;
  if (!(height <= 150) || s.filter !== "none") return "";
  let url = isImg ? el.currentSrc : s.backgroundImage.match(/^url\("((?:[^"\\]|\\.)*)"\)$/)?.[1].replace(/\\(.)/g, "$1");
  if (!url || /\.jpe?g\b/i.test(url)) return "";
  if (!isImg) {
    if (!height) return "";
    // Flipping the element would flip its text too, unless that's only there for screen readers.
    const shows = n => (n.nodeType === Node.TEXT_NODE ? n.data.trim() && s.textIndent === "0px" && s.fontSize !== "0px"
      : n.nodeType === Node.ELEMENT_NODE && n.getBoundingClientRect().width > 2);
    if (!pseudo && [...el.childNodes].some(shows)) return "";
  }
  return url;
}

function declarations(el, s, pseudo) {
  const out = [];
  const set = (prop, color, kind) => {
    const c = recolor(color, kind);
    if (c) out.push(`${prop}:${c}!important`);
  };
  // Unstyled form controls follow color-scheme; recolouring them would lose the native look.
  const native = /^(input|button|select|textarea)$/.test(el.localName) &&
    /^(inset|outset)$/.test(s.borderTopStyle) && /^rgb\((255, 255, 255|233, 233, 237)\)$/.test(s.backgroundColor);
  if (native) return "";

  set("color", s.color, "text");
  // The bars that draw a menu icon are backgrounds too, but have to stand out like text.
  const [short, long] = [parseFloat(s.width), parseFloat(s.height)].sort((a, b) => a - b);
  // So are icons cut out with a mask.
  const icon = (short <= 6 && long <= 60) || s.maskImage.includes("url(");
  set("background-color", s.backgroundColor, icon ? "text" : "bg");
  const logo = logoUrl(el, s, pseudo);
  if (logo && isDarkLogo(logo, el)) out.push("filter:invert(1) hue-rotate(180deg) brightness(0.9)!important");
  if (s.boxShadow !== "none") {
    out.push(`box-shadow:${s.boxShadow.replace(COLOR_IN_LIST, c => recolor(c, "bg") ?? c)}!important`);
  }
  if (s.backgroundImage.includes("gradient(")) {
    const kind = s.backgroundClip.includes("text") ? "text" : "bg";
    // Split off url(...) so nothing inside an address is touched.
    const image = s.backgroundImage.split(/(url\("(?:[^"\\]|\\.)*"\))/)
      .map(p => (p.startsWith("url(") ? p : p.replace(COLOR_IN_LIST, c => recolor(c, kind) ?? c))).join("");
    out.push(`background-image:${image}!important`);
  }
  for (const side of ["Top", "Right", "Bottom", "Left"]) {
    if (s[`border${side}Width`] !== "0px") set(`border-${side.toLowerCase()}-color`, s[`border${side}Color`], "border");
  }
  if (el.namespaceURI === "http://www.w3.org/2000/svg") {
    if (/^(rgb|hsl|ok|lab|lch|color)/.test(s.fill)) set("fill", s.fill, "text");
    if (/^(rgb|hsl|ok|lab|lch|color)/.test(s.stroke)) set("stroke", s.stroke, "text");
  }
  return out.join(";");
}

// [[pseudo-element, declarations], ...] as JSON, so equal elements share one set of rules.
function rulesFor(el) {
  const rules = [];
  for (const pseudo of ["", "::before", "::after"]) {
    const s = getComputedStyle(el, pseudo || null);
    if (pseudo && (s.content === "none" || s.content === "normal")) continue;
    const d = declarations(el, s, pseudo);
    if (d) rules.push([pseudo, d]);
  }
  // A page that paints nothing at all shows the browser's own canvas: give it our grey. A frame shows the page behind.
  if (!framed && el === document.documentElement && document.body) {
    const bare = [el, document.body].every(e => {
      const s = getComputedStyle(e);
      return s.backgroundImage === "none" && rgba(s.backgroundColor)[3] === 0;
    });
    if (bare) rules.push(["", "background-color:#141414!important"]);
  }
  return rules.length ? JSON.stringify(rules) : "";
}

// --- Applying it, and keeping up with the page -------------------------------------------------

const roots = new Map(); // document or shadow root -> { base, sheet, observer }
const ids = new Map(); // rules -> number used in the data-dusk attribute
let queue = new Set();
let scheduled = 0;
let on = false;

// Rich text editors often live in a frame, and what's in there gets saved or sent: leave no marks.
const isEditor = () => framed && (document.designMode === "on" || !!document.body?.isContentEditable);

function addRoot(root) {
  const parent = root === document ? document.documentElement : root;
  const base = makeStyle(BASE), sheet = makeStyle([...ids].flatMap(([r, id]) => ruleTexts(r, id)).join("\n"));
  parent.prepend(base, sheet);
  const observer = new MutationObserver(onMutations);
  observer.observe(root, {
    subtree: true, childList: true, attributes: true, attributeOldValue: true, attributeFilter: ["class", "style"],
  });
  roots.set(root, { base, sheet, observer });
}

const ruleTexts = (rules, id) => JSON.parse(rules).map(([pseudo, d]) => `[data-dusk="${id}"]${pseudo}{${d}}`);

function enqueue(node) {
  if (node.nodeType !== Node.ELEMENT_NODE && node !== document && !roots.has(node)) return;
  const all = [...(node.nodeType === Node.ELEMENT_NODE ? [node] : []), ...node.querySelectorAll("*")];
  for (const el of all) {
    if (SKIP.has(el.localName)) continue;
    queue.add(el);
    const shadow = el.openOrClosedShadowRoot;
    if (shadow && !roots.has(shadow)) { addRoot(shadow); enqueue(shadow); }
  }
}

function flush() {
  scheduled = 0;
  if (!on || !queue.size) return;
  if (isEditor()) return undarken();
  if (ids.size > 5000) { undarken(); return darken(); } // animated colours pile up rules: start afresh
  const start = performance.now();
  const els = [...queue].filter(el => el.isConnected);
  queue = new Set();
  // Measure the page's own colours: our sheets off, and transitions off so that switching doesn't animate.
  const freezes = [];
  for (const [root, { base, sheet }] of roots) {
    const f = makeStyle(FREEZE);
    (root === document ? document.documentElement : root).prepend(f);
    freezes.push(f);
    base.disabled = sheet.disabled = true;
  }
  const measured = els.map(rulesFor);
  const fresh = [];
  els.forEach((el, i) => {
    const rules = measured[i];
    if (!rules) return el.removeAttribute("data-dusk");
    if (!ids.has(rules)) { ids.set(rules, ids.size); fresh.push(rules); }
    el.setAttribute("data-dusk", ids.get(rules));
  });
  for (const { base, sheet } of roots.values()) {
    base.disabled = sheet.disabled = false;
    const layer = sheet.sheet.cssRules[0];
    for (const rules of fresh) {
      for (const rule of ruleTexts(rules, ids.get(rules))) layer.insertRule(rule, layer.cssRules.length);
    }
  }
  for (const el of els) getComputedStyle(el).color; // settle before transitions come back
  freezes.forEach(f => f.remove());
  pause = (performance.now() - start) * 4;
  last = performance.now();
}

// Before the next paint, unless the page is so heavy that this would eat more than ~20% of the time.
let pause = 0, last = -Infinity;
function schedule() {
  if (scheduled || !queue.size) return;
  scheduled = 1;
  const wait = last + (pause > 60 ? pause : 0) - performance.now();
  if (wait > 0) setTimeout(() => requestAnimationFrame(flush), wait);
  else requestAnimationFrame(flush);
}

const COLOURFUL = /color|background|border|fill|stroke/;
function onMutations(list) {
  // Widgets that rewrite their innerHTML throw our styles out, or replace them with dead copies: start that root again.
  for (const [root, { sheet, observer }] of roots) {
    if (sheet.parentNode) continue;
    observer.disconnect();
    for (const s of root.querySelectorAll("style")) if (s.textContent.startsWith(LAYER)) s.remove();
    addRoot(root);
    enqueue(root);
  }
  for (const m of list) {
    if (m.type === "attributes") {
      // Scripts that animate position or size change `style` constantly: ignore those.
      if (m.attributeName === "style" && !COLOURFUL.test(m.oldValue + m.target.getAttribute("style"))) continue;
      if (m.attributeName === "class" && m.oldValue === m.target.getAttribute("class")) continue;
      enqueue(m.target);
    } else {
      for (const n of m.addedNodes) {
        if (n.localName === "style" && !n.textContent.startsWith(LAYER)) enqueue(document); // new page styles
        else enqueue(n);
      }
    }
  }
  schedule();
}

// ponytail: hover styles that recolour *descendants* of the hovered element are missed; queue subtrees if it matters.
function onPointer(e) {
  for (const n of e.composedPath()) if (n.nodeType === Node.ELEMENT_NODE) queue.add(n);
  schedule();
}
function onLoad(e) {
  if (e.target.localName === "link") enqueue(document);
  else if (e.target.localName === "img") {
    if (e.target.height <= 150) queue.add(e.target); // could be a logo
  }
  schedule();
}
const LISTENERS = [["pointerover", onPointer], ["pointerout", onPointer], ["focusin", onPointer], ["focusout", onPointer], ["load", onLoad]];

function darken() {
  if (on || isEditor()) return;
  on = true;
  addRoot(document);
  enqueue(document);
  flush();
  for (const [type, fn] of LISTENERS) document.addEventListener(type, fn, true);
}

function undarken() {
  if (!on) return;
  on = false;
  for (const [type, fn] of LISTENERS) document.removeEventListener(type, fn, true);
  for (const [root, { base, sheet, observer }] of roots) {
    observer.disconnect();
    base.remove();
    sheet.remove();
    for (const el of root.querySelectorAll("[data-dusk]")) el.removeAttribute("data-dusk");
  }
  roots.clear();
  ids.clear();
  queue.clear();
}
