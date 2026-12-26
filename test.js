// Loads the extension in headless Firefox and checks the pixels of small local pages.
// npm i --no-save puppeteer pngjs && node test.js      (FIREFOX=path to use another Firefox)
const http = require("http"), assert = require("assert");
const puppeteer = require("puppeteer"), { PNG } = require("pngjs");
const sleep = ms => new Promise(r => setTimeout(r, ms));

const red = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#c83232"/></svg>');
const img = `style="position:absolute;left:0;top:0;width:200px;height:200px"`;
const svg = inner => `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="140">${inner}</svg>`;
const uri = s => "data:image/svg+xml," + encodeURIComponent(s).replace(/'/g, "%27");
const LOGO = svg('<rect x="50" y="50" width="100" height="80" fill="#111"/>'); // see-through around a dark shape
const small = `style="position:absolute;left:0;top:0;width:200px;height:140px"`;
const fill = "position:fixed;inset:0;width:100%;height:100%;border:0";
const GREY = [20, 20, 20], RED = [160, 40, 40]; // #c83232 at 80% brightness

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
  yellowImage: [`<img ${img} src='${red.replace("c83232", "e6e68c")}'>`, GREY, [184, 184, 112]],
  cssImage: [`<style>div{background:url("${red}")}</style><div ${img}></div>`, GREY, [200, 50, 50]],
  ampersand: [`<style>div{background:linear-gradient(#0000,#0000),url("${red}#a&b}c")}</style><div ${img}></div>`, GREY, [200, 50, 50]],
  darkHeader: [`<div ${img.replace("200px;height", "100%;height")} class=h></div><style>.h{background:#102030}</style>`, GREY, "dark"],
  added: [`<script>setTimeout(()=>{const d=document.createElement("div");d.style="background:#fff;position:absolute;inset:0";document.body.append(d)},100)</script>`, GREY],
  restyled: [`<style>.x{background:#fff;position:absolute;inset:0;transition:all .1s}</style><div id=d></div><script>setTimeout(()=>d.className="x",100)</script>`, GREY],
  shadow: [`<div id=h></div><script>h.attachShadow({mode:"closed"}).innerHTML="<style>p{background:#fff;position:absolute;inset:0;margin:0}</style><p>hi"</script>`, GREY],
  shadowRewritten: [`<div id=h></div><script>const r=h.attachShadow({mode:"open"});r.innerHTML="<style>p{background:#fff;position:absolute;inset:0;margin:0}</style><p>hi";setTimeout(()=>r.innerHTML+="<b>x</b>",150)</script>`, GREY],
  hover: ["<style>div{position:absolute;inset:0}div:hover{background:#fff}</style><div>hi</div>", GREY],
  important: ["<style>#d#d{background:#fff!important;position:absolute;inset:0}</style><div id=d>hi</div>", GREY],
  layered: ["<style>@layer a{div{background:#fff!important;position:absolute;inset:0}}</style><div>hi</div>", GREY],
  overlay: ["<body style='margin:0'><div style='height:100vh'>hi</div><div style='position:fixed;inset:0;background:#000a'></div>", [7, 7, 7]],
  frame: [`<p>hi<iframe srcdoc='<p>hi' style='${fill}'></iframe>`, GREY],
  frameWhite: [`<p>hi<iframe srcdoc='<body style="background:#fff">hi' style='${fill}'></iframe>`, GREY],
  frameElsewhere: [`<p>hi<script>document.write('<iframe src="http://localhost:'+location.port+'/white" style="${fill}"></iframe>')</script>`, GREY],
  frameOnNative: [`<style>body{background:#fff}@media(prefers-color-scheme:dark){body{background:#0a0a30}}</style><p>hi<iframe srcdoc='<p>hi' style='${fill}'></iframe>`, [10, 10, 48]],
  frameBackdrop: [`<p>hi<iframe srcdoc='<div style="position:fixed;inset:0;background:#000b"><div style="position:absolute;left:58%;top:60%;width:9%;height:15%;background:#fff">' style='${fill}'></iframe>`, GREY],
  frameEditor: [`<p>hi<iframe srcdoc='<body contenteditable style="background:#fff">hi' style='${fill}'></iframe>`, [255, 255, 255]],
  logo: [`<img ${small} src='${uri(LOGO)}'>`, GREY, "light"],
  logoElsewhere: [`<script>document.write('<img ${small} src="http://localhost:'+location.port+'/logo.svg">')</script>`, GREY, "light"],
  logoLate: [`<img id=i ${small}><script>setTimeout(()=>i.src="${uri(LOGO)}",150)</script>`, GREY, "light"],
  logoBackground: [`<style>a{background:url("${uri(LOGO)}")}a span{position:absolute;width:1px;height:1px;overflow:hidden}</style><a ${small}><span>Name</span></a>`, GREY, "light"],
  logoWithText: [`<style>a{background:url("${uri(LOGO)}")}</style><a ${small}>Name</a>`, GREY, "dark"],
  logoOnWhite: [`<img ${small} src='${uri(svg('<rect width="200" height="140" fill="#fff"/><rect x="50" y="50" width="100" height="80" fill="#111"/>'))}'>`, GREY, "dark"],
  cutOut: [`<img ${small} src='${uri(svg(Array.from({ length: 40 }, (_, i) => `<rect x="${50 + i * 2.5}" y="50" width="2.5" height="80" fill="hsl(${i * 9} 80% ${8 + i % 5 * 6}%)"/>`).join("")))}'>`, GREY, "dark"],
  mask: [`<style>i{background:#111;mask:url("${uri(LOGO)}")}</style><i ${small}></i>`, GREY, "light"],
  frameInPage: ["<p>hi<iframe srcdoc='<p>hi' style='position:absolute;inset:0;width:100%;height:100%;border:0'></iframe>", GREY],
  shadowColor: ["<div style='width:9px;height:9px;box-shadow:0 0 0 2000px #fff'></div>", GREY],
  menuBars: ["<div style='position:absolute;left:80px;top:98px;width:40px;height:4px;background:#210040'></div>", GREY, "light"],
  bigDarkHeader: ["<body style='margin:0;background:#fff'><div style='background:#0a0a30;height:100vh'></div><div style='position:absolute;left:0;top:0;width:200px;height:200px;background:#fff'></div>", [8, 8, 38], GREY],
  fading: ["<style>*{transition:all 1s}body{margin:0;background:#fff}div{background:#fff;height:100vh}</style><div>hi</div><img src=/slowImage>", GREY],
  csp: ["<p>hi", GREY],
};

const server = http.createServer(async (req, res) => {
  const name = req.url.slice(1);
  const headers = { "content-type": "text/html" };
  if (name === "logo.svg") headers["content-type"] = "image/svg+xml";
  if (name === "csp") headers["content-security-policy"] = "default-src 'none'";
  res.writeHead(200, headers);
  if (name === "logo.svg") return res.end(LOGO);
  if (name === "slowImage") { await sleep(200); return res.end(); } // makes "load" come after the first verdict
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
  await new Promise(r => server.listen(0, r));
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
      const c = at(100, 100);
      if (corner) check(name + " corner", corner === "dark" ? Math.max(...c) < 60 : corner === "light" ? Math.min(...c) > 160 : near(c, corner), c.join());
    }

    // Hovering must not bring a light background back, and text must stay light on it.
    await page.goto(base + "hover");
    await page.mouse.move(600, 400);
    await sleep(300);
    check("hover", near((await pixels())(600, 400), GREY), (await pixels())(600, 400).join());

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
