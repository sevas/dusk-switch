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
