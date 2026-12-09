// 사용: node tools/stage.js <html> <출력 폴더> <지수,지수,...>
// 척도 지수를 직접 정해 그 순간의 화면을 찍는다 (전환 중간 장면 확인용)
const path = require('path');
const { chromium } = require(path.join(process.env.TEMP, 'claude/s/794257186351/scratchpad/pw/node_modules/playwright'));
(async () => {
  const [html, out, exps] = process.argv.slice(2);
  const b = await chromium.launch({ channel: 'msedge', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('file:///' + path.resolve(html).split(path.sep).join('/'), { timeout: 180000 }); await p.waitForTimeout(6000);
  for (const e of exps.split(',')) {
    await p.evaluate((e) => { const a = window.scaleApp; a.tween = null; a.targetExponent = a.currentExponent = e; }, +e);
    await p.waitForTimeout(2500);
    await p.screenshot({ path: path.join(out, `st_${e}.png`) });
    console.log('shot', e);
  }
  await b.close();
})();
