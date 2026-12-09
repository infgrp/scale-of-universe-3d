// ============================================================================
// parts/micro.js — 원자·분자·세포·생물 묶음의 정밀 모델
// (우라늄 원자핵, 수소 원자, DNA, 코로나바이러스, 대장균, 적혈구, 난자, 쌀알, 꿀벌)
// ============================================================================
{
  const B = BABYLON, V3 = BABYLON.Vector3, MB = BABYLON.MeshBuilder;
  const TAU = Math.PI * 2;

  // 결정론적 난수 (mulberry32) — 볼 때마다 같은 모양이 나오게 한다
  const mkRng = (seed) => () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const rndDir = (R) => {
    const y = 2 * R() - 1, a = TAU * R(), s = Math.sqrt(Math.max(0, 1 - y * y));
    return new V3(Math.cos(a) * s, y, Math.sin(a) * s);
  };
  const rgb = (h) => { const c = B.Color3.FromHexString(h); return [c.r, c.g, c.b, 1]; };
  const shade = (c, k) => [Math.min(1, c[0] * k), Math.min(1, c[1] * k), Math.min(1, c[2] * k), 1];

  // +Y 축을 dir 로 돌리는 사원수
  const qY = (dir) => {
    const d = dir.clone().normalize();
    const dot = Math.max(-1, Math.min(1, d.y));
    let ax = V3.Cross(B.Axis.Y, d);
    if (ax.lengthSquared() < 1e-10) ax = new V3(1, 0, 0);
    return B.Quaternion.RotationAxis(ax.normalize(), Math.acos(dot));
  };

  // 얇은 인스턴스 일괄 등록. items: [{p:Vector3, q?:Quaternion, s?:Vector3|number, c?:[r,g,b,a]}]
  const setInstances = (mesh, items, dynamic) => {
    const n = items.length, mb = new Float32Array(16 * n);
    let cb = null;
    const m = new B.Matrix(), qi = B.Quaternion.Identity(), sv = new V3(1, 1, 1);
    items.forEach((it, i) => {
      if (typeof it.s === 'number') sv.set(it.s, it.s, it.s); else if (it.s) sv.copyFrom(it.s); else sv.set(1, 1, 1);
      B.Matrix.ComposeToRef(sv, it.q || qi, it.p, m);
      m.copyToArray(mb, i * 16);
      if (it.c) { if (!cb) cb = new Float32Array(4 * n).fill(1); cb.set(it.c, i * 4); }
    });
    mesh.thinInstanceSetBuffer('matrix', mb, 16, !dynamic);
    if (cb) mesh.thinInstanceSetBuffer('color', cb, 4, true);
    mesh.isPickable = false;
    return mb;
  };

  // X축 둘레 회전체. profile: [{x, r, c?:[r,g,b,a]}] — 법선이 바깥을 향하도록 스스로 맞춘다
  const revolveX = (scene, name, profile, tess) => {
    const n = profile.length, pos = [], uvs = [], cols = [], idx = [];
    const hasC = !!profile[0].c;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= tess; j++) {
        const a = (j / tess) * TAU;
        pos.push(profile[i].x, profile[i].r * Math.cos(a), profile[i].r * Math.sin(a));
        uvs.push(j / tess, i / (n - 1));
        if (hasC) cols.push(profile[i].c[0], profile[i].c[1], profile[i].c[2], 1);
      }
    }
    const w = tess + 1;
    for (let i = 0; i < n - 1; i++) {
      for (let j = 0; j < tess; j++) {
        const a = i * w + j, b = a + 1, c = a + w, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    let nor = [];
    B.VertexData.ComputeNormals(pos, idx, nor);
    // 가장 굵은 고리의 첫 꼭짓점에서 법선 방향 확인
    let bi = 0; for (let i = 1; i < n; i++) if (profile[i].r > profile[bi].r) bi = i;
    if (nor[bi * w * 3 + 1] < 0) {
      for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
      nor = []; B.VertexData.ComputeNormals(pos, idx, nor);
    }
    const vd = new B.VertexData();
    vd.positions = pos; vd.indices = idx; vd.normals = nor; vd.uvs = uvs;
    if (hasC) vd.colors = cols;
    const mesh = new B.Mesh(name, scene);
    vd.applyToMesh(mesh);
    return mesh;
  };

  // 가장자리는 짙고 가운데는 비쳐 보이는 막(프레넬 투명도)
  const membraneLook = (mat, edge, center, power) => {
    // 표준 재질의 투명도 프레넬은 alpha 에 '더해지는' 값이다: alpha = 가운데 + (가장자리−가운데)·(1−정면도)
    const f = new B.FresnelParameters(), k = Math.max(0, edge - center);
    mat.alpha = center;
    f.leftColor = new B.Color3(k, k, k);
    f.rightColor = new B.Color3(0, 0, 0);
    f.bias = 0.05; f.power = power || 2;
    mat.opacityFresnelParameters = f;
    return mat;
  };

  // 구 안에 겹치지 않게 공 채우기 (완화법). 반환: Float64Array(n*3)
  const packInEllipsoid = (n, d, ax, seed, iters) => {
    const R = mkRng(seed), P = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = rndDir(R), k = Math.cbrt(R()) * 0.9;
      P[i * 3] = v.x * ax[0] * k; P[i * 3 + 1] = v.y * ax[1] * k; P[i * 3 + 2] = v.z * ax[2] * k;
    }
    const d2 = d * d;
    for (let it = 0; it < iters; it++) {
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const dx = P[j * 3] - P[i * 3], dy = P[j * 3 + 1] - P[i * 3 + 1], dz = P[j * 3 + 2] - P[i * 3 + 2];
          const q = dx * dx + dy * dy + dz * dz;
          if (q < d2 && q > 1e-12) {
            const l = Math.sqrt(q), k = (d - l) / l * 0.5;
            P[i * 3] -= dx * k; P[i * 3 + 1] -= dy * k; P[i * 3 + 2] -= dz * k;
            P[j * 3] += dx * k; P[j * 3 + 1] += dy * k; P[j * 3 + 2] += dz * k;
          }
        }
      }
      for (let i = 0; i < n; i++) {
        const x = P[i * 3] / ax[0], y = P[i * 3 + 1] / ax[1], z = P[i * 3 + 2] / ax[2];
        const q = Math.sqrt(x * x + y * y + z * z);
        if (q > 1) { P[i * 3] /= q; P[i * 3 + 1] /= q; P[i * 3 + 2] /= q; }
      }
    }
    return P;
  };

  let nucleonCache = null; // 좌표 계산 결과만 재사용 (장면 객체는 담지 않는다)

  // --------------------------------------------------------------------------
  // 텍스처
  // --------------------------------------------------------------------------
  Object.assign(ProceduralTextureFactory.prototype, {
    // 구면 높이 함수 → 색 지도 + 법선 지도. heightFn(sx,sy,sz,u,v)→0..1, colorFn(h,u,v)→[r,g,b](0..255)
    microSurfaceMaps(key, w, h, heightFn, colorFn, strength) {
      const k = 'micro_' + key;
      if (this.cache[k]) return this.cache[k];
      const H = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        const lat = ((y + 0.5) / h) * Math.PI, sl = Math.sin(lat), cl = Math.cos(lat);
        for (let x = 0; x < w; x++) {
          const lon = (x / w) * TAU;
          H[y * w + x] = heightFn(sl * Math.cos(lon), cl, sl * Math.sin(lon), x / w, y / h);
        }
      }
      const dTex = new B.DynamicTexture(k + '_d', { width: w, height: h }, this.scene, true);
      const nTex = new B.DynamicTexture(k + '_n', { width: w, height: h }, this.scene, true);
      const dc = dTex.getContext(), nc = nTex.getContext();
      const di = dc.createImageData(w, h), ni = nc.createImageData(w, h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x, o = i * 4;
          const c = colorFn(H[i], x / w, y / h);
          di.data[o] = c[0]; di.data[o + 1] = c[1]; di.data[o + 2] = c[2]; di.data[o + 3] = 255;
          const hx = (H[y * w + ((x + 1) % w)] - H[y * w + ((x + w - 1) % w)]) * strength;
          const hy = (H[Math.min(h - 1, y + 1) * w + x] - H[Math.max(0, y - 1) * w + x]) * strength;
          const l = Math.sqrt(hx * hx + hy * hy + 1);
          ni.data[o] = (-hx / l * 0.5 + 0.5) * 255; ni.data[o + 1] = (-hy / l * 0.5 + 0.5) * 255;
          ni.data[o + 2] = (1 / l * 0.5 + 0.5) * 255; ni.data[o + 3] = 255;
        }
      }
      dc.putImageData(di, 0, 0); dTex.update();
      nc.putImageData(ni, 0, 0); nTex.update();
      return (this.cache[k] = { diffuse: dTex, normal: nTex });
    },

    // 이음매 없는 구면 잡음
    microNoise3(x, y, z, f, oct) {
      return 0.5 * (this.fbm(x * f + 13.1, y * f + z * f * 0.6 + 4.7, oct) + this.fbm(z * f + 31.4, y * f - x * f * 0.6 + 9.2, oct));
    },

    // 꿀벌 겹눈의 낱눈(육각 배열) 무늬
    getBeeEyeTexture() {
      if (this.cache.microBeeEye) return this.cache.microBeeEye;
      const s = 256, tex = new B.DynamicTexture('beeEyeTex', { width: s, height: s }, this.scene, true);
      const c = tex.getContext();
      c.fillStyle = '#3a2616'; c.fillRect(0, 0, s, s);
      const n = 16, st = s / n;
      for (let r = 0; r <= n * 2; r++) {
        for (let q = -1; q <= n; q++) {
          const cx = (q + (r % 2) * 0.5) * st, cy = r * st * 0.5;
          const g = c.createRadialGradient(cx - st * 0.12, cy - st * 0.12, 0, cx, cy, st * 0.5);
          g.addColorStop(0, '#d0a781'); g.addColorStop(0.55, '#8a623f'); g.addColorStop(1, 'rgba(58,38,22,0)');
          c.fillStyle = g; c.beginPath(); c.arc(cx, cy, st * 0.5, 0, TAU); c.fill();
        }
      }
      tex.update();
      tex.wrapU = tex.wrapV = B.Texture.WRAP_ADDRESSMODE;
      tex.uScale = 5; tex.vScale = 5;
      return (this.cache.microBeeEye = tex);
    },

    // 꿀벌 날개(막 + 날개맥). fore=true 앞날개. 캔버스: 왼쪽이 날개 뿌리, 위가 앞가장자리
    getBeeWingTexture(fore) {
      const key = fore ? 'microBeeWingF' : 'microBeeWingH';
      if (this.cache[key]) return this.cache[key];
      const w = 512, h = 192;
      const tex = new B.DynamicTexture(key, { width: w, height: h }, this.scene, true);
      tex.hasAlpha = true;
      const c = tex.getContext();
      c.clearRect(0, 0, w, h);
      const outline = () => {
        c.beginPath();
        if (fore) {
          c.moveTo(6, 112);
          c.bezierCurveTo(120, 78, 300, 40, 430, 30);
          c.bezierCurveTo(480, 28, 508, 60, 506, 92);
          c.bezierCurveTo(500, 150, 400, 182, 300, 178);
          c.bezierCurveTo(190, 174, 80, 150, 6, 122);
        } else {
          c.moveTo(6, 70);
          c.bezierCurveTo(140, 50, 320, 38, 440, 44);
          c.bezierCurveTo(490, 48, 508, 70, 500, 92);
          c.bezierCurveTo(470, 150, 330, 176, 230, 168);
          c.bezierCurveTo(130, 160, 50, 120, 6, 80);
        }
        c.closePath();
      };
      outline();
      const g = c.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, 'rgba(225,215,190,0.34)'); g.addColorStop(0.5, 'rgba(205,225,240,0.26)'); g.addColorStop(1, 'rgba(190,215,245,0.30)');
      c.fillStyle = g; c.fill();
      c.save(); outline(); c.clip();
      c.strokeStyle = 'rgba(58,38,20,0.95)'; c.lineCap = 'round'; c.lineJoin = 'round';
      const line = (lw, pts) => { c.lineWidth = lw; c.beginPath(); c.moveTo(pts[0], pts[1]); for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]); c.stroke(); };
      if (fore) {
        line(5, [6, 112, 150, 76, 300, 46, 380, 38]);               // 앞가장자리맥(전연맥+아전연맥)
        line(3, [6, 116, 140, 96, 250, 80, 330, 62, 380, 38]);        // 경맥
        line(6, [330, 50, 388, 40]);                                   // 연문(날개 앞쪽 짙은 점)
        line(2.5, [380, 38, 440, 40, 486, 64, 440, 76, 380, 70, 330, 62]); // 가장자리방
        line(2.5, [330, 62, 322, 96, 380, 104, 380, 70]);              // 버금가장자리방 1
        line(2.5, [380, 104, 432, 110, 440, 76]);                      // 버금가장자리방 2
        line(2.5, [432, 110, 470, 112, 486, 64]);                      // 버금가장자리방 3
        line(3, [6, 118, 120, 116, 230, 110, 322, 96]);                // 중맥
        line(2.5, [230, 110, 240, 142, 330, 140, 322, 96]);            // 원반방 1
        line(2.5, [330, 140, 400, 146, 380, 104]);                     // 원반방 2
        line(2.5, [400, 146, 450, 150, 432, 110]);                     // 원반방 3
        line(2.5, [6, 120, 110, 140, 240, 142]);                       // 둔맥
        line(2, [110, 140, 150, 160, 250, 172]);
        line(2, [240, 142, 250, 172]);
      } else {
        line(4.5, [6, 70, 150, 52, 320, 42, 440, 46]);                 // 앞가장자리맥 (갈고리 hamuli 가 달리는 곳)
        for (let x = 300; x <= 420; x += 12) line(1.5, [x, 43, x + 3, 36]);
        line(2.5, [6, 74, 140, 74, 260, 70, 340, 60, 440, 46]);
        line(2.5, [260, 70, 280, 110, 380, 120, 340, 60]);
        line(2.5, [6, 78, 120, 104, 280, 110]);
        line(2, [120, 104, 170, 140, 250, 160]);
        line(2, [380, 120, 450, 110]);
      }
      c.restore();
      outline(); c.lineWidth = 2; c.strokeStyle = 'rgba(70,48,26,0.75)'; c.stroke();
      tex.update();
      return (this.cache[key] = tex);
    }
  });

  // --------------------------------------------------------------------------
  // 모델
  // --------------------------------------------------------------------------
  Object.assign(UniverseObjectBuilder.prototype, {

    // 6. 우라늄-235 원자핵: 양성자 92 + 중성자 143, 살짝 길쭉한(장구형) 덩어리
    buildNucleus(root) {
      const n = 235, dPack = 0.222, dShow = 0.236;
      if (!nucleonCache) {
        // 변형도 β₂≈0.24 → 긴 축 : 짧은 축 ≈ 1.25 : 1
        const P = packInEllipsoid(n, dPack, [0.80 - dShow / 2, 1.0 - dShow / 2, 0.80 - dShow / 2], 92235, 240);
        const R = mkRng(143), order = Array.from({ length: n }, (_, i) => i);
        for (let i = n - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); const t = order[i]; order[i] = order[j]; order[j] = t; }
        const isP = new Uint8Array(n); for (let i = 0; i < 92; i++) isP[order[i]] = 1;
        nucleonCache = { P, isP };
      }
      const { P, isP } = nucleonCache;
      const spin = new B.TransformNode('nucSpin', this.scene); spin.parent = root; spin.rotation.z = 0.35;
      const ball = MB.CreateSphere('nucleon', { diameter: dShow, segments: 12 }, this.scene);
      const mat = this.createMaterial('nucleonMat', '#ffffff', '#0b0b0e');
      mat.specularColor = new B.Color3(0.55, 0.55, 0.6); mat.specularPower = 28;
      ball.material = mat; ball.parent = spin;
      const cP = rgb('#e2433c'), cN = rgb('#3f7be0'), R = mkRng(7);
      const items = [], ph = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        items.push({ p: new V3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]), c: shade(isP[i] ? cP : cN, 0.88 + R() * 0.24) });
        for (let k = 0; k < 3; k++) { ph[i * 6 + k] = R() * TAU; ph[i * 6 + 3 + k] = 5 + R() * 6; }
      }
      const mb = setInstances(ball, items, true);
      // 핵자들이 제자리에서 떨리는 모습 (영점 운동을 눈에 보이게 과장)
      this.addTicker(root, (dt, t) => {
        for (let i = 0; i < n; i++) {
          for (let k = 0; k < 3; k++) mb[i * 16 + 12 + k] = P[i * 3 + k] + 0.011 * Math.sin(t * ph[i * 6 + 3 + k] + ph[i * 6 + k]);
        }
        ball.thinInstanceBufferUpdated('matrix');
      });
      this.animatedNodes.push({ node: spin, rotY: 0.3 });
    },

    // 7. 수소 원자: 중심 양성자 + 1s 전자 확률 구름 (|ψ|² ∝ e^(−2r/a₀))
    buildHydrogen(root) {
      // 길이 단위 1 = 보어 반지름 a₀ = 0.529 Å. 지름 2 = 1.06 Å
      const proton = MB.CreateSphere('hProton', { diameter: 0.045, segments: 12 }, this.scene);
      proton.material = this.createMaterial('hProtonMat', '#ff5a4d', '#ff6a5a');
      proton.parent = root;

      // r = a₀ 인 구면: 전자가 발견될 확률(반지름 방향)이 가장 큰 거리
      const shell = MB.CreateSphere('hShell', { diameter: 2.0, segments: 48 }, this.scene);
      const sm = this.createMaterial('hShellMat', '#7dd3fc', '#123a4a', 0.5);
      sm.specularColor = new B.Color3(0, 0, 0); sm.backFaceCulling = true;
      membraneLook(sm, 0.20, 0.004, 3.5);
      shell.material = sm; shell.parent = root; shell.isPickable = false;

      const mk = (seed, count, rotY, rotX) => {
        const R = mkRng(seed);
        const pcs = new B.PointsCloudSystem('hCloud' + seed, 2.3, this.scene);
        pcs.addPoints(count, (p) => {
          let r;
          do { r = -Math.log((R() + 1e-9) * (R() + 1e-9) * (R() + 1e-9)) / 2; } while (r > 2.0); // 반지름 분포 r²e^(−2r)
          const d = rndDir(R);
          p.position.set(d.x * r, d.y * r, d.z * r);
          const k = Math.min(1, r / 1.3);
          p.color = new B.Color4(0.25 + 0.5 * (1 - k), 0.75 + 0.2 * (1 - k), 1.0, 0.7);
        });
        pcs.buildMeshAsync().then((mesh) => {
          if (root.isDisposed()) { mesh.dispose(); return; }
          mesh.parent = root; mesh.isPickable = false;
          if (this.glow) this.glow.addExcludedMesh(mesh); // 점마다 번지면 구름의 짙고 옅음이 뭉개진다
          this.animatedNodes.push({ node: mesh, rotY, rotX });
        });
      };
      mk(11, 4200, 0.22, 0.09);
      mk(29, 4200, -0.17, -0.12);
    },

    // 8. B형 DNA 이중나선 (오른나사, 한 바퀴 10.5 염기쌍, 큰 홈·작은 홈)
    buildDNA(root) {
      // 길이 단위 1 = 1 nm. 나선 지름 2 nm, 염기쌍 간격 0.34 nm, 한 바퀴 3.57 nm
      const tilt = new B.TransformNode('dnaTilt', this.scene); tilt.parent = root; 
      // 나선 축을 기본 카메라 시선과 직각인 면 안에서 45° 기울인다.
      tilt.rotationQuaternion = qY(new V3(0.658, 0.688, 0.305));
      // K = 그리는 배율. 1 이면 실제 비율(폭 2 단위 = 2 nm)이지만 길이 5.4 nm(1.5바퀴)가 화면을 넘쳐 나선 모양을 알아볼 수 없다.
      // 0.5: 나선 전체가 반지름 1.4 안에 들어온다(폭이 1 단위로 그려짐). 대상의 크기를 '길이 5.4 nm'로 다시 정의한다면 0.368 이 실제 비율.
      const K = 0.368;
      tilt.scaling.set(K, K, K);
      const spin = new B.TransformNode('dnaSpin', this.scene); spin.parent = tilt;
      this.animatedNodes.push({ node: spin, rotY: 0.4 });

      const seq = 'ATGCCGTAAGCTTGAC', N = seq.length, rise = 0.34, tw = TAU / 10.5;
      const y0 = -((N - 1) * rise) / 2;
      const RP = 0.89, hP = (70 * Math.PI) / 180;   // 인산의 반지름·방위 (두 가닥이 140° 벌어짐 → 작은 홈)
      const RS = 0.745, hS = (66 * Math.PI) / 180;  // 당(디옥시리보스)
      const RC = 0.60, hC = (63 * Math.PI) / 180;   // 염기가 당에 붙는 자리(C1′)
      const pt = (r, a, y) => new V3(r * Math.cos(a), y, r * Math.sin(a));
      const comp = { A: 'T', T: 'A', G: 'C', C: 'G' };
      const col = { A: rgb('#35b85a'), T: rgb('#e2483f'), G: rgb('#f0b429'), C: rgb('#3b82e6') };

      // 당-인산 골격 두 가닥
      const strandCols = ['#c9cde6', '#9db6dc'];
      [1, -1].forEach((s, si) => {
        const path = [];
        for (let u = -0.75; u <= N - 0.25 + 1e-6; u += 0.125) path.push(pt(RP, u * tw + s * hP, y0 + u * rise));
        const tube = MB.CreateTube('dnaBackbone' + si, { path, radius: 0.055, tessellation: 10, cap: B.Mesh.CAP_ALL }, this.scene);
        const m = this.createMaterial('dnaBackboneMat' + si, strandCols[si], '#0c0e16');
        tube.material = m; tube.parent = spin;
      });

      const phos = [], sugar = [], bases = [], hb = [];
      const cPh = rgb('#f28c28'), cSu = rgb('#a48be0');
      const up = new V3(0, 1, 0);
      for (let i = 0; i < N; i++) {
        const phi = i * tw, y = y0 + i * rise;
        const b1 = seq[i], b2 = comp[b1];
        [1, -1].forEach((s) => {
          // 두 가닥은 방향이 반대(역평행): 인산이 한쪽은 당의 아래, 다른 쪽은 위에 놓인다
          const u = i - 0.5 * s;
          phos.push({ p: pt(RP, u * tw + s * hP, y0 + u * rise), c: cPh });
          sugar.push({ p: pt(RS, phi + s * hS, y), q: B.Quaternion.RotationAxis(up, -(phi + s * hS)), c: cSu });
        });
        // 염기쌍: 퓨린(A,G)은 고리 둘이라 길고 피리미딘(T,C)은 짧다
        const a = pt(RC, phi + hC, y), b = pt(RC, phi - hC, y);
        const dir = b.subtract(a), L = dir.length(); dir.scaleInPlace(1 / L);
        const shift = new V3(-Math.cos(phi) * 0.05, 0, -Math.sin(phi) * 0.05); // 염기는 큰 홈 쪽으로 불룩
        const q = B.Quaternion.RotationAxis(up, Math.atan2(-dir.z, dir.x));
        const gap = 0.10, ext = 0.04;
        const f1 = (b1 === 'A' || b1 === 'G') ? 0.58 : 0.42;
        const l1 = L * f1 - gap / 2 + ext, l2 = L * (1 - f1) - gap / 2 + ext;
        bases.push({ p: a.add(dir.scale(l1 / 2 - ext)).addInPlace(shift), q, s: new V3(l1, 0.10, 0.30), c: col[b1] });
        bases.push({ p: b.subtract(dir.scale(l2 / 2 - ext)).addInPlace(shift), q, s: new V3(l2, 0.10, 0.30), c: col[b2] });
        // 수소 결합: A–T 2개, G–C 3개
        const nH = (b1 === 'A' || b1 === 'T') ? 2 : 3;
        const mid = a.add(dir.scale(L * f1)).addInPlace(shift);
        const side = new V3(-dir.z, 0, dir.x);
        const qh = qY(dir);
        for (let k = 0; k < nH; k++) {
          const off = (k - (nH - 1) / 2) * 0.085;
          hb.push({ p: mid.add(side.scale(off)), q: qh, s: new V3(0.022, gap + 0.02, 0.022) });
        }
      }
      const pMesh = MB.CreateSphere('dnaPhosphate', { diameter: 0.2, segments: 10 }, this.scene);
      pMesh.material = this.createMaterial('dnaPhosMat', '#ffffff', '#120a02'); pMesh.parent = spin;
      setInstances(pMesh, phos);
      const sMesh = MB.CreateCylinder('dnaSugar', { height: 0.09, diameter: 0.25, tessellation: 5 }, this.scene);
      sMesh.material = this.createMaterial('dnaSugarMat', '#ffffff', '#0a0812'); sMesh.parent = spin;
      setInstances(sMesh, sugar);
      const bMesh = MB.CreateBox('dnaBase', { size: 1 }, this.scene);
      bMesh.material = this.createMaterial('dnaBaseMat', '#ffffff', '#0a0a0a'); bMesh.parent = spin;
      setInstances(bMesh, bases);
      const hMesh = MB.CreateCylinder('dnaHBond', { height: 1, diameter: 1, tessellation: 6 }, this.scene);
      hMesh.material = this.createMaterial('dnaHBondMat', '#f1f5f9', '#3a3d42'); hMesh.parent = spin;
      setInstances(hMesh, hb);
    },

    // 9. SARS-CoV-2: 지질 외피 + 스파이크(S) 삼량체 + M·E 단백질, 한쪽을 잘라 속(RNA+N 단백질)을 보인다
    buildVirus(root) {
      const spin = new B.TransformNode('virSpin', this.scene); spin.parent = root;
      spin.rotation.y = 2.2;
      this.animatedNodes.push({ node: spin, rotY: 0.18 });
      const R = 0.70, Rin = 0.645, arc = 0.80;            // 길이 단위 1 = 60 nm → 외피 지름 84 nm
      const tf = this.tex;
      const maps = tf.microSurfaceMaps('virusEnv', 512, 256,
        (x, y, z) => tf.microNoise3(x, y, z, 9, 4),
        (h) => { const k = 0.72 + h * 0.5; return [118 * k, 132 * k, 168 * k]; }, 5.0);

      const envMat = this.createMaterial('virEnvMat', '#ffffff', '#07090f');
      envMat.diffuseTexture = maps.diffuse; envMat.bumpTexture = maps.normal;
      envMat.specularColor = new B.Color3(0.18, 0.18, 0.22);
      const env = MB.CreateSphere('virEnvelope', { diameter: R * 2, segments: 48, arc, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
      env.material = envMat; env.parent = spin;
      const inMat = this.createMaterial('virInnerMat', '#55607f', '#0a0c14');
      const inner = MB.CreateSphere('virInner', { diameter: Rin * 2, segments: 40, arc, sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
      inner.material = inMat; inner.parent = spin;
      // 잘린 단면(지질 이중층의 두께)
      const cutMat = this.createMaterial('virCutMat', '#d9c27a', '#1a1508');
      cutMat.backFaceCulling = false;
      [0, arc * TAU].forEach((th, k) => {
        const p1 = [], p2 = [];
        for (let i = 0; i <= 40; i++) {
          const ph = (i / 40) * Math.PI, s = Math.sin(ph), c = Math.cos(ph);
          p1.push(new V3(R * s * Math.cos(th), R * c, -R * s * Math.sin(th)));
          p2.push(new V3(Rin * s * Math.cos(th), Rin * c, -Rin * s * Math.sin(th)));
        }
        const rb = MB.CreateRibbon('virCut' + k, { pathArray: [p1, p2], sideOrientation: B.Mesh.DOUBLESIDE }, this.scene);
        rb.material = cutMat; rb.parent = spin;
      });
      // 잘려 나간 쐐기 안쪽인지 판정 (margin: 표면에서의 여유 거리)
      const thC = (arc + 1) * Math.PI, hw = (1 - arc) * Math.PI;
      const inCut = (d, margin) => {
        let da = Math.atan2(-d.z, d.x) - thC;
        da = Math.atan2(Math.sin(da), Math.cos(da));
        const sl = Math.max(0.12, Math.sqrt(d.x * d.x + d.z * d.z));
        return Math.abs(da) < hw + margin / sl;
      };

      // 스파이크 삼량체 한 개: 가는 줄기 + 세 갈래 머리 (곤봉 모양)
      const parts = [];
      const stalk = MB.CreateCylinder('s', { height: 0.14, diameterTop: 0.04, diameterBottom: 0.028, tessellation: 8 }, this.scene);
      stalk.position.y = 0.06; parts.push(stalk);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * TAU;
        const lobe = MB.CreateSphere('l', { diameter: 1, segments: 8 }, this.scene);
        lobe.scaling.set(0.092, 0.17, 0.082);
        lobe.position.set(Math.cos(a) * 0.045, 0.205, Math.sin(a) * 0.045);
        lobe.rotation.y = -a + 0.5;
        parts.push(lobe);
        const tip = MB.CreateSphere('t', { diameter: 0.06, segments: 6 }, this.scene);
        tip.position.set(Math.cos(a + 0.6) * 0.055, 0.275, Math.sin(a + 0.6) * 0.055); parts.push(tip);
      }
      const spike = B.Mesh.MergeMeshes(parts, true);
      spike.name = 'virSpike';
      const spMat = this.createMaterial('virSpikeMat', '#ffffff', '#150405');
      spMat.specularColor = new B.Color3(0.2, 0.15, 0.15);
      spike.material = spMat; spike.parent = spin;
      const Rn = mkRng(2019), dirs = [], cS = rgb('#d93a4a');
      let guard = 0;
      while (dirs.length < 32 && guard++ < 5000) {
        const d = rndDir(Rn);
        if (inCut(d, 0.16)) continue;
        if (dirs.some((o) => V3.Dot(o, d) > 0.83)) continue; // 최소 간격 약 34°
        dirs.push(d);
      }
      const yAx = new V3(0, 1, 0);
      setInstances(spike, dirs.map((d) => {
        // 줄기의 경첩 덕분에 스파이크는 제각기 기울어 있다
        const ta = Rn() * TAU, tilt = B.Quaternion.RotationAxis(new V3(Math.cos(ta), 0, Math.sin(ta)), Rn() * 0.5);
        const q = qY(d).multiply(tilt).multiply(B.Quaternion.RotationAxis(yAx, Rn() * TAU));
        return { p: d.scale(R - 0.012), q, c: shade(cS, 0.85 + Rn() * 0.3) };
      }));

      // M(막) 단백질: 가장 흔한 작은 돌기 / E(외피) 단백질: 드문 오량체 통로
      const mItems = [], eItems = [], cM = rgb('#e0934a'), cE = rgb('#f5d33d');
      guard = 0;
      while (mItems.length < 420 && guard++ < 9000) {
        const d = rndDir(Rn);
        if (inCut(d, 0.03)) continue;
        mItems.push({ p: d.scale(R), q: qY(d), s: new V3(1, 0.55, 1), c: shade(cM, 0.8 + Rn() * 0.4) });
      }
      guard = 0;
      while (eItems.length < 14 && guard++ < 2000) {
        const d = rndDir(Rn);
        if (inCut(d, 0.06)) continue;
        eItems.push({ p: d.scale(R + 0.008), q: qY(d), c: cE });
      }
      const mMesh = MB.CreateSphere('virM', { diameter: 0.042, segments: 5 }, this.scene);
      mMesh.material = this.createMaterial('virMMat', '#ffffff', '#120a04'); mMesh.parent = spin;
      setInstances(mMesh, mItems);
      const eMesh = MB.CreateCylinder('virE', { height: 0.045, diameterTop: 0.03, diameterBottom: 0.05, tessellation: 5 }, this.scene);
      eMesh.material = this.createMaterial('virEMat', '#ffffff', '#1c1804'); eMesh.parent = spin;
      setInstances(eMesh, eItems);

      // 속: N 단백질에 감긴 RNA 유전체 — "실에 꿴 구슬" 모양 RNP 약 38개
      const nB = 38, dB = 0.2;
      const P = packInEllipsoid(nB, dB * 1.08, [Rin - 0.13, Rin - 0.13, Rin - 0.13], 30, 200);
      const pts = []; for (let i = 0; i < nB; i++) pts.push(new V3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
      // 가까운 구슬끼리 차례로 이어 한 가닥으로
      const order = [0], used = new Set([0]);
      while (order.length < nB) {
        const last = pts[order[order.length - 1]]; let best = -1, bd = 1e9;
        for (let i = 0; i < nB; i++) if (!used.has(i)) { const dd = V3.DistanceSquared(last, pts[i]); if (dd < bd) { bd = dd; best = i; } }
        order.push(best); used.add(best);
      }
      const ctrl = [];
      order.forEach((bi) => {
        const c = pts[bi], w = rndDir(Rn);
        let u = V3.Cross(w, new V3(0.3, 1, 0.2)); u.normalize(); const v = V3.Cross(w, u);
        for (let k = 0; k <= 8; k++) {
          const a = (k / 8) * TAU * 1.5, rr = dB * 0.52;
          ctrl.push(c.add(u.scale(Math.cos(a) * rr)).addInPlace(v.scale(Math.sin(a) * rr)).addInPlace(w.scale((k / 8 - 0.5) * 0.11)));
        }
      });
      const rnaPath = B.Curve3.CreateCatmullRomSpline(ctrl, 3, false).getPoints();
      const rna = MB.CreateTube('virRNA', { path: rnaPath, radius: 0.014, tessellation: 5, cap: B.Mesh.CAP_ALL }, this.scene);
      rna.material = this.createMaterial('virRNAMat', '#f7a531', '#3a2206'); rna.parent = spin;
      const nMesh = MB.CreateSphere('virN', { diameter: dB * 0.9, segments: 10 }, this.scene);
      nMesh.material = this.createMaterial('virNMat', '#ffffff', '#0b0714'); nMesh.parent = spin;
      const cN = rgb('#8f6fd8');
      setInstances(nMesh, pts.map((p) => ({ p, c: shade(cN, 0.85 + Rn() * 0.3) })));
    },

    // 10. 대장균: 막대 모양 세포 + 주모성 편모(온몸에서 나와 뒤로 한 다발) + 선모 + 핵양체
    buildBacteria(root) {
      const tf = this.tex, Rn = mkRng(157);
      const cell = new B.TransformNode('ecoliCell', this.scene); cell.parent = root;
      this.animatedNodes.push({ node: cell, rotX: 0.2 });
      const cx = -0.225, r = 0.30, L = 1.55, half = L / 2 - r;

      const maps = tf.microSurfaceMaps('ecoliWall', 512, 256,
        (x, y, z) => tf.microNoise3(x, y, z, 14, 3),
        (h) => { const k = 0.8 + h * 0.4; return [120 * k, 200 * k, 130 * k]; }, 3.0);
      const wall = MB.CreateCapsule('ecoliWall', { radius: r, height: L, tessellation: 32, subdivisions: 4, capSubdivisions: 12 }, this.scene);
      wall.rotation.z = Math.PI / 2; wall.position.x = cx;
      const wm = this.createMaterial('ecoliWallMat', '#ffffff', '#0a1f10', 0.9);
      wm.diffuseTexture = maps.diffuse; wm.bumpTexture = maps.normal;
      wm.specularColor = new B.Color3(0.35, 0.4, 0.35); wm.specularPower = 40;
      membraneLook(wm, 0.95, 0.30, 1.6);
      wall.material = wm; wall.parent = cell; wall.alphaIndex = 5;

      // 핵양체: 핵막 없이 세포질에 뭉쳐 있는 고리 모양 DNA 한 가닥
      const loop = [];
      for (let i = 0; i <= 420; i++) {
        const t = (i / 420) * TAU;
        const ax = 0.40 * Math.sin(t + 0.4 * Math.sin(5 * t));
        const env = 0.17 * (0.55 + 0.45 * Math.cos(t) * Math.cos(t));
        loop.push(new V3(cx + ax + 0.05 * Math.sin(23 * t), env * Math.cos(17 * t + Math.sin(3 * t)) , env * Math.sin(13 * t + 1.3)));
      }
      const nuc = MB.CreateTube('ecoliNucleoid', { path: loop, radius: 0.013, tessellation: 5 }, this.scene);
      nuc.material = this.createMaterial('ecoliNucMat', '#c7b6ff', '#2a2060'); nuc.parent = cell;
      // 플라스미드(작은 고리 DNA) 둘
      [[0.28, 0.1, 0.12], [-0.72, -0.08, -0.1]].forEach((p, i) => {
        const pl = MB.CreateTorus('ecoliPlasmid' + i, { diameter: 0.09, thickness: 0.012, tessellation: 16 }, this.scene);
        pl.position.set(p[0], p[1], p[2]); pl.rotation.set(1 + i, 0.5, 0.3);
        pl.material = nuc.material; pl.parent = cell;
      });
      // 리보솜 (지름 약 20 nm — 이 크기는 실제 비율)
      const ribo = MB.CreateSphere('ecoliRibo', { diameter: 0.024, segments: 4 }, this.scene);
      ribo.material = this.createMaterial('ecoliRiboMat', '#ffffff', '#1a1608'); ribo.parent = cell;
      const rItems = [], cR = rgb('#f2d27a');
      while (rItems.length < 420) {
        const x = (Rn() * 2 - 1) * (L / 2 - 0.04), a = Rn() * TAU, rr = Math.sqrt(Rn()) * (r - 0.04);
        const ex = Math.max(0, Math.abs(x) - half);
        if (ex * ex + rr * rr > (r - 0.04) * (r - 0.04)) continue;
        rItems.push({ p: new V3(cx + x, rr * Math.cos(a), rr * Math.sin(a)), c: shade(cR, 0.75 + Rn() * 0.5) });
      }
      setInstances(ribo, rItems);

      // 세포 표면의 임의 점과 법선
      const surf = () => {
        if (Rn() < half / (half + r)) {
          const a = Rn() * TAU, n = new V3(0, Math.cos(a), Math.sin(a));
          return { p: new V3(cx + (Rn() * 2 - 1) * half, r * n.y, r * n.z), n };
        }
        const n = rndDir(Rn);
        return { p: new V3(cx + Math.sign(n.x) * half + r * n.x, r * n.y, r * n.z), n };
      };
      // 선모(핌브리아): 짧고 가는 털 수백 가닥
      const pil = MB.CreateCylinder('ecoliPili', { height: 1, diameter: 1, tessellation: 3 }, this.scene);
      pil.bakeTransformIntoVertices(B.Matrix.Translation(0, 0.5, 0));
      pil.material = this.createMaterial('ecoliPiliMat', '#b7d98a', '#141c0a'); pil.parent = cell;
      const pItems = [];
      for (let i = 0; i < 300; i++) {
        const s = surf(), d = s.n.add(rndDir(Rn).scale(0.35));
        pItems.push({ p: s.p.subtract(s.n.scale(0.01)), q: qY(d), s: new V3(0.007, 0.07 + Rn() * 0.15, 0.007) });
      }
      setInstances(pil, pItems);

      // 편모 6가닥: 몸 여기저기에서 나와 뒤쪽에서 한 다발로 모여 왼나사 모양으로 돈다
      const fm = this.createMaterial('ecoliFlagMat', '#7fcf9c', '#0c2415');
      const nF = 6, seg = 72, flag = [];
      for (let f = 0; f < nF; f++) {
        const a = (f / nF) * TAU + 0.5 + Rn() * 0.5, n = new V3(0, Math.cos(a), Math.sin(a));
        const x0 = cx + (-0.42 + 0.9 * ((f * 2) % nF) / (nF - 1) * 0.95);
        const P0 = new V3(x0, r * n.y, r * n.z);
        const P1 = P0.add(n.scale(0.26)).add(new V3(0.12, 0, 0));
        const P2 = new V3(0.60, n.y * 0.40, n.z * 0.40);
        const ba = (f / nF) * TAU, P3 = new V3(1.62, Math.cos(ba) * 0.035, Math.sin(ba) * 0.035);
        const C = [], N = [], Bn = [], arc = [];
        for (let i = 0; i <= seg; i++) {
          const t = i / seg, u = 1 - t;
          C.push(P0.scale(u * u * u).add(P1.scale(3 * u * u * t)).add(P2.scale(3 * u * t * t)).add(P3.scale(t * t * t)));
        }
        let nPrev = null, acc = 0;
        for (let i = 0; i <= seg; i++) {
          const T = C[Math.min(seg, i + 1)].subtract(C[Math.max(0, i - 1)]).normalize();
          let nn = nPrev ? nPrev.subtract(T.scale(V3.Dot(nPrev, T))) : V3.Cross(T, new V3(0.31, 0.2, 0.93));
          nn.normalize(); nPrev = nn;
          N.push(nn); Bn.push(V3.Cross(T, nn));
          if (i > 0) acc += V3.Distance(C[i], C[i - 1]);
          arc.push(acc);
        }
        const path = C.map((c) => c.clone());
        const tube = MB.CreateTube('ecoliFlag' + f, { path, radius: 0.011, tessellation: 6, updatable: true, cap: B.Mesh.CAP_END }, this.scene);
        tube.material = fm; tube.parent = cell; tube.isPickable = false;
        flag.push({ C, N, Bn, arc, path, tube, ph: f * 0.35 });
      }
      const kW = TAU / 0.42, amp = 0.055;
      const update = (t) => {
        for (const F of flag) {
          for (let i = 0; i <= seg; i++) {
            const s = i / seg, e = Math.min(1, Math.max(0, (s - 0.06) / 0.3)), A = amp * e * e * (3 - 2 * e);
            const ph = kW * F.arc[i] - t * 9 + F.ph;
            const c = Math.cos(ph) * A, sn = Math.sin(ph) * A;
            F.path[i].set(F.C[i].x + F.N[i].x * c + F.Bn[i].x * sn, F.C[i].y + F.N[i].y * c + F.Bn[i].y * sn, F.C[i].z + F.N[i].z * c + F.Bn[i].z * sn);
          }
          MB.CreateTube(null, { path: F.path, instance: F.tube });
        }
      };
      update(0);
      this.addTicker(root, (dt, t) => update(t));
    },

    // 11. 적혈구: 양면 오목 원반 (Evans–Fung 실측 단면식)
    buildRBC(root) {
      // 두께 D(ρ) = √(1−ρ²)·(0.81 + 7.83ρ² − 4.39ρ⁴) μm, 반지름 3.91 μm
      const prof = [], n = 72, S = 0.98;
      for (let i = 0; i <= n; i++) {
        const u = (i / n) * Math.PI, rho = Math.sin(u), r2 = rho * rho;
        prof.push({ x: S * Math.cos(u) * 0.5 * (0.81 + 7.83 * r2 - 4.39 * r2 * r2) / 3.91, r: S * rho });
      }
      const spin = new B.TransformNode('rbcSpin', this.scene); spin.parent = root;
      const disc = revolveX(this.scene, 'rbcDisc', prof, 72);
      disc.rotation.z = Math.PI / 2; disc.bakeCurrentTransformIntoVertices(); // 원반 축을 Y로
      disc.rotationQuaternion = qY(new V3(0.15, 0.62, -0.77)); // 오목한 면이 비스듬히 보이게
      const mat = this.createMaterial('rbcMat', '#a51217', '#3a0506');
      mat.specularColor = new B.Color3(0.4, 0.25, 0.25); mat.specularPower = 56;
      const f = new B.FresnelParameters();
      f.leftColor = new B.Color3(1, 1, 1); f.rightColor = new B.Color3(0.2, 0.2, 0.2); f.power = 2.2; f.bias = 0.05;
      mat.emissiveFresnelParameters = f;
      disc.material = mat; disc.parent = spin;
      this.animatedNodes.push({ node: spin, rotY: 0.3 });
      this.addTicker(root, (dt, t) => { spin.rotation.x = 0.22 * Math.sin(t * 0.5); });
    },

    // 12. 인간 난자(배란된 제2난모세포): 투명대 · 난황주위강 · 과립성 세포질 · 제1극체 · 방추체 · 방사관 세포
    buildOvum(root) {
      const STAGE = 'MII'; // 'MII' = 배란된 난자(극체 + 중기 방추체, 핵막 없음) / 'GV' = 미성숙 난모세포(핵 + 인, 극체 없음)
      const tf = this.tex, Rn = mkRng(46);
      const spin = new B.TransformNode('ovumSpin', this.scene); spin.parent = root;
      this.animatedNodes.push({ node: spin, rotY: 0.12 });
      const rCell = 0.725, rZi = 0.775, rZo = 0.93;

      const maps = tf.microSurfaceMaps('ovumCyto', 512, 256,
        (x, y, z) => tf.microNoise3(x, y, z, 22, 4),
        (h) => { const k = 0.62 + h * 0.75; return [236 * k, 196 * k, 128 * k]; }, 4.0);
      const cyto = MB.CreateSphere('ovumCyto', { diameter: rCell * 2, segments: 48 }, this.scene);
      const cm = this.createMaterial('ovumCytoMat', '#ffffff', '#2a1c08', 0.9);
      cm.diffuseTexture = maps.diffuse; cm.bumpTexture = maps.normal;
      cm.specularColor = new B.Color3(0.2, 0.18, 0.12);
      membraneLook(cm, 1.0, 0.55, 1.4);
      cyto.material = cm; cyto.parent = spin; cyto.alphaIndex = 1;

      // 세포질 속 과립(미토콘드리아·피질 과립 등 소기관)
      const gr = MB.CreateSphere('ovumGranule', { diameter: 0.03, segments: 4 }, this.scene);
      gr.material = this.createMaterial('ovumGranMat', '#ffffff', '#30200a'); gr.parent = spin;
      const gItems = [], cG = rgb('#c98f3c');
      for (let i = 0; i < 700; i++) {
        const d = rndDir(Rn), rr = rCell * (0.35 + 0.62 * Math.cbrt(Rn()));
        gItems.push({ p: d.scale(Math.min(rr, rCell - 0.03)), s: 0.6 + Rn() * 0.9, c: shade(cG, 0.7 + Rn() * 0.6) });
      }
      setInstances(gr, gItems);

      const pole = new V3(0.45, 0.72, -0.53).normalize(); // 극체가 놓인 방향(동물극)
      if (STAGE === 'MII') {
        // 제2감수분열 중기 방추체: 극체 바로 아래 피질에, 염색체 23개가 적도판에 늘어서 있다
        const sp = new B.TransformNode('ovumSpindle', this.scene); sp.parent = spin;
        sp.position = pole.scale(rCell - 0.14); sp.rotationQuaternion = qY(pole);
        const fibs = [];
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * TAU, path = [];
          for (let i = 0; i <= 8; i++) { const u = i / 8, w = Math.sin(u * Math.PI) * 0.055 + 0.006; path.push(new V3(Math.cos(a) * w, (u - 0.5) * 0.22, Math.sin(a) * w)); }
          fibs.push(MB.CreateTube('f', { path, radius: 0.004, tessellation: 4 }, this.scene));
        }
        const fib = B.Mesh.MergeMeshes(fibs, true); fib.name = 'ovumSpindleFibers';
        fib.material = this.createMaterial('ovumFibMat', '#86efac', '#1f6b3a'); fib.parent = sp;
        const chr = MB.CreateCapsule('ovumChromosome', { radius: 0.008, height: 0.034, tessellation: 6, capSubdivisions: 2 }, this.scene);
        chr.material = this.createMaterial('ovumChrMat', '#60a5fa', '#1e3a8a'); chr.parent = sp;
        const cItems = [];
        for (let k = 0; k < 23; k++) {
          const a = k * 2.399963, rr = 0.05 * Math.sqrt((k + 0.5) / 23);
          cItems.push({ p: new V3(Math.cos(a) * rr, (Rn() - 0.5) * 0.012, Math.sin(a) * rr), q: B.Quaternion.RotationAxis(new V3(Math.cos(a), 0, Math.sin(a)), (Rn() - 0.5) * 0.8) });
        }
        setInstances(chr, cItems);
        // 제1극체: 난황주위강에 납작하게 끼어 있는 작은 세포
        const pb = MB.CreateSphere('ovumPolarBody', { diameter: 0.17, segments: 16 }, this.scene);
        const pbPivot = new B.TransformNode('ovumPBPivot', this.scene); pbPivot.parent = spin;
        pbPivot.rotationQuaternion = qY(pole); pbPivot.position = pole.scale(rCell + 0.022);
        pb.scaling.set(1, 0.5, 1); pb.parent = pbPivot;
        const pm = this.createMaterial('ovumPBMat', '#ffffff', '#2a1c08');
        pm.diffuseTexture = maps.diffuse; pm.specularColor = new B.Color3(0.2, 0.2, 0.15);
        pb.material = pm;
      } else {
        const nucM = MB.CreateSphere('ovumNucleus', { diameter: 0.36, segments: 24 }, this.scene);
        nucM.position = pole.scale(0.28);
        nucM.material = this.createMaterial('ovumNucMat', '#cdb8e8', '#2a1c4a'); nucM.parent = spin;
        const nl = MB.CreateSphere('ovumNucleolus', { diameter: 0.1, segments: 12 }, this.scene);
        nl.position = pole.scale(0.28).add(new V3(0.06, 0.03, -0.11));
        nl.material = this.createMaterial('ovumNlMat', '#6d4bb0', '#1a0f38'); nl.parent = spin;
      }

      // 투명대(당단백질 층): 안쪽 면과 바깥 면
      const zi = MB.CreateSphere('ovumZonaIn', { diameter: rZi * 2, segments: 40 }, this.scene);
      const zim = this.createMaterial('ovumZonaInMat', '#bfe3ee', '#0d2a33', 0.5);
      zim.specularColor = new B.Color3(0, 0, 0);
      membraneLook(zim, 0.45, 0.03, 2.4);
      zi.material = zim; zi.parent = spin; zi.alphaIndex = 2; zi.isPickable = false;
      const zo = MB.CreateSphere('ovumZonaOut', { diameter: rZo * 2, segments: 48 }, this.scene);
      const zom = this.createMaterial('ovumZonaOutMat', '#cfeaf2', '#11313b', 0.6);
      zom.specularColor = new B.Color3(0.22, 0.25, 0.28); zom.specularPower = 70;
      membraneLook(zom, 0.80, 0.08, 2.2);
      zo.material = zom; zo.parent = spin; zo.alphaIndex = 3;

      // 방사관(난구) 세포: 실제로는 난자를 여러 겹으로 온통 둘러싸지만, 속이 보이도록 한쪽에만 남겼다
      const cc = MB.CreateSphere('ovumCorona', { diameter: 0.115, segments: 8 }, this.scene);
      cc.material = this.createMaterial('ovumCoronaMat', '#ffffff', '#1c0d18'); cc.parent = spin;
      const cn = MB.CreateSphere('ovumCoronaNuc', { diameter: 0.05, segments: 5 }, this.scene);
      cn.material = this.createMaterial('ovumCoronaNucMat', '#7c3a8c', '#1a0820'); cn.parent = spin;
      const ccItems = [], cnItems = [], cC = rgb('#e3a9cf'), anchor = new V3(-0.55, -0.6, 0.58).normalize();
      let guard = 0;
      while (ccItems.length < 75 && guard++ < 6000) {
        const d = rndDir(Rn), dot = V3.Dot(d, anchor);
        if (dot < 0.15 && Rn() > 0.04) continue;
        const layer = dot > 0.6 && Rn() < 0.35 ? 1 : 0;
        const p = d.scale(rZo + 0.045 + layer * 0.085);
        if (ccItems.some((o) => V3.DistanceSquared(o.p, p) < 0.0085)) continue;
        const sc = 0.85 + Rn() * 0.3;
        ccItems.push({ p, q: qY(d), s: new V3(sc, sc * 1.12, sc), c: shade(cC, 0.82 + Rn() * 0.3) });
        cnItems.push({ p: p.add(d.scale(0.012)) });
      }
      setInstances(cc, ccItems);
      setInstances(cn, cnItems);
    },

    // 13. 쌀알(도정한 백미): 납작한 긴 타원체, 씨눈이 떨어져 나간 자리, 세로 골
    buildRice(root) {
      const tf = this.tex;
      const maps = tf.microSurfaceMaps('riceGrain', 512, 256,
        (x, y, z, u, v) => {
          const lon = u * TAU;
          return 0.65 * tf.fbm(Math.cos(lon) * 9 + 11, Math.sin(lon) * 9 + v * 1.6 + 3, 3) + 0.35 * tf.fbm(Math.cos(lon) * 30 + 40, Math.sin(lon) * 30 + v * 6, 2);
        },
        (h, u, v) => {
          // 배 쪽의 뿌연 부분(심백·복백: 녹말이 성기게 찬 곳)
          const du = Math.min(Math.abs(u - 0.75), 1 - Math.abs(u - 0.75)), dv = v - 0.5;
          const chalk = Math.max(0, 1 - (du * du) / 0.02 - (dv * dv) / 0.06);
          const k = 0.90 + h * 0.12;
          return [Math.min(255, (222 + 24 * chalk) * k), Math.min(255, (218 + 28 * chalk) * k), Math.min(255, (202 + 44 * chalk) * k)];
        }, 0.45);

      const holder = new B.TransformNode('riceTilt', this.scene); holder.parent = root;
      holder.rotation.z = 0.2;
      const grain = MB.CreateSphere('riceGrain', { diameter: 2, segments: 56, updatable: true }, this.scene);
      const pos = grain.getVerticesData(B.VertexBuffer.PositionKind), idx = grain.getIndices();
      const notch = new V3(-0.80, -0.34, 0);
      for (let i = 0; i < pos.length; i += 3) {
        // 구의 극축(Y)을 쌀알의 긴 축(X)으로 돌려 쓴다
        const dx = pos[i + 1], dy = pos[i + 2], dz = pos[i];
        const ang = Math.atan2(dz, dy);
        let x = 0.98 * Math.sign(dx) * Math.pow(Math.abs(dx), 0.86);
        const env = 1 - dx * dx * dx * dx;
        const groove = 1 - 0.04 * env * Math.pow(0.5 + 0.5 * Math.cos(6 * ang), 3); // 옆면의 얕은 세로 골
        let y = dy * 0.56 * groove * (dy < 0 ? 0.84 : 1.0) + 0.045; // 등 쪽은 볼록, 배 쪽은 평평
        let z = dz * 0.40 * groove;
        y += 0.05 * (1 - dx * dx) ; // 등 쪽으로 살짝 휜 모양
        // 씨눈(배아)이 깎여 나간 비스듬한 홈
        const qx = x - notch.x, qy = y - notch.y;
        const w = Math.exp(-(qx * qx + qy * qy) / 0.045 - (z * z) / 0.5);
        x += 0.13 * w; y += 0.17 * w;
        pos[i] = x; pos[i + 1] = y; pos[i + 2] = z;
      }
      const nor = [];
      B.VertexData.ComputeNormals(pos, idx, nor);
      grain.updateVerticesData(B.VertexBuffer.PositionKind, pos);
      grain.updateVerticesData(B.VertexBuffer.NormalKind, nor);
      grain.refreshBoundingInfo();
      const mat = this.createMaterial('riceMat', '#ffffff', '#24221c');
      mat.diffuseTexture = maps.diffuse; mat.bumpTexture = maps.normal;
      mat.specularColor = new B.Color3(0.2, 0.2, 0.19); mat.specularPower = 40;
      const f = new B.FresnelParameters(); // 가장자리가 비쳐 보이는 반투명 느낌
      f.leftColor = new B.Color3(1, 1, 1); f.rightColor = new B.Color3(0.25, 0.25, 0.25); f.power = 1.8; f.bias = 0.05;
      mat.emissiveFresnelParameters = f;
      grain.material = mat; grain.parent = holder;
      this.animatedNodes.push({ node: grain, rotX: 0.3 });
      this.animatedNodes.push({ node: holder, rotY: 0.2 });
    },

    // 14. 서양꿀벌 일벌: 머리(겹눈·홑눈·더듬이) · 털 난 가슴 · 마디진 배 · 다리 6 · 날개 2쌍 · 침
    buildBee(root) {
      const sc = this.scene, tf = this.tex, Rn = mkRng(1758);
      const bee = new B.TransformNode('beeBody', sc); bee.parent = root;
      bee.rotation.y = 0.5;
      this.animatedNodes.push({ node: bee, rotY: 0.22 });
      const chitin = this.createMaterial('beeChitin', '#2b1b10', '#070403');
      chitin.specularColor = new B.Color3(0.4, 0.36, 0.3); chitin.specularPower = 40;
      const legMat = this.createMaterial('beeLegMat', '#22150c', '#050302');
      const ell = (name, c, s, mat, seg) => {
        const m = MB.CreateSphere(name, { diameter: 1, segments: seg || 20 }, sc);
        m.position.set(c[0], c[1], c[2]); m.scaling.set(s[0], s[1], s[2]); m.material = mat; m.parent = bee; return m;
      };

      // 가슴·머리
      const thC = [0.27, 0.03, 0], thS = [0.58, 0.52, 0.54];
      ell('beeThorax', thC, thS, chitin, 24);
      const hdC = [0.705, -0.01, 0], hdS = [0.27, 0.42, 0.46];
      ell('beeHead', hdC, hdS, chitin, 20);
      ell('beeNeck', [0.56, 0, 0], [0.14, 0.2, 0.2], chitin, 8);
      ell('beePetiole', [-0.02, 0.0, 0], [0.12, 0.16, 0.16], chitin, 8);
      // 겹눈(낱눈 약 6,900개) — 머리 양옆의 큰 타원
      const eyeMat = this.createMaterial('beeEyeMat', '#ffffff', '#080503');
      eyeMat.diffuseTexture = tf.getBeeEyeTexture(); eyeMat.specularColor = new B.Color3(0.9, 0.85, 0.8); eyeMat.specularPower = 90;
      [1, -1].forEach((s) => {
        const e = ell('beeEye' + s, [0.735, 0.03, s * 0.185], [0.17, 0.32, 0.15], eyeMat, 16);
        e.rotation.y = -s * 0.25;
      });
      // 홑눈 3개 (정수리)
      const ocMat = this.createMaterial('beeOcelliMat', '#1a1008', '#050302');
      ocMat.specularColor = new B.Color3(1, 1, 1); ocMat.specularPower = 120;
      [[0.735, 0.196, 0], [0.70, 0.2, 0.045], [0.70, 0.2, -0.045]].forEach((p, i) => ell('beeOcellus' + i, p, [0.035, 0.03, 0.035], ocMat, 8));
      // 더듬이: 자루마디 + 꺾여서 이어지는 채찍마디
      [1, -1].forEach((s) => {
        const p0 = new V3(0.83, 0.02, s * 0.055), p1 = new V3(0.90, 0.15, s * 0.115);
        const scape = MB.CreateTube('beeScape' + s, { path: [p0, p1], radius: 0.012, tessellation: 6, cap: B.Mesh.CAP_ALL }, sc);
        scape.material = legMat; scape.parent = bee;
        const fl = B.Curve3.CreateCatmullRomSpline([p1, new V3(0.97, 0.17, s * 0.17), new V3(1.04, 0.12, s * 0.23), new V3(1.085, 0.03, s * 0.28)], 5, false).getPoints();
        const flag = MB.CreateTube('beeFlagellum' + s, { path: fl, radius: 0.015, tessellation: 6, cap: B.Mesh.CAP_ALL }, sc);
        flag.material = legMat; flag.parent = bee;
      });
      // 큰턱과 주둥이(혀)
      [1, -1].forEach((s) => {
        const md = MB.CreateCylinder('beeMandible' + s, { height: 0.1, diameterTop: 0.0, diameterBottom: 0.05, tessellation: 6 }, sc);
        md.position.set(0.775, -0.215, s * 0.05); alignYAxisTo(md, new V3(0.25, -1, -s * 0.45));
        md.material = legMat; md.parent = bee;
      });
      const tongue = MB.CreateTube('beeProboscis', { path: [new V3(0.75, -0.2, 0), new V3(0.73, -0.3, 0), new V3(0.68, -0.38, 0)], radius: 0.014, tessellation: 6, cap: B.Mesh.CAP_ALL }, sc);
      tongue.material = this.createMaterial('beeTongueMat', '#6b3a1e', '#120803'); tongue.parent = bee;

      // 배: 등판 6마디가 기왓장처럼 겹치고, 마디마다 밝은 띠(앞)와 어두운 띠(뒤)
      const abEnv = (s) => 0.315 * Math.pow(Math.sin(Math.PI * Math.pow(s, 0.6)), 0.75);
      const abX0 = 0.0, abLen = 1.0, nSeg = 6;
      const amber = rgb('#cf8a2a'), pale = rgb('#a98f5e'), dark = rgb('#24160c');
      const prof = [];
      for (let j = 0; j < nSeg; j++) {
        for (let i = 0; i <= 10; i++) {
          const fr = i / 10, s = (j + fr) / nSeg;
          const band = j < 3 ? amber : pale, bw = j < 3 ? 0.55 : 0.32;
          const c = j === 0 && fr < 0.25 ? dark : (fr < bw ? band : dark);
          prof.push({ x: abX0 - s * abLen, r: abEnv(Math.max(0.002, s)) * (1 + 0.045 * fr) * (j === nSeg - 1 ? 1 - 0.0 * fr : 1), c: j >= 5 ? dark : c });
        }
      }
      prof.push({ x: abX0 - abLen, r: 0, c: dark });
      const abd = revolveX(sc, 'beeAbdomen', prof, 28);
      const abMat = this.createMaterial('beeAbdomenMat', '#ffffff', '#070403');
      abMat.specularColor = new B.Color3(0.35, 0.3, 0.25); abMat.specularPower = 30;
      const abTilt = 0.12; // 배는 비행 중 살짝 아래로 처진다
      abd.material = abMat; abd.scaling.y = 0.92; abd.rotation.z = abTilt; abd.parent = bee;
      // 침 끝
      const sting = MB.CreateCylinder('beeSting', { height: 0.09, diameterTop: 0, diameterBottom: 0.02, tessellation: 6 }, sc);
      sting.position.set(-1.03, 0, 0); alignYAxisTo(sting, new V3(-1, 0, 0));
      sting.material = legMat; sting.parent = abd;

      // 다리 3쌍 (밑마디·넓적다리·종아리·발목) — 모두 가슴에서 나온다
      const legs = [
        [[0.42, -0.17, 0.12], [0.50, -0.30, 0.22], [0.47, -0.47, 0.25], [0.58, -0.58, 0.22], [0.62, -0.68, 0.21]],
        [[0.28, -0.21, 0.15], [0.27, -0.36, 0.31], [0.14, -0.52, 0.36], [0.13, -0.68, 0.33], [0.08, -0.80, 0.32]],
        [[0.13, -0.19, 0.15], [0.02, -0.33, 0.30], [-0.20, -0.42, 0.36], [-0.30, -0.66, 0.34], [-0.40, -0.82, 0.33]]
      ];
      const legParts = [];
      [1, -1].forEach((s) => legs.forEach((lg, li) => {
        const path = lg.map((p) => new V3(p[0], p[1], p[2] * s));
        const r0 = li === 2 ? 0.036 : 0.03;
        legParts.push(MB.CreateTube('lg', { path, radiusFunction: (i) => r0 * [1, 0.95, 0.8, 0.5, 0.32][i], tessellation: 7, cap: B.Mesh.CAP_ALL }, sc));
        path.slice(1, 4).forEach((p, k) => { const j = MB.CreateSphere('j', { diameter: r0 * [2.1, 1.9, 1.3][k], segments: 6 }, sc); j.position = p; legParts.push(j); });
        if (li === 2) {
          // 뒷다리 종아리마디: 넓적한 꽃가루 바구니
          const a = path[2], b = path[3], mid = a.add(b).scale(0.5);
          const basket = MB.CreateSphere('bk', { diameter: 1, segments: 8 }, sc);
          basket.scaling.set(0.085, V3.Distance(a, b) * 1.0, 0.04); basket.position = mid;
          alignYAxisTo(basket, b.subtract(a)); legParts.push(basket);
          const pollen = MB.CreateSphere('beePollen' + s, { diameter: 0.12, segments: 10 }, sc);
          pollen.scaling.set(0.9, 1.2, 0.75); pollen.position = mid.add(new V3(0, 0, s * 0.045));
          alignYAxisTo(pollen, b.subtract(a));
          pollen.material = this.createMaterial('beePollenMat' + s, '#f2b21b', '#2e1e02'); pollen.parent = bee;
        }
      }));
      const legMesh = B.Mesh.MergeMeshes(legParts, true); legMesh.name = 'beeLegs';
      legMesh.material = legMat; legMesh.parent = bee;

      // 털: 가슴은 빽빽하게, 머리와 배 앞마디는 짧게
      const hair = MB.CreateCylinder('beeHair', { height: 1, diameterTop: 0, diameterBottom: 1, tessellation: 3 }, sc);
      hair.bakeTransformIntoVertices(B.Matrix.Translation(0, 0.5, 0));
      const hairMat = this.createMaterial('beeHairMat', '#ffffff', '#120c05');
      hairMat.specularColor = new B.Color3(0.1, 0.1, 0.08); hairMat.backFaceCulling = false;
      hair.material = hairMat; hair.parent = bee;
      const hItems = [], cH = rgb('#c9a35c'), back = new V3(-0.45, 0.1, 0);
      const onEll = (C, S, count, len, wid, keep) => {
        let made = 0, guard = 0;
        while (made < count && guard++ < count * 8) {
          const d = rndDir(Rn);
          if (keep && !keep(d)) continue;
          const p = new V3(C[0] + d.x * S[0] / 2, C[1] + d.y * S[1] / 2, C[2] + d.z * S[2] / 2);
          const n = new V3(d.x / S[0], d.y / S[1], d.z / S[2]).normalize();
          const dir = n.add(back).add(rndDir(Rn).scale(0.3));
          hItems.push({ p: p.subtract(n.scale(0.01)), q: qY(dir), s: new V3(wid, len * (0.7 + Rn() * 0.6), wid), c: shade(cH, 0.7 + Rn() * 0.5) });
          made++;
        }
      };
      onEll(thC, thS, 2400, 0.078, 0.010, (d) => d.x < 0.93 && d.x > -0.95);
      onEll(hdC, hdS, 380, 0.055, 0.010, (d) => Math.abs(d.z) < 0.55 && !(d.x > 0.5 && d.y < 0.1));
      // 배의 밝은 띠에 난 짧은 털
      {
        let made = 0;
        const cz = Math.cos(abTilt), sz = Math.sin(abTilt);
        while (made < 900) {
          const j = Math.floor(Rn() * 5), bw = j < 3 ? 0.55 : 0.32, fr = (j === 0 ? 0.25 : 0) + Rn() * (bw - (j === 0 ? 0.25 : 0));
          const s = (j + fr) / nSeg, rr = abEnv(s) * (1 + 0.045 * fr), a = Rn() * TAU;
          const lx = abX0 - s * abLen, ly = rr * Math.cos(a) * 0.92, lz = rr * Math.sin(a);
          const p = new V3(lx * cz - ly * sz, lx * sz + ly * cz, lz);
          const n = new V3(-0.15 * cz - Math.cos(a) * sz, -0.15 * sz + Math.cos(a) * cz, Math.sin(a));
          const dir = n.add(new V3(-0.9, 0, 0)).add(rndDir(Rn).scale(0.2));
          hItems.push({ p, q: qY(dir), s: new V3(0.009, 0.035 + Rn() * 0.03, 0.009), c: shade(j < 3 ? rgb('#d9a549') : rgb('#b9a77e'), 0.75 + Rn() * 0.45) });
          made++;
        }
      }
      setInstances(hair, hItems);

      // 날개 2쌍: 앞날개와 뒷날개는 갈고리(hamuli)로 맞물려 한 장처럼 움직인다
      const wingMat = (fore) => {
        const m = this.createMaterial('beeWingMat' + (fore ? 'F' : 'H'), '#ffffff', '#2a2e33');
        const t = tf.getBeeWingTexture(fore);
        m.diffuseTexture = t; m.useAlphaFromDiffuseTexture = true;
        m.specularColor = new B.Color3(0.9, 0.95, 1.0); m.specularPower = 70;
        m.backFaceCulling = false; m.twoSidedLighting = true;
        return m;
      };
      const wingQuad = (name, Lw, W, rootV, mat) => {
        // 날개 뿌리(캔버스 왼쪽, 세로 rootV 지점)가 원점. 길이는 +Z, 앞가장자리는 +X
        const xl = W * rootV, xt = -W * (1 - rootV);
        const vd = new B.VertexData();
        vd.positions = [xl, 0, 0, xl, 0, Lw, xt, 0, Lw, xt, 0, 0];
        vd.uvs = [0, 1, 1, 1, 1, 0, 0, 0];
        vd.normals = [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0];
        vd.indices = [0, 1, 2, 0, 2, 3];
        const m = new B.Mesh(name, sc); vd.applyToMesh(m); m.material = mat; m.isPickable = false; return m;
      };
      const mF = wingMat(true), mH = wingMat(false), flaps = [];
      [1, -1].forEach((s) => {
        const mirror = new B.TransformNode('beeWingSide' + s, sc); mirror.parent = bee;
        mirror.position.set(0.33, 0.24, s * 0.13); mirror.scaling.z = s;
        const flap = new B.TransformNode('beeWingFlap' + s, sc); flap.parent = mirror;
        const fw = wingQuad('beeForewing' + s, 1.22, 0.46, 0.58, mF);
        const fSweep = new B.TransformNode('fs' + s, sc); fSweep.parent = flap; fSweep.rotation.y = -0.38;
        fw.parent = fSweep;
        const hw = wingQuad('beeHindwing' + s, 0.86, 0.32, 0.37, mH);
        const hSweep = new B.TransformNode('hs' + s, sc); hSweep.parent = flap; hSweep.position.set(-0.12, -0.012, 0.02); hSweep.rotation.y = -0.80;
        hw.parent = hSweep;
        flaps.push(flap);
      });
      // 실제 날갯짓은 초당 약 230회 — 화면에서는 눈에 보이도록 초당 11회 정도로 늦췄다
      this.addTicker(root, (dt, t) => {
        const a = -(0.30 + 0.80 * Math.sin(t * 70));
        const sweep = 0.12 * Math.cos(t * 70); // 내리칠 때와 올려칠 때 앞뒤로도 조금 쓸린다
        for (const f of flaps) { f.rotation.x = a; f.rotation.y = sweep; }
        bee.position.y = 0.02 * Math.sin(t * 2.3);
      });
    }
  });
}
