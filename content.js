// Native dark mode is already requested by background.js. Here we check the result:
// if the page still renders light, the site has no dark mode, so invert it with CSS.
// Until that can be judged, a plain dark cover hides the page so it never flashes white.

const makeStyle = css => Object.assign(document.createElement("style"), { textContent: css });

const cover = makeStyle(`
  html { background: #141414 !important; }
  body { opacity: 0 !important; }`);

// invert(0.92) maps white to #141414 instead of pure black. Media gets the inverse of that
// (1.19 = 1 / 0.84); very saturated colours still fade a bit, because filters clip out-of-range
// values. Nested media must not be undone twice.
const MEDIA = `:is(img, video, canvas, iframe, embed, object, [style*="background-image"])`;
const invert = makeStyle(`
  html { filter: invert(0.92) hue-rotate(180deg) !important; background: #fff !important; }
  ${MEDIA} { filter: invert(1) hue-rotate(180deg) contrast(1.19) !important; }
  ${MEDIA} ${MEDIA} { filter: none !important; }`);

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

// Is the background visible behind `el` dark? undefined = can't tell (it's a picture).
function darkBehind(el) {
  const chain = [];
  for (; el; el = el.parentElement) chain.push(el);
  // An unpainted <html> shows <body>'s background, even below a short body.
  if (document.body) chain.push(document.body);
  for (const el of chain) {
    if (el.matches("img, video, canvas, iframe, embed, object")) return undefined;
    const s = getComputedStyle(el);
    const [r, g, b, a] = rgba(s.backgroundColor);
    if (a >= 0.5) return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
    if (s.backgroundImage.includes("url(")) return undefined;
  }
  // Nothing painted a background: the canvas is dark only if the page opted into a dark color-scheme.
  return getComputedStyle(document.documentElement).colorScheme.includes("dark");
}

// Majority vote over a grid of points on screen, so wrappers that paint the page count.
function pageIsDark() {
  const at = [0.1, 0.3, 0.5, 0.7, 0.9];
  const votes = at.flatMap(x => at.map(y => document.elementFromPoint(innerWidth * x, innerHeight * y)))
    .filter(Boolean).map(darkBehind).filter(v => v !== undefined);
  if (!votes.length) return !!darkBehind(document.body ?? document.documentElement);
  return votes.filter(Boolean).length > votes.length / 2;
}

let ready = false; // is there enough page to judge?

async function update() {
  // If storage fails, carry on with defaults rather than leave the page covered.
  const { off = [], active = true } = await browser.storage.local.get(["off", "active"]).catch(() => ({}));
  const enabled = active && !off.includes(location.hostname);
  if (enabled && !ready) return; // keep the cover
  cover.remove();
  invert.remove(); // our styles change the background, so measure without them
  if (enabled && !pageIsDark()) document.documentElement.append(invert);
}

function judge() {
  if (!document.body) return;
  ready = true;
  update();
}

if (document.documentElement?.localName === "html") { // not SVG or XML files
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  // Synchronous, before the first paint. A light scheme means we're outside the schedule.
  if (scheme.matches) document.documentElement.append(cover);
  update();
  document.addEventListener("DOMContentLoaded", judge);
  addEventListener("load", judge); // late stylesheets can change the verdict
  setTimeout(judge, 1500); // don't hide a slow page for longer than this
  browser.storage.onChanged.addListener(c => (c.off || c.active) && update());
  // Sites with native dark mode repaint when the scheme flips; re-measure then too.
  scheme.addEventListener("change", update);
}
