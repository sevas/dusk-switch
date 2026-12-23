// Loads the extension in headless Firefox and checks the pixels of small local pages.
// npm i --no-save puppeteer pngjs && node test.js      (FIREFOX=path to use another Firefox)
const http = require("http"), assert = require("assert");
const puppeteer = require("puppeteer"), { PNG } = require("pngjs");
const sleep = ms => new Promise(r => setTimeout(r, ms));

const red = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#c83232"/></svg>');
const img = `style="position:absolute;left:0;top:0;width:200px;height:200px"`;
const GREY = [20, 20, 20], RED = [169, 74, 74]; // #c83232 after both filters: slightly faded, still red

// name: [html, expected colour at (600,400), expected colour at (100,100) if different]
const pages = {
  plain: ["<p>hi", GREY],
  white: ["<body style='background:#fff'><p>hi", GREY],
  oklchLight: ["<body style='background:oklch(1 0 0)'><p>hi", GREY],
  oklchDark: ["<body style='background:oklch(0 0 0)'><p>hi", [0, 0, 0]],
  darkWrapper: ["<body style='margin:0'><div style='background:#102030;height:100vh'>hi", [16, 32, 48]],
  lightWrapperOnDark: ["<body style='margin:0;background:#000'><div style='background:#fff;height:100vh'>hi", GREY],
  native: ["<style>body{background:#fff}@media(prefers-color-scheme:dark){body{background:#0a0a30}}</style><p>hi", [10, 10, 48]],
  colorScheme: ["<meta name=color-scheme content='light dark'><p>hi", null],
  image: [`<img ${img} src='${red}'>`, GREY, RED],
  picture: [`<picture><img ${img} src='${red}'></picture>`, GREY, RED],
  nested: [`<div style="background-image:none"><img ${img} src='${red}'></div>`, GREY, RED],
  csp: ["<p>hi", GREY],
};

const server = http.createServer(async (req, res) => {
  const name = req.url.slice(1);
  const headers = { "content-type": "text/html" };
  if (name === "csp") headers["content-security-policy"] = "default-src 'none'";
  res.writeHead(200, headers);
  if (name.startsWith("slow")) { // sends some page, then stalls
    const bg = name === "slowNative" ? "#0a0a30" : "#fff";
    res.write(`<!DOCTYPE html><style>body{background:${bg}}</style><body><p>${"hi ".repeat(500)}`);
    await sleep(3000);
    return res.end("<p>end");
  }
  res.end("<!DOCTYPE html>" + (pages[name]?.[0] ?? ""));
});

const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 6);

(async () => {
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await puppeteer.launch({
    browser: "firefox", headless: true, defaultViewport: { width: 1000, height: 600 },
    executablePath: process.env.FIREFOX || "C:/Program Files/Mozilla Firefox/firefox.exe",
  });
  let failed = 0;
  const check = (name, ok, info) => { console.log(ok ? "ok  " : "FAIL", name, info); if (!ok) failed++; };
  try {
    await browser.installExtension(process.env.EXT || __dirname);
    await sleep(2000);
    const page = await browser.newPage();
    const pixels = async () => {
      const png = PNG.sync.read(Buffer.from(await page.screenshot()));
      return (x, y) => [...png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 3)];
    };

    for (const [name, [, main, corner]] of Object.entries(pages)) {
      await page.goto(base + name);
      await sleep(300);
      const at = await pixels();
      const got = at(600, 400);
      check(name, main ? near(got, main) : Math.max(...got) < 80, got.join());
      if (corner) check(name + " media", near(at(100, 100), corner), at(100, 100).join());
    }

    // While loading: never light. After the 1.5 s cap: shown, still dark.
    for (const [name, final] of [["slowLight", GREY], ["slowNative", [10, 10, 48]]]) {
      const nav = page.goto(base + name);
      for (const t of [400, 400, 1200]) {
        await sleep(t);
        const got = (await pixels())(990, 590);
        check(name + " while loading", Math.max(...got) < 80, got.join());
      }
      const shown = await page.evaluate(() => getComputedStyle(document.body).opacity);
      check(name + " shown after the cap", shown === "1", "opacity " + shown);
      await nav;
      await sleep(300);
      const got = (await pixels())(990, 590);
      check(name + " loaded", near(got, final), got.join());
    }
  } finally {
    await browser.close();
    server.close();
  }
  assert.equal(failed, 0, failed + " check(s) failed");
  console.log("all passed");
})().catch(e => { console.error(e.message); process.exit(1); });
