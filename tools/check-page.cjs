// Headless acceptance check of the demo page (needs Playwright + Chromium):
// boots it, waits for the dashboard, prints timings, download size and the
// dashboard stats, saves screenshots, and checks keyboard input (Space pauses).
//   node tools/check-page.cjs <url> <outdir> [width=1600] [height=1000]
const { chromium } = require('playwright');
const fs = require('fs');
const [url, out, w = '1600', h = '1000'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const t0 = Date.now();
const T = () => ((Date.now() - t0) / 1000).toFixed(1);
const report = [];
const say = (...a) => { const l = `${T().padStart(6)} ${a.join(' ')}`; report.push(l); console.log(l); };

(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1 });
  let bytes = 0;
  page.on('response', (r) => { bytes += Number(r.headers()['content-length'] || 0); });
  page.on('pageerror', (e) => say('[pageerror]', e.message));
  page.on('console', (m) => { if (['error'].includes(m.type())) say('[console.error]', m.text().slice(0, 300)); });
  await page.goto(url);
  await page.waitForFunction(() => document.querySelector('#status')?.dataset.state === 'ok', null, { timeout: 300000 });
  say('status ok (terminals running); downloaded', (bytes / 1048576).toFixed(1), 'MiB');
  const ex = (c) => page.evaluate(async (c) => { const r = await window.vm.exec('bash', ['-c', c]); return (r.stdout + r.stderr).trim(); }, c);
  for (let i = 0; ; i++) {
    const g = await ex('DISPLAY=:0 xdotool search --name "MADS Dashboard" getwindowgeometry 2>/dev/null | grep Geometry || true');
    if (g.includes('1280x720')) break;
    if (i > 120) throw new Error('no dashboard window');
    await page.waitForTimeout(1000);
  }
  say('dashboard window up; downloaded', (bytes / 1048576).toFixed(1), 'MiB; image bytes read', ((await page.evaluate(() => window.imageBytesFetched?.() ?? 0)) / 1048576).toFixed(1), 'MiB');
  await page.waitForTimeout(25000);
  await page.screenshot({ path: `${out}/steady.png` });
  say('stats:', await ex('tail -n 1 /tmp/dashboard.log'));
  say('cpu:\n' + await ex('ps -eo pcpu,rss,comm --sort=-pcpu | head -9; cat /proc/loadavg; free -m | head -2'));
  // keyboard: Space toggles Pause in the dashboard
  const c = await page.locator('#screen').boundingBox();
  await page.mouse.click(c.x + c.width * 0.6, c.y + c.height * 0.5);
  await page.waitForTimeout(800);
  await page.keyboard.press('Space');
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/after-space.png` });
  await page.keyboard.press('Space');
  say('downloaded total', (bytes / 1048576).toFixed(1), 'MiB');
  fs.writeFileSync(`${out}/report.txt`, report.join('\n') + '\n');
  await browser.close();
})().catch((e) => { say('error', e.stack); fs.writeFileSync(`${out}/report.txt`, report.join('\n') + '\n'); process.exit(1); });
