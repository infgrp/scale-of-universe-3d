// 사용: node tools/shot.js <html 경로> <대상 id[,id...]> <출력 폴더> [alpha,beta]
// 각 대상을 화면 가운데에 크게 놓고 (설명 카드 숨김) 스크린샷을 찍는다. 페이지 오류는 ERR 로 출력.
const path = require('path');
const { chromium } = require(path.join(process.env.TEMP, 'claude/s/794257186351/scratchpad/pw/node_modules/playwright'));
(async () => {
  const [html, ids, out, ang] = process.argv.slice(2);
  const b = await chromium.launch({ channel: 'msedge', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1400, height: 900 } });
  p.on('pageerror', e => console.log('ERR', e.message, (e.stack || '').split('\n').slice(1, 3).join(' | ')));
  await p.goto(/^https?:/.test(html) ? html : 'file:///' + path.resolve(html).split(path.sep).join('/'), { timeout: 180000 }); await p.waitForTimeout(6000);
  if (!(await p.evaluate(() => !!window.scaleApp))) { console.log('ERR app did not start:', await p.evaluate(() => document.getElementById('loadingStatus')?.textContent)); await b.close(); return; }
  for (const id of ids.split(',')) {
    await p.evaluate(([id, ang]) => { const a = window.scaleApp; const o = a.objectMap.get(id); a.selectObject(o, true); a.tween = null; a.currentExponent = a.targetExponent; a.hideDetailCard();
      if (ang) { const [al, be] = ang.split(',').map(Number); a.camera.alpha = al; a.camera.beta = be; } }, [id, ang || '']);
    await p.waitForTimeout(1800);
    await p.screenshot({ path: path.join(out, id + '.png') });
    await p.waitForTimeout(700);
    await p.screenshot({ path: path.join(out, id + '_b.png') });   // 0.7초 뒤: 움직임 확인용
    console.log('shot', id);
  }
  await b.close();
})();
