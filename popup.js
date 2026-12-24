document.getElementById("version").textContent = `v${browser.runtime.getManifest().version}`;

// Schedule: dark mode only between two times (background.js enforces it).
(async () => {
  const [sched, from, to] = ["sched", "from", "to"].map(id => document.getElementById(id));
  const { schedule } = await browser.storage.local.get("schedule");
  if (schedule) ({ enabled: sched.checked, from: from.value, to: to.value } = schedule);
  const save = () => from.value && to.value &&
    browser.storage.local.set({ schedule: { enabled: sched.checked, from: from.value, to: to.value } });
  sched.onchange = from.onchange = to.onchange = save;
})();

// Per-site toggle.
(async () => {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const host = tab.url && new URL(tab.url).hostname;
  if (!host) return; // about: pages etc. — checkbox stays disabled

  const box = document.getElementById("on");
  document.getElementById("host").textContent = host;
  const { off = [] } = await browser.storage.local.get("off");
  box.checked = !off.includes(host);
  box.disabled = false;

  box.onchange = async () => {
    const { off = [] } = await browser.storage.local.get("off");
    const next = off.filter(h => h !== host);
    if (!box.checked) next.push(host);
    await browser.storage.local.set({ off: next });
  };
})();
