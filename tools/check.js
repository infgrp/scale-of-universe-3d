// 전체 점검: 모든 대상 순회, 비교 모드, 키 이동, 자동 투어. 오류가 있으면 출력한다.
const path = require('path');
const { chromium } = require(path.join(process.env.TEMP, 'claude/s/794257186351/scratchpad/pw/node_modules/playwright'));
(async () => {
  const url = process.argv[2];
  const b = await chromium.launch({ channel: 'msedge', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message + ' @ ' + (e.stack || '').split('\n')[1]));
  const t0 = Date.now(); await p.goto(url, { timeout: 180000 }); await p.waitForFunction(() => !!window.scaleApp, null, { timeout: 180000 }); console.log('start ms', Date.now() - t0);
  await p.waitForTimeout(3000);
  const ids = await p.evaluate(() => window.scaleApp.sortedObjects.map(o => o.id));
  for (const id of ids) { await p.evaluate((id) => { const a = window.scaleApp; a.selectObject(a.objectMap.get(id), true); a.currentExponent = a.targetExponent; }, id); await p.waitForTimeout(500); }
  console.log('toured', ids.length, 'errors so far', errs.length);
  await p.click('#btnModeCompare'); await p.waitForTimeout(1500);
  for (let i = 0; i < 5; i++) { await p.click('.compare-preset >> nth=' + i); await p.waitForTimeout(1200); }
  await p.screenshot({ path: 'tools/out3/compare.png' });
  console.log('compare:', await p.evaluate(() => document.getElementById('compareRatioTitle').textContent), '| tickers', await p.evaluate(() => (window.scaleApp.builder.tickers || []).length), 'anim', await p.evaluate(() => window.scaleApp.builder.animatedNodes.length));
  await p.click('#btnModeExplore'); await p.waitForTimeout(800);
  await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(400); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(400);
  console.log('selected', await p.evaluate(() => window.scaleApp.selectedObject.id), 'banner:', await p.evaluate(() => document.getElementById('pairBanner').textContent));
  const fps = await p.evaluate(() => window.scaleApp.engine.getFps().toFixed(1)); console.log('fps (software GL)', fps);
  console.log('errors', errs);
  await b.close();
})();
