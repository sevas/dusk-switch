// Decides whether dark mode is active right now (schedule), and if so makes every page
// see `prefers-color-scheme: dark`, so sites with a native dark mode switch to it.

// "HH:MM" strings compare correctly as text. from > to means the window wraps past midnight.
function inWindow(now, from, to) {
  return from <= to ? now >= from && now < to : now >= from || now < to;
}

async function check() {
  const { schedule } = await browser.storage.local.get("schedule");
  const now = new Date().toTimeString().slice(0, 5);
  const active = !schedule?.enabled || inWindow(now, schedule.from, schedule.to);
  const setting = browser.browserSettings.overrideContentColorScheme;
  await (active ? setting.set({ value: "dark" }) : setting.clear({}));
  await browser.storage.local.set({ active }); // content scripts listen for this
}

// One at a time, so a check that read older settings can't finish last and win.
let queue = Promise.resolve();
const update = () => (queue = queue.then(check).catch(console.error));

update();
browser.alarms.create({ periodInMinutes: 1 });
browser.alarms.onAlarm.addListener(update);
browser.storage.onChanged.addListener(c => c.schedule && update());

// --- Questions from darken.js and content.js, which can't see other sites' images or the page around a frame ---

// Is this image a logo or icon that would vanish on a dark page? That is: see-through, mostly dark, few colours.
// Photos, and people cut out of one, have too many colours.
async function isDarkLogo(url) {
  if (!/^(https?|data):/.test(url)) return false;
  const blob = await (await fetch(url, { credentials: "omit", cache: "force-cache" })).blob();
  if (blob.type === "image/jpeg") return false; // never see-through
  const img = new Image();
  img.src = URL.createObjectURL(blob);
  try { await img.decode(); } finally { URL.revokeObjectURL(img.src); }
  const w = Math.min(256, img.naturalWidth || 256);
  const h = Math.min(256, Math.ceil(w * (img.naturalHeight / img.naturalWidth || 1)));
  const ctx = Object.assign(document.createElement("canvas"), { width: w, height: h }).getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);
  let clear = 0, solid = 0, dark = 0;
  const colours = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, a] = data.subarray(i, i + 4);
    if (a < 30) clear++;
    if (a < 200) continue;
    solid++;
    if (0.2126 * r + 0.7152 * g + 0.0722 * b < 90) dark++;
    const c = (r >> 5) << 6 | (g >> 5) << 3 | b >> 5;
    colours.set(c, (colours.get(c) ?? 0) + 1);
  }
  const main = [...colours.values()].sort((a, b) => b - a).slice(0, 4).reduce((a, b) => a + b, 0);
  return clear > w * h * 0.1 && dark > solid * 0.5 && main > solid * 0.85;
}

browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg.image) return isDarkLogo(msg.image).catch(() => false);
  return Promise.resolve(new URL(sender.tab.url).hostname); // msg.site
});
