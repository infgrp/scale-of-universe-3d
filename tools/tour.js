// 사용: node tools/tour.js <html> <시작 id> <출력 폴더> [장수] [간격ms]
// 시작 대상에서 자동 투어를 켜고 일정 간격으로 화면을 찍는다 (단계별 비교가 제대로 멈추는지 확인용)
const path = require('path');
const { chromium } = require(path.join(process.env.TEMP, 'claude/s/794257186351/scratchpad/pw/node_modules/playwright'));
(async () => {
  const [html, id, out, n, gap] = process.argv.slice(2);
  const b = await chromium.launch({ channel: 'msedge', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.on('pageerror', e => console.log('ERR', e.message));
  await p.goto('file:///' + path.resolve(html).split(path.sep).join('/'), { timeout: 180000 }); await p.waitForTimeout(6000);
  if (id === 'LEFT') await p.evaluate(() => { const el = document.getElementById('scaleSlider'); el.value = el.min; el.dispatchEvent(new Event('input', { bubbles: true })); });   // 슬라이더를 맨 왼쪽으로
  else await p.evaluate((id) => { const a = window.scaleApp; a.selectObject(a.objectMap.get(id), true); a.tween = null; a.currentExponent = a.targetExponent; a.hideDetailCard(); }, id);
  await p.waitForTimeout(2500);
  await p.click('#btnAutoTour');
  for (let i = 0; i < (+n || 8); i++) {
    await p.waitForTimeout(+gap || 1500);
    const st = await p.evaluate(() => { const a = window.scaleApp; return `exp=${a.currentExponent.toFixed(2)} tween=${!!a.tween} hold=${a.tourHold === undefined ? '-' : a.tourHold.toFixed(1)} sel=${a.selectedObject && a.selectedObject.id} camX=${a.camera.target.x.toFixed(2)}`; });
    await p.screenshot({ path: path.join(out, `tour${i}.png`) });
    console.log(i, st);
  }
  await b.close();
})();
