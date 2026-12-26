// Native dark mode is already requested by background.js. Here we check the result:
// if the page still renders light, the site has no dark mode, so darken.js recolours it.
// Until that can be judged, a plain dark cover hides the page so it never flashes white.

// Not in frames, where the cover would hide the page around them. Those only need the same color-scheme as that
// page: if it differs, Firefox makes the frame opaque.
const blend = makeStyle(`${framed ? ":root, " : ""}iframe { color-scheme: dark !important; }`);
const cover = framed ? blend : makeStyle(`
  html { background: #141414 !important; }
  body { opacity: 0 !important; }`);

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
    if (a >= 0.9) return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
    if (s.backgroundImage.includes("url(")) return undefined;
  }
  // Nothing painted a background: the canvas is dark only if the page opted into a dark color-scheme.
  return getComputedStyle(document.documentElement).colorScheme.includes("dark");
}

// What's on screen at a point, looking through banners, dialogs and their backdrops when there is a page behind.
const floats = el => !!el && (getComputedStyle(el).position === "fixed" || floats(el.parentElement));
function elementAt(x, y) {
  const stack = document.elementsFromPoint(x, y);
  return stack.find(el => el !== document.body && el !== document.documentElement && !floats(el)) ?? stack[0];
}

// A vote over a grid of points on screen, so wrappers that paint the page count. It takes a clear majority:
// a big dark header isn't a dark page, and recolouring a page that was dark already changes little.
function pageIsDark() {
  // A page that paints itself light is light, even when a dark header fills the first screen.
  const [r, g, b, a] = document.body ? rgba(getComputedStyle(document.body).backgroundColor) : [0, 0, 0, 0];
  if (a >= 0.5 && 0.2126 * r + 0.7152 * g + 0.0722 * b >= 128) return false;
  const at = [0.1, 0.3, 0.5, 0.7, 0.9];
  const votes = at.flatMap(x => at.map(y => elementAt(innerWidth * x, innerHeight * y)))
    .filter(Boolean).map(darkBehind).filter(v => v !== undefined);
  if (!votes.length) return !!darkBehind(document.body ?? document.documentElement);
  return votes.filter(Boolean).length >= votes.length * 0.75;
}

// The switch in the popup is about the site in the address bar, also for frames from elsewhere.
const site = framed ? browser.runtime.sendMessage({ site: true }).catch(() => location.hostname) : location.hostname;

let ready = false; // is there enough page to judge?

async function update() {
  // If storage fails, carry on with defaults rather than leave the page covered.
  const { off = [], active = true } = await browser.storage.local.get(["off", "active"]).catch(() => ({}));
  const enabled = active && !off.includes(await site);
  if (enabled && !ready) return; // keep the cover
  cover.remove();
  blend.remove();
  undarken(); // measure the page's own colours
  const freeze = makeStyle(FREEZE); // or colours still fading back from ours get judged
  document.documentElement.prepend(freeze);
  const dark = pageIsDark();
  freeze.remove();
  if (enabled && !dark) darken();
  else if (enabled && !isEditor()) document.documentElement.prepend(blend);
}

function judge() {
  if (!document.body) return;
  ready = true;
  update();
}

if (document.documentElement?.localName === "html") { // not SVG or XML files
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  // Synchronous, before the first paint. A light scheme means we're outside the schedule.
  if (scheme.matches) document.documentElement.prepend(cover);
  update();
  document.addEventListener("DOMContentLoaded", judge);
  addEventListener("load", judge); // late stylesheets can change the verdict
  setTimeout(judge, 1500); // don't hide a slow page for longer than this
  browser.storage.onChanged.addListener(c => (c.off || c.active) && update());
  // Sites with native dark mode repaint when the scheme flips; re-measure then too.
  scheme.addEventListener("change", update);
}
