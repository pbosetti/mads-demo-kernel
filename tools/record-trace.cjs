// Records the prefetch trace for the current image: boots the demo page
// (served locally, without a trace), waits until the dashboard draws, then
// writes the blocks it read, in order of first use, next to the manifest.
// Rerun it whenever web/img/ changes. Needs Playwright + Chromium.
//   node serve.mjs web 8080 &  node tools/record-trace.cjs http://localhost:8080/ web/img/mads-demo.trace.json
const { chromium } = require('playwright');
const fs = require('fs');
const [base, out] = process.argv.slice(2);
(async () => {
  const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const url = new URL(base); url.searchParams.set('prefetch', '0');
  await page.goto(url.href);
  await page.waitForFunction(() => document.querySelector('#status')?.dataset.state === 'ok', null, { timeout: 300000 });
  const ex = (c) => page.evaluate(async (c) => (await window.vm.exec('bash', ['-c', c])).stdout.trim(), c);
  for (let i = 0; ; i++) { // the dashboard has drawn a few seconds' worth of frames
    if (Number(await ex('grep -c "^stats:" /tmp/dashboard.log 2>/dev/null || echo 0')) >= 5) break;
    if (i > 240) throw new Error('the dashboard did not start');
    await page.waitForTimeout(1000);
  }
  const t = await page.evaluate(() => window.diskTrace());
  fs.writeFileSync(out, JSON.stringify(t) + '\n');
  console.log(`${out}: ${t.blocks.length} blocks of ${t.blockSize / 1024} KiB (${(t.blocks.length * t.blockSize / 1048576).toFixed(1)} MiB)`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
