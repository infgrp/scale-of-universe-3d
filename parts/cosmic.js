// ============================================================================
// parts/cosmic.js — 태양계 ~ 관측 가능한 우주 (10개 대상) 정밀 모형
// 모든 빛나는 점은 자체 점 셰이더(둥글고 부드러운 점, 크기는 모형 단위·거리 감쇠)로 그린다.
// ============================================================================

// ---------------------------------------------------------------------------
// 텍스처: 플랑크 위성풍 CMB 온도 요동 지도 (약 1° 크기 얼룩이 우세)
// ---------------------------------------------------------------------------
Object.assign(ProceduralTextureFactory.prototype, {
  getCosmicCMBTexture() {
    if (this.cache.czCMB) return this.cache.czCMB;
    const w = 1024, h = 512;
    const tex = new BABYLON.DynamicTexture('czCMBTex', { width: w, height: h }, this.scene, true);
    const ctx = tex.getContext();
    const img = ctx.createImageData(w, h);
    const data = img.data;
    const hash3 = (x, y, z) => {
      let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1274126177)) | 0;
      n = Math.imul(n ^ (n >>> 13), 1274126177);
      return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
    };
    const noise3 = (x, y, z) => {
      const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
      let fx = x - ix, fy = y - iy, fz = z - iz;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
      const a = hash3(ix, iy, iz), b = hash3(ix + 1, iy, iz), c = hash3(ix, iy + 1, iz), d = hash3(ix + 1, iy + 1, iz);
      const e = hash3(ix, iy, iz + 1), f = hash3(ix + 1, iy, iz + 1), g = hash3(ix, iy + 1, iz + 1), k = hash3(ix + 1, iy + 1, iz + 1);
      const l1 = a + (b - a) * fx, l2 = c + (d - c) * fx, l3 = e + (f - e) * fx, l4 = g + (k - g) * fx;
      const m1 = l1 + (l2 - l1) * fy, m2 = l3 + (l4 - l3) * fy;
      return m1 + (m2 - m1) * fz;
    };
    const oct = [[3.1, 0.16], [7.3, 0.26], [16.7, 0.5], [37.0, 0.95], [71.0, 0.55]];
    let tot = 0; oct.forEach((o) => { tot += o[1]; });
    const stops = [
      [0.0, 8, 16, 110], [0.24, 28, 105, 228], [0.44, 150, 214, 245],
      [0.54, 250, 240, 190], [0.76, 245, 150, 40], [1.0, 150, 14, 20]
    ];
    for (let y = 0; y < h; y++) {
      const lat = ((y + 0.5) / h) * Math.PI;
      const sl = Math.sin(lat), cl = Math.cos(lat);
      for (let x = 0; x < w; x++) {
        const lon = (x / w) * Math.PI * 2;
        const px = sl * Math.cos(lon), py = cl, pz = sl * Math.sin(lon);
        let v = 0;
        for (let o = 0; o < oct.length; o++) {
          const f = oct[o][0];
          v += oct[o][1] * noise3(px * f + 17.3 * o, py * f + 5.1 * o, pz * f + 9.7 * o);
        }
        v = (v / tot - 0.5) * 3.6 + 0.5;
        v = v < 0 ? 0 : v > 1 ? 1 : v;
        let s = 0;
        while (s < stops.length - 2 && v > stops[s + 1][0]) s++;
        const A = stops[s], B = stops[s + 1];
        const t = (v - A[0]) / (B[0] - A[0]);
        const idx = (y * w + x) * 4;
        data[idx] = A[1] + (B[1] - A[1]) * t;
        data[idx + 1] = A[2] + (B[2] - A[2]) * t;
        data[idx + 2] = A[3] + (B[3] - A[3]) * t;
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.update();
    this.cache.czCMB = tex;
    return tex;
  }
});

Object.assign(UniverseObjectBuilder.prototype, {
  // =========================================================================
  // 공용 도구
  // =========================================================================
  _czRng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  },

  _czGauss(rnd) {
    let u = 0;
    while (u < 1e-9) u = rnd();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(6.283185307 * rnd());
  },

  _czNode(name, parent) {
    const n = new BABYLON.TransformNode(name, this.scene);
    n.parent = parent;
    return n;
  },

  // 점 버퍼: add(x,y,z, r,g,b,a, 지름(모형 단위), 최소 픽셀)
  _czBuf() {
    return {
      p: [], c: [], u: [], n: 0,
      add(x, y, z, r, g, b, a, size, minPx) {
        this.p.push(x, y, z); this.c.push(r, g, b, a); this.u.push(size, minPx === undefined ? 1.3 : minPx); this.n++;
      }
    };
  },

  // 둥글고 부드러운 점 재질. blend: 'add'(빛) | 'alpha'(먼지처럼 가리는 것)
  _czPointMat(blend, cue) {
    this._czCache = this._czCache || {};
    cue = cue || 0;
    const key = 'ptMat_' + blend + '_' + cue;
    if (this._czCache[key]) return this._czCache[key];
    const engine = this.scene.getEngine();
    const mat = new BABYLON.ShaderMaterial('czPoint_' + blend + '_' + cue, this.scene, {
      vertexSource: [
        'precision highp float;',
        'attribute vec3 position; attribute vec4 color; attribute vec2 uv;',
        'uniform mat4 world; uniform mat4 viewProjection; uniform mat4 projection; uniform float czVH; uniform float czCue;',
        'varying vec4 vCol;',
        'void main(void){',
        '  vec4 wp = world * vec4(position, 1.0);',
        '  gl_Position = viewProjection * wp;',
        '  float ws = length(world[0].xyz);',
        '  float px = uv.x * ws * projection[1][1] * czVH * 0.5 / max(gl_Position.w, 0.0001);',
        '  float mn = max(uv.y, 0.5);',
        '  float f = clamp(px / mn, 0.0, 1.0);',
        '  gl_PointSize = clamp(px, mn, 420.0);',
        '  float nearFade = smoothstep(2.5, 5.5, gl_Position.w);',   // 카메라 코앞에 온 점(옆자리에서 기다리는 큰 천체)은 흐리게
        '  float wc = (viewProjection * vec4(world[3].xyz, 1.0)).w;',  // 천체 중심의 깊이
        '  float depthCue = clamp(1.0 - czCue * ((gl_Position.w - wc) / ws + 0.35), 0.05, 1.0);', // 뒤쪽 점을 어둡게(입체감)
        '  vCol = vec4(color.rgb, color.a * f * f * nearFade * depthCue);',   // 최소 크기로 묶인 점은 그만큼 어둡게 → 줄어들어도 밝기 총량 보존
        '}'
      ].join('\n'),
      fragmentSource: [
        'precision highp float;',
        'varying vec4 vCol;',
        'void main(void){',
        '  vec2 d = gl_PointCoord - vec2(0.5);',
        '  float r2 = dot(d, d) * 4.0;',
        '  if (r2 > 1.0) discard;',
        '  float a = exp(-3.6 * r2) * (1.0 - r2);',
        '  gl_FragColor = vec4(vCol.rgb, vCol.a * a);',
        '}'
      ].join('\n')
    }, {
      attributes: ['position', 'color', 'uv'],
      uniforms: ['world', 'viewProjection', 'projection', 'czVH', 'czCue'],
      needAlphaBlending: true
    });
    mat.alphaMode = blend === 'add' ? BABYLON.Engine.ALPHA_ADD : BABYLON.Engine.ALPHA_COMBINE;
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.pointsCloud = true;
    mat.setFloat('czVH', engine.getRenderHeight());
    mat.setFloat('czCue', cue);
    mat.onBindObservable.add(() => {
      mat.setFloat('czVH', engine.getRenderHeight());
      // 배경 별(bgStars)은 발광 레이어가 gl_PointSize 를 정하지 않은 채 그려서, 큰 점을 그린 직후에는
      // 화면 가득 흰 얼룩·네모로 번진다. 발광 레이어에서 빼 준다(별 자체는 그대로 보인다).
      if (!this._czBgFixed && this.glow) {
        const bg = this.scene.getMeshByName('bgStars');
        if (bg) { this.glow.addExcludedMesh(bg); this._czBgFixed = true; }
      }
    });
    this._czCache[key] = mat;
    return mat;
  },

  _czPoints(name, parent, buf, opts) {
    opts = opts || {};
    const mesh = new BABYLON.Mesh(name, this.scene);
    const vd = new BABYLON.VertexData();
    vd.positions = new Float32Array(buf.p);
    vd.colors = new Float32Array(buf.c);
    vd.uvs = new Float32Array(buf.u);
    const idx = new Uint32Array(buf.n);
    for (let i = 0; i < buf.n; i++) idx[i] = i;
    vd.indices = idx;
    vd.applyToMesh(mesh, !!opts.updatable);
    mesh.material = this._czPointMat(opts.blend || 'add', opts.cue);
    mesh.hasVertexAlpha = true;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true;
    if (opts.alphaIndex !== undefined) mesh.alphaIndex = opts.alphaIndex;
    mesh.parent = parent;
    if (this.glow) this.glow.addExcludedMesh(mesh);
    return mesh;
  },

  // 여러 가닥의 선. lines: [[Vector3...]], colors: [[Color4...]] (같은 모양)
  _czLines(name, parent, lines, colors) {
    const m = BABYLON.MeshBuilder.CreateLineSystem(name, { lines, colors, useVertexAlpha: true }, this.scene);
    m.isPickable = false;
    m.alwaysSelectAsActiveMesh = true;
    m.parent = parent;
    if (this.glow) this.glow.addExcludedMesh(m);
    return m;
  },

  // 항상 화면을 향하는 한글 이름표. h = 글자판 높이(모형 단위)
  _czLabel(parent, text, x, y, z, h, color) {
    this._czCache = this._czCache || {};
    color = color || '#e2e8f0';
    const key = 'lbl_' + text + '_' + color;
    let rec = this._czCache[key];
    if (!rec) {
      const font = 'bold 40px "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
      const mctx = document.createElement('canvas').getContext('2d');
      mctx.font = font;
      const w = Math.min(1024, Math.ceil(mctx.measureText(text).width) + 28), hh = 64;
      const tex = new BABYLON.DynamicTexture('czLblTex_' + text, { width: w, height: hh }, this.scene, true);
      tex.hasAlpha = true;
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, w, hh);
      ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 8; ctx.strokeStyle = 'rgba(2,6,23,0.92)'; ctx.strokeText(text, w / 2, hh / 2 + 2);
      ctx.fillStyle = color; ctx.fillText(text, w / 2, hh / 2 + 2);
      tex.update();
      const mat = new BABYLON.StandardMaterial('czLblMat_' + text, this.scene);
      mat.diffuseColor = BABYLON.Color3.Black();
      mat.specularColor = BABYLON.Color3.Black();
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      rec = this._czCache[key] = { mat, aspect: w / hh };
    }
    h *= 2.5;
    const plane = BABYLON.MeshBuilder.CreatePlane('czLbl', { width: h * rec.aspect, height: h }, this.scene);
    plane.material = rec.mat;
    plane.position.set(x, y, z);
    plane.isPickable = false;
    plane.alphaIndex = 50;
    plane.parent = parent;
    if (this.glow) this.glow.addExcludedMesh(plane);
    this._czTrack(plane);
    return plane;
  },

  // 이름표·표시 고리는 확대해도 화면에서 거의 같은 크기로 보이게 하고, 천체가 아주 작아지면 숨긴다
  _czTrack(plane) {
    let top = plane;
    while (top.parent) top = top.parent;
    if (!top._czLabels) {
      const list = top._czLabels = [];
      const camQ = new BABYLON.Quaternion(), parQ = new BABYLON.Quaternion();
      // (바빌론의 billboardMode 는 부모의 회전·크기를 무시해 자리가 어긋나므로 직접 카메라를 향하게 돌린다)
      const face = () => {
        const cam = this.scene.activeCamera;
        if (!cam) return;
        const f = Math.max(1e-6, top.scaling.x / 4.2);
        const k = f > 1 ? 1 / f : Math.min(1.5, 1 / Math.sqrt(f));
        const show = f > 0.3;
        cam.getWorldMatrix().decompose(undefined, camQ, undefined);
        let lastParent = null;
        for (let i = 0; i < list.length; i++) {
          const l = list[i];
          if (l.isDisposed()) continue;
          if (l.isEnabled(false) !== show) l.setEnabled(show);
          if (!show) continue;
          l.scaling.set(k, k, k);
          if (l.parent !== lastParent) {
            lastParent = l.parent;
            lastParent.computeWorldMatrix(true).decompose(undefined, parQ, undefined);
            parQ.conjugateInPlace();
          }
          if (!l.rotationQuaternion) l.rotationQuaternion = new BABYLON.Quaternion();
          parQ.multiplyToRef(camQ, l.rotationQuaternion);
        }
      };
      this.addTicker(top, face);
    }
    top._czLabels.push(plane);
  },

  // "여기" 표시 고리 (항상 화면을 향함). d = 고리 지름(모형 단위)
  _czRing(parent, x, y, z, d, color) {
    this._czCache = this._czCache || {};
    color = color || '#fde047';
    const key = 'ring_' + color;
    let mat = this._czCache[key];
    if (!mat) {
      const s = 128;
      const tex = new BABYLON.DynamicTexture('czRingTex_' + color, { width: s, height: s }, this.scene, true);
      tex.hasAlpha = true;
      const ctx = tex.getContext();
      ctx.clearRect(0, 0, s, s);
      ctx.strokeStyle = color; ctx.lineWidth = 7;
      ctx.beginPath(); ctx.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2); ctx.stroke();
      ctx.lineWidth = 5;
      [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach((dv) => {   // 십자 눈금
        ctx.beginPath();
        ctx.moveTo(s / 2 + dv[0] * (s / 2 - 8), s / 2 + dv[1] * (s / 2 - 8));
        ctx.lineTo(s / 2 + dv[0] * (s / 2 - 26), s / 2 + dv[1] * (s / 2 - 26));
        ctx.stroke();
      });
      tex.update();
      mat = new BABYLON.StandardMaterial('czRingMat_' + color, this.scene);
      mat.diffuseColor = BABYLON.Color3.Black();
      mat.specularColor = BABYLON.Color3.Black();
      mat.emissiveTexture = tex;
      mat.opacityTexture = tex;
      mat.disableLighting = true;
      mat.backFaceCulling = false;
      mat.disableDepthWrite = true;
      this._czCache[key] = mat;
    }
    const plane = BABYLON.MeshBuilder.CreatePlane('czRing', { size: d }, this.scene);
    plane.material = mat;
    plane.position.set(x, y, z);
    plane.isPickable = false;
    plane.alphaIndex = 49;
    plane.parent = parent;
    if (this.glow) this.glow.addExcludedMesh(plane);
    this._czTrack(plane);
    return plane;
  },

  // 케플러 방정식 M = E - e sinE
  _czKepler(M, e) {
    let E = e < 0.8 ? M : Math.PI;
    for (let k = 0; k < 12; k++) {
      const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
      E -= d;
      if (Math.abs(d) < 1e-7) break;
    }
    return E;
  },

  // 궤도 요소(도) → 위치 함수. 황도 좌표(X,Y,Z 북) 를 바빌론 (x=X, y=Z, z=Y) 로 옮긴다(거울상 아님).
  _czOrbit(a, e, incDeg, nodeDeg, argPeriDeg) {
    const D = Math.PI / 180;
    const i = incDeg * D, O = nodeDeg * D, w = argPeriDeg * D;
    const cO = Math.cos(O), sO = Math.sin(O), ci = Math.cos(i), si = Math.sin(i), cw = Math.cos(w), sw = Math.sin(w);
    const Px = cO * cw - sO * sw * ci, Py = sO * cw + cO * sw * ci, Pz = sw * si;
    const Qx = -cO * sw - sO * cw * ci, Qy = -sO * sw + cO * cw * ci, Qz = cw * si;
    const b = a * Math.sqrt(1 - e * e);
    return (E, out) => {
      const xp = a * (Math.cos(E) - e), yp = b * Math.sin(E);
      out[0] = xp * Px + yp * Qx;
      out[1] = xp * Pz + yp * Qz;
      out[2] = xp * Py + yp * Qy;
      return out;
    };
  },

  // =========================================================================
  // 26. 태양계 — 반지름 1 = 해왕성 궤도 긴반지름 30.07 AU
  // =========================================================================
  buildSolarSystem(root) {
    const S = this.scene, rnd = this._czRng(2611), self = this;
    const tilt = this._czNode('ssTilt', root);
    tilt.rotation.x = -0.62;
    const AU = 1 / 30.07;
    const YEAR = 6.0; // 지구 1년 = 6초
    const D = Math.PI / 180;
    // 이름, a(AU), e, i, Ω, ϖ, 평균 황경 L(J2000), 주기(년), 색, 표시 지름
    const P = [
      ['수성', 0.3871, 0.2056, 7.005, 48.33, 77.46, 252.25, 0.2408, '#b9b1a5', 0.0040],
      ['금성', 0.7233, 0.0068, 3.395, 76.68, 131.53, 181.98, 0.6152, '#f1dba3', 0.0058],
      ['지구', 1.0000, 0.0167, 0.000, 0.0, 102.95, 100.46, 1.0000, '#4f9bf5', 0.0062],
      ['화성', 1.5237, 0.0934, 1.850, 49.58, 336.04, 355.45, 1.8808, '#e2603a', 0.0048],
      ['목성', 5.2026, 0.0485, 1.303, 100.56, 14.75, 34.40, 11.862, '#e0b88c', 0.036],
      ['토성', 9.5549, 0.0555, 2.489, 113.72, 92.43, 49.94, 29.457, '#ecd9a2', 0.030],
      ['천왕성', 19.218, 0.0463, 0.773, 74.23, 170.96, 313.23, 84.011, '#9fe3e6', 0.021],
      ['해왕성', 30.070, 0.0090, 1.770, 131.72, 44.97, 304.88, 164.79, '#4a78f5', 0.020]
    ];

    // 태양 (실제 지름은 해왕성 궤도의 1/6500 — 약 25배 과장)
    const sun = BABYLON.MeshBuilder.CreateSphere('ssSun', { diameter: 0.008, segments: 12 }, S);
    const sunMat = this.createMaterial('ssSunMat', '#fff3c4', '#ffe08a', 1.0);
    sunMat.disableLighting = true;
    sun.material = sunMat;
    sun.parent = tilt;

    const lines = [], colors = [], planets = [];
    const dots = this._czBuf();
    dots.add(0, 0, 0, 1.0, 0.85, 0.5, 0.55, 0.075, 6);
    dots.add(0, 0, 0, 1.0, 0.95, 0.8, 1.0, 0.016, 4);
    const tmp = [0, 0, 0];
    P.forEach((p, k) => {
      const [name, a, e, inc, node, peri, L, T, hex, dia] = p;
      const orb = this._czOrbit(a * AU, e, inc, node, peri - node);
      const col = BABYLON.Color3.FromHexString(hex);
      const pts = [], cs = [];
      for (let s = 0; s <= 220; s++) {
        orb((s / 220) * Math.PI * 2, tmp);
        pts.push(new BABYLON.Vector3(tmp[0], tmp[1], tmp[2]));
        cs.push(new BABYLON.Color4(col.r, col.g, col.b, 0.62));
      }
      lines.push(pts); colors.push(cs);

      const holder = this._czNode('ssPlanet_' + k, tilt);
      const ball = BABYLON.MeshBuilder.CreateSphere('ssBall_' + k, { diameter: dia, segments: k >= 4 ? 20 : 10 }, S);
      const e3 = BABYLON.Color3.FromHexString(hex).scale(0.42).toHexString();
      ball.material = this.createMaterial('ssBallMat_' + k, hex, e3, 1.0);
      ball.material.specularColor = new BABYLON.Color3(0.05, 0.05, 0.05);
      ball.parent = holder;
      if (k === 5) { // 토성 고리 (D~A 고리: 행성 반지름의 1.24~2.27배), 자전축 26.7° 기울기
        const ring = BABYLON.MeshBuilder.CreateTorus('ssSaturnRing', { diameter: dia * 1.755, thickness: dia * 0.515, tessellation: 48 }, S);
        ring.scaling.y = 0.03;
        ring.rotation.x = 26.7 * D;
        ring.rotation.z = 0.25;
        const rm = this.createMaterial('ssSaturnRingMat', '#d9c9a3', '#8a7d62', 0.9);
        rm.backFaceCulling = false;
        ring.material = rm;
        ring.parent = holder;
        ball.scaling.y = 0.9;
      }
      if (k === 4) ball.scaling.y = 0.935;
      dots.add(0, 0, 0, Math.min(1, col.r * 1.1), Math.min(1, col.g * 1.1), Math.min(1, col.b * 1.1), 0.95, dia * 1.5, k >= 4 ? 5 : 3.6);
      let label = null;
      if (k >= 4) label = this._czLabel(tilt, name, 0, 0, 0, 0.036, '#e2e8f0');
      planets.push({ orb, e, M0: (L - peri) * D, n: (Math.PI * 2) / (T * YEAR), holder, label, dia });
    });
    this._czLines('ssOrbits', tilt, lines, colors);
    const dotMesh = this._czPoints('ssDots', tilt, dots, { updatable: true });
    const dotPos = new Float32Array(dots.p);
    this._czLabel(tilt, '태양 · 수성 · 금성 · 지구 · 화성', 0, -0.03, -0.2, 0.036, '#fde68a');

    // 소행성대 2.1~3.3 AU (커크우드 틈: 목성과의 공명 3:1, 5:2, 7:3, 2:1)
    const belt = this._czBuf();
    const gaps = [[2.502, 0.035], [2.825, 0.03], [2.958, 0.025], [3.279, 0.04]];
    let made = 0;
    while (made < 3000) {
      const a = 2.08 + rnd() * 1.27;
      let w = a < 2.2 ? (a - 2.08) / 0.12 : a > 3.2 ? Math.max(0, (3.35 - a) / 0.15) * 0.7 : 1.0;
      for (let g = 0; g < gaps.length; g++) if (Math.abs(a - gaps[g][0]) < gaps[g][1]) w *= 0.06;
      if (rnd() > w) continue;
      const e = Math.min(0.33, Math.abs(this._czGauss(rnd)) * 0.11 + 0.02);
      const inc = Math.min(30, Math.abs(this._czGauss(rnd)) * 8.5);
      const orb = this._czOrbit(a * AU, e, inc, rnd() * 360, rnd() * 360);
      orb(this._czKepler(rnd() * Math.PI * 2, e), tmp);
      const g = 0.55 + rnd() * 0.35;
      belt.add(tmp[0], tmp[1], tmp[2], g, g * 0.9, g * 0.76, 0.5, 0.003, 1.2);
      made++;
    }
    const beltMesh = this._czPoints('ssBelt', tilt, belt);
    this._czLabel(tilt, '소행성대', -0.2, 0.0, 0.05, 0.03, '#cbd5e1');

    // 목성 트로이 소행성군 (목성 앞뒤 60° — L4, L5)
    const troj = this._czBuf();
    const LJ = 34.40 * D;
    for (let i = 0; i < 320; i++) {
      const side = i % 2 ? 1 : -1;
      const lam = LJ + side * (60 * D) + this._czGauss(rnd) * 0.2;
      const r = (5.2 + this._czGauss(rnd) * 0.12) * AU;
      const z = Math.sin(this._czGauss(rnd) * 0.17) * r;
      const g = 0.5 + rnd() * 0.3;
      troj.add(r * Math.cos(lam), z, r * Math.sin(lam), g, g * 0.9, g * 0.76, 0.5, 0.003, 1.2);
    }
    const trojMesh = this._czPoints('ssTrojans', tilt, troj);

    // 카이퍼대의 안쪽 가장자리 (30 AU 에서 시작, 본체는 39~48 AU 로 모형 밖까지 이어진다)
    const kb = this._czBuf();
    for (let i = 0; i < 2600; i++) {
      const rr = 1.0 + rnd() * 0.17;
      const th = rnd() * Math.PI * 2;
      const lat = this._czGauss(rnd) * 0.09;
      const fade = Math.min(1, (rr - 1.0) / 0.03) * Math.min(1, (1.17 - rr) / 0.08);
      kb.add(rr * Math.cos(th) * Math.cos(lat), rr * Math.sin(lat), rr * Math.sin(th) * Math.cos(lat), 0.6, 0.78, 0.95, 0.6 * fade, 0.0042, 1.3);
    }
    const kbMesh = this._czPoints('ssKuiper', tilt, kb);
    this._czLabel(tilt, '카이퍼대 (바깥으로 이어짐)', -0.75, 0.05, 0.82, 0.036, '#bae6fd');

    this.addTicker(root, (dt, t) => {
      for (let k = 0; k < planets.length; k++) {
        const pl = planets[k];
        const E = self._czKepler(pl.M0 + pl.n * t, pl.e);
        pl.orb(E, tmp);
        pl.holder.position.set(tmp[0], tmp[1], tmp[2]);
        const o = (k + 2) * 3;
        dotPos[o] = tmp[0]; dotPos[o + 1] = tmp[1]; dotPos[o + 2] = tmp[2];
        if (pl.label) pl.label.position.set(tmp[0], tmp[1] + pl.dia * 0.5 + 0.045, tmp[2]);
      }
      dotMesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, dotPos, false, false);
      // 양(+)의 rotation.y 는 방위각을 줄이므로 공전 방향(반시계)으로 돌리려면 음수
      beltMesh.rotation.y = -(Math.PI * 2 * t) / (4.44 * YEAR);
      trojMesh.rotation.y = -(Math.PI * 2 * t) / (11.862 * YEAR);
      kbMesh.rotation.y = -(Math.PI * 2 * t) / (190 * YEAR);
    });
  },

  // =========================================================================
  // 27. 오르트 구름 — 반지름 1 = 100,000 AU
  // =========================================================================
  buildOortCloud(root) {
    const rnd = this._czRng(2701), self = this;
    const tilt = this._czNode('oortTilt', root);
    tilt.rotation.x = -0.32;
    const spin = this._czNode('oortSpin', tilt);
    this.animatedNodes.push({ node: spin, rotY: 0.02 });

    const buf = this._czBuf();
    // 바깥 오르트 구름: 2만~10만 AU 의 거의 둥근 껍질. 수밀도 ∝ r^-3.5 (던컨 외 1987)
    const r0 = 0.2, r1 = 1.0, A = Math.pow(r0, -0.5), B = Math.pow(r1, -0.5);
    for (let i = 0; i < 17000; i++) {
      const r = Math.pow(A - rnd() * (A - B), -2) * (1 - 0.04 * rnd());
      const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * Math.PI * 2;
      const b = 0.55 + rnd() * 0.45;
      buf.add(r * st * Math.cos(ph), r * ct, r * st * Math.sin(ph), 0.62 * b, 0.82 * b, 1.0 * b, 0.85, 0.008, 1.5);
    }
    // 안쪽 오르트 구름(힐스 구름): 2천~2만 AU, 황도면 쪽으로 납작한 도넛 → 바깥으로 갈수록 둥글어짐
    for (let i = 0; i < 6500; i++) {
      const r = 0.02 * Math.pow(10, Math.pow(rnd(), 0.62));
      const f = (r - 0.02) / 0.18;
      const sig = (7 + 45 * f * f) * Math.PI / 180;
      let lat = this._czGauss(rnd) * sig;
      if (sig > 0.8) lat = Math.asin(2 * rnd() - 1) * 0.5 + lat * 0.5;
      const ph = rnd() * Math.PI * 2;
      const cl = Math.cos(lat);
      const b = 0.6 + rnd() * 0.4;
      buf.add(r * cl * Math.cos(ph), r * Math.sin(lat), r * cl * Math.sin(ph), 1.0 * b, 0.9 * b, 0.74 * b, 0.4, 0.0045, 1.2);
    }
    // 중심: 태양과 행성계 (해왕성 궤도 지름 60 AU = 이 모형 지름의 1/3300)
    buf.add(0, 0, 0, 1.0, 0.85, 0.55, 0.5, 0.05, 6);
    buf.add(0, 0, 0, 1.0, 0.96, 0.85, 1.0, 0.012, 3.5);
    this._czPoints('oortPoints', spin, buf);

    this._czRing(tilt, 0, 0, 0, 0.07, '#fde047');
    this._czLabel(tilt, '태양과 여덟 행성 (구름 지름의 1/3300)', 0, 0.1, 0, 0.036, '#fde68a');
    this._czLabel(tilt, '안쪽 오르트 구름 (힐스 구름)', 0, -0.13, -0.2, 0.032, '#bae6fd');
    this._czLabel(tilt, '바깥 오르트 구름', 0, 0.62, 0, 0.034, '#bae6fd');

    // 장주기 혜성 궤도 (근일점은 보이도록 과장: 실제로는 수 AU 라 바늘처럼 가늘다)
    const comets = [];
    const lines = [], colors = [];
    const tmp = [0, 0, 0];
    const cb = this._czBuf();
    for (let k = 0; k < 6; k++) {
      const Q = 0.36 + rnd() * 0.58, q = 0.005 + rnd() * 0.006;
      const a = (Q + q) / 2, e = (Q - q) / (Q + q);
      const orb = this._czOrbit(a, e, Math.acos(2 * rnd() - 1) * 180 / Math.PI, rnd() * 360, rnd() * 360);
      const pts = [], cs = [];
      for (let s = 0; s <= 160; s++) {
        // 근일점 부근을 촘촘하게
        const u = s / 160, E = Math.PI * 2 * (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
        orb(E, tmp);
        pts.push(new BABYLON.Vector3(tmp[0], tmp[1], tmp[2]));
        cs.push(new BABYLON.Color4(0.55, 0.95, 0.9, 0.3));
      }
      lines.push(pts); colors.push(cs);
      cb.add(0, 0, 0, 0.8, 1.0, 0.95, 1.0, 0.016, 4);
      comets.push({ orb, e, M0: rnd() * Math.PI * 2, n: (Math.PI * 2) / (38 * Math.pow(a / 0.3, 1.5)) });
    }
    this._czLines('oortCometOrbits', spin, lines, colors);
    const cMesh = this._czPoints('oortComets', spin, cb, { updatable: true });
    const cPos = new Float32Array(cb.p);
    this.addTicker(root, (dt, t) => {
      for (let k = 0; k < comets.length; k++) {
        const c = comets[k];
        let M = (c.M0 + c.n * t) % (Math.PI * 2);
        c.orb(self._czKepler(M, c.e), tmp);
        cPos[k * 3] = tmp[0]; cPos[k * 3 + 1] = tmp[1]; cPos[k * 3 + 2] = tmp[2];
      }
      cMesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, cPos, false, false);
    });
  },

  // =========================================================================
  // 28. 오리온 성운 (M42) — 반지름 1 = 12 광년. 지구에서 보는 방향 = 카메라 기본 방향(-z 쪽에서)
  // =========================================================================
  buildNebula(root) {
    const rnd = this._czRng(2801), T = this.tex;
    const G = () => this._czGauss(rnd);
    const g = this._czNode('nebSway', root);
    const TX = 0.02, TY = 0.24;           // 트라페지움 위치 (성운의 기하 중심보다 북쪽)
    const seg = (x, y, ax, ay, bx, by) => { // 점-선분 거리
      const vx = bx - ax, vy = by - ay;
      let t = ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      return Math.hypot(x - ax - vx * t, y - ay - vy * t);
    };
    // 물고기 입(어두운 만): 동쪽(왼쪽)에서 트라페지움 쪽으로 파고드는 쐐기
    const mouth = (x, y) => {
      const ax = -0.5, ay = 0.43, bx = TX - 0.035, by = TY + 0.05;
      const vx = bx - ax, vy = by - ay;
      let t = ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy);
      if (t < -0.1 || t > 1.02) return 0;
      const d = Math.hypot(x - ax - vx * t, y - ay - vy * t);
      if (d > 0.1) return 0;
      const wdt = 0.012 + 0.075 * (1 - Math.max(0, t)) + 0.02 * (T.fbm(x * 9 + 3, y * 9, 3) - 0.5);
      return d < wdt ? 1 - d / wdt : 0;
    };
    const dens = (x, y) => {
      const dx = x - TX, dy = y - TY, rr = Math.hypot(dx, dy);
      // 하위헌스 영역(밝은 중심부)
      let d = 0.85 * Math.exp(-rr * rr / 0.014) + 0.6 * Math.exp(-rr * rr / 0.06);
      // 오리온 막대: 트라페지움 남동쪽의 밝은 이온화 전선
      const bar = seg(x, y, TX - 0.125, TY + 0.02, TX + 0.0, TY - 0.105);
      d += 1.3 * Math.exp(-bar * bar / 0.0005);
      // 남쪽으로 펼쳐지는 두 날개 + 희미하게 닫히는 고리
      const cx = 0.0, cy = -0.12, R = 0.62;
      const pr = Math.hypot(x - cx, y - cy), pa = Math.atan2(y - cy, x - cx);
      const rim = Math.exp(-Math.pow(pr - R * (1 + 0.1 * Math.sin(pa * 3 + 1)), 2) / 0.012);
      const side = 0.25 + 0.75 * Math.pow(Math.abs(Math.cos(pa)), 1.5) + (Math.sin(pa) > 0 ? 0.25 : 0);
      d += 0.85 * rim * side;
      // 고리 안쪽의 옅은 가스
      d += 0.14 * Math.exp(-pr * pr / 0.2);
      // 바깥의 옅은 헤일로
      d += 0.05 * Math.exp(-(x * x + y * y) / 0.5);
      // M43 (드 메랑 성운): 북북동쪽의 쉼표 모양 덩어리
      const mx = x + 0.075, my = y - 0.56;
      d += 1.1 * Math.exp(-(mx * mx + my * my) / 0.006);
      // 북쪽 가장자리의 어두운 분자 구름
      if (y > 0.66) d *= Math.max(0, 1 - (y - 0.66) / 0.14);
      return d;
    };
    // 실타래 구조 + 물고기 입 (값이 0~1.8 인 곱수)
    const fila = (x, y) => {
      const n = T.fbm(x * 5.5 + 11.3, y * 5.5 + 4.7, 5);
      const ridge = 1 - Math.abs(2 * n - 1);
      return (0.1 + 1.7 * ridge * ridge * ridge) * (1 - 0.93 * Math.min(1, mouth(x, y) * 2.2));
    };
    const wall = (x, y) => { const q = x * x + (y - 0.08) * (y - 0.08); return 0.26 - 0.5 * q; }; // 그릇 모양 공동의 뒷벽
    const colorAt = (x, y, out) => {
      const rr = Math.hypot(x - TX, y - TY);
      const bar = seg(x, y, TX - 0.125, TY + 0.02, TX + 0.0, TY - 0.105);
      let r, gg, b;
      if (rr < 0.085) { const t = rr / 0.085; r = 0.3 + 0.6 * t; gg = 1.0 - 0.3 * t; b = 0.8 - 0.2 * t; }       // [O III] 청록 ~ 흰빛
      else if (rr < 0.24) { const t = (rr - 0.085) / 0.155; r = 0.92 + 0.08 * t; gg = 0.7 - 0.4 * t; b = 0.6 - 0.22 * t; } // 분홍
      else { const t = Math.min(1, (rr - 0.24) / 0.5); r = 1.0 - 0.2 * t; gg = 0.3 - 0.14 * t; b = 0.38 - 0.1 * t; }      // Hα 붉은빛
      if (bar < 0.03) { const k = 1 - bar / 0.03; r += (1.0 - r) * k; gg += (0.72 - gg) * k * 0.8; b += (0.4 - b) * k * 0.8; }
      const n2 = T.fbm(x * 3.1 + 40.0, y * 3.1 + 17.0, 4);
      const far = Math.hypot(x, y);
      if (far > 0.5 && n2 > 0.5) { const k = Math.min(1, (n2 - 0.5) * 5) * Math.min(1, (far - 0.5) * 4); r += (0.42 - r) * k; gg += (0.48 - gg) * k; b += (1.0 - b) * k; } // 먼지에 반사된 푸른빛
      out[0] = r; out[1] = gg; out[2] = b;
    };

    const big = this._czBuf(), fine = this._czBuf(), col = [0, 0, 0];
    let nBig = 0, nFine = 0, guard = 0;
    while ((nBig < 2600 || nFine < 6500) && guard++ < 400000) {
      const x = (rnd() * 2 - 1) * 0.97, y = (rnd() * 2 - 1) * 0.97;
      if (x * x + y * y > 0.92) continue;
      const thr = rnd() * 2.6, d0 = dens(x, y);
      if (thr > d0 * 1.8) continue;          // 싼 계산으로 먼저 걸러 낸다
      if (thr > d0 * fila(x, y)) continue;
      colorAt(x, y, col);
      const zw = wall(x, y);
      if (nBig < 2600 && rnd() < 0.3) {
        const z = zw - Math.abs(G()) * 0.1 + G() * 0.03;
        if (x * x + y * y + z * z > 0.96) continue;
        big.add(x, y, z, col[0], col[1], col[2], 0.034, 0.1 + rnd() * 0.12, 2);
        nBig++;
      } else if (nFine < 6500) {
        const z = zw - Math.abs(G()) * 0.06 + G() * 0.02;
        if (x * x + y * y + z * z > 0.96) continue;
        const br = 0.7 + rnd() * 0.5;
        fine.add(x, y, z, col[0] * br, col[1] * br, col[2] * br, 0.11, 0.022 + rnd() * 0.03, 1.5);
        nFine++;
      }
    }
    this._czPoints('nebGasBig', g, big, { alphaIndex: 1 });
    this._czPoints('nebGasFine', g, fine, { alphaIndex: 2 });

    // 어두운 먼지: 물고기 입, 북쪽 분자 구름 가장자리, 가느다란 띠
    const dust = this._czBuf();
    let nd = 0; guard = 0;
    while (nd < 700 && guard++ < 200000) {
      const x = (rnd() * 2 - 1) * 0.9, y = (rnd() * 2 - 1) * 0.9;
      if (y < 0.2) continue;
      const m = mouth(x, y);
      const north = y > 0.62 ? Math.min(1, (y - 0.62) / 0.12) * (0.5 + T.fbm(x * 6, y * 6 + 9, 3)) * 0.6 : 0;
      const w = Math.max(m * 1.4, north);
      if (rnd() > w) continue;
      if (x * x + y * y > 0.85) continue;
      const z = wall(x, y) - 0.12 - rnd() * 0.12;
      dust.add(x, y, z, 0.008, 0.014, 0.032, 0.42, 0.06 + rnd() * 0.06, 2);
      nd++;
    }
    this._czPoints('nebDust', g, dust, { blend: 'alpha', alphaIndex: 3 });

    // 별: 트라페지움 네 별(θ¹ Ori A~D) + 오리온 성운 성단(대부분 붉은 저질량 어린 별)
    const stars = this._czBuf();
    const zc = wall(TX, TY) - 0.13;
    const trap = [[-0.013, 0.004, 0.9], [-0.005, 0.012, 0.8], [0.004, -0.007, 1.0], [0.014, 0.006, 0.85]];
    trap.forEach((s) => {
      stars.add(TX + s[0], TY + s[1], zc, 0.8, 0.9, 1.0, 0.09 * s[2], 0.07, 6);
      stars.add(TX + s[0], TY + s[1], zc, 0.9, 0.95, 1.0, 1.0, 0.013 * s[2], 3.2);
    });
    // θ² Ori A (막대 남동쪽), NU Ori (M43 을 밝히는 별), 그 밖의 밝은 별
    [[TX - 0.115, TY - 0.06, zc, 1], [-0.075, 0.56, wall(-0.075, 0.56) - 0.06, 0.9], [0.18, -0.52, -0.1, 0.8], [-0.3, -0.25, -0.05, 0.6]].forEach((s) => {
      stars.add(s[0], s[1], s[2], 0.8, 0.88, 1.0, 0.09 * s[3], 0.06, 5);
      stars.add(s[0], s[1], s[2], 0.92, 0.96, 1.0, 1.0, 0.011, 2.8);
    });
    for (let i = 0; i < 750; i++) {
      const u = 0.02 + rnd() * 0.93;
      const r = 0.12 / Math.sqrt(Math.pow(u, -2 / 3) - 1);
      if (r > 0.8) continue;
      const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * Math.PI * 2;
      const x = TX + r * st * Math.cos(ph), y = TY + r * ct, z = zc + r * st * Math.sin(ph) * 0.7;
      if (x * x + y * y + z * z > 0.94) continue;
      const k = rnd();
      if (k < 0.68) stars.add(x, y, z, 1.0, 0.66, 0.42, 0.6, 0.0065, 1.5);
      else if (k < 0.93) stars.add(x, y, z, 1.0, 0.93, 0.78, 0.65, 0.0075, 1.7);
      else stars.add(x, y, z, 0.78, 0.88, 1.0, 1.0, 0.0105, 2.3);
    }
    this._czPoints('nebStars', g, stars, { alphaIndex: 4 });
    this._czLabel(g, '트라페지움 성단', TX + 0.2, TY + 0.07, zc - 0.05, 0.032, '#e0f2fe');
    this._czLabel(g, 'M43', -0.075, 0.69, 0.0, 0.032, '#fecdd3');

    // 뒤쪽은 어두운 분자 구름에 가려 있으므로 한 바퀴 돌리지 않고 좌우로 천천히 흔든다
    this.addTicker(root, (dt, t) => {
      g.rotation.y = 0.5 * Math.sin(t * 0.16);
      g.rotation.x = 0.12 * Math.sin(t * 0.11 + 1.0);
    });
  },

  // =========================================================================
  // 29~30. 나선은하 공용 생성기
  // =========================================================================
  _czGalaxy(root, cfg) {
    const rnd = this._czRng(cfg.seed), T = this.tex;
    const G = () => this._czGauss(rnd);
    const tilt = this._czNode('galTilt', root);
    tilt.rotation.x = cfg.tiltX; tilt.rotation.z = cfg.tiltZ;
    const spin = this._czNode('galSpin', tilt);
    this.animatedNodes.push({ node: spin, rotY: cfg.spin });

    const stars = this._czBuf(), dust = this._czBuf(), halo = this._czBuf();
    const sech = (hz) => { const u = 0.015 + rnd() * 0.97; return hz * 0.5 * Math.log(u / (1 - u)); };
    const warp = (r, th) => (r > cfg.warpR ? cfg.warpA * Math.pow((r - cfg.warpR) / (1 - cfg.warpR), 2) * Math.sin(th - cfg.warpTh) : 0);
    const B = cfg.bright || 1;

    // ① 늙은 별 원반 (지수 원반)
    for (let i = 0; i < cfg.nDisc; i++) {
      const r = -cfg.hDisc * (Math.log(1 - rnd() * 0.999) + Math.log(1 - rnd() * 0.999));
      if (r > 1.0 || r < 0.02) continue;
      const th = rnd() * Math.PI * 2;
      const y = sech(rnd() < 0.12 ? 0.04 : 0.014) + warp(r, th);
      const edge = r > 0.9 ? (1.0 - r) / 0.1 : 1;
      stars.add(r * Math.cos(th), y, r * Math.sin(th), 1.0, 0.88, 0.7, 0.2 * B * edge, 0.011, 1.2);
    }
    // ② 팽대부 + 막대 (늙고 노란 별)
    for (let i = 0; i < cfg.nBulge; i++) {
      const u = 0.01 + rnd() * 0.95;
      const r = cfg.bulgeA / Math.sqrt(Math.pow(u, -2 / 3) - 1);
      if (r > cfg.bulgeA * 5) continue;
      const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * Math.PI * 2;
      stars.add(r * st * Math.cos(ph), r * ct * cfg.bulgeFlat, r * st * Math.sin(ph), 1.0, 0.8, 0.5, 0.13 * B, 0.012, 1.2);
    }
    if (cfg.bar) {
      const cb = Math.cos(cfg.bar.angle), sb = Math.sin(cfg.bar.angle);
      for (let i = 0; i < cfg.bar.n; i++) {
        let a = G() * cfg.bar.half * 0.48;
        if (Math.abs(a) > cfg.bar.half * 1.05) continue;
        const taper = 1 - 0.45 * Math.abs(a) / cfg.bar.half;
        const b = G() * cfg.bar.wid * taper, y = G() * cfg.bar.hgt * (1 - 0.3 * Math.exp(-a * a / 0.004)) * taper; // 땅콩(상자)꼴
        stars.add(a * cb - b * sb, y, a * sb + b * cb, 1.0, 0.8, 0.52, 0.14 * B, 0.012, 1.2);
      }
    }
    stars.add(0, 0, 0, 1.0, 0.9, 0.7, 0.35, 0.05, 3);

    // ③ 나선팔: 로그 나선 r = r0·exp(k(θ-θ0)). 젊고 푸른 별 + 분홍 H II 영역 + 안쪽 가장자리의 먼지 띠
    const armR = (arm, r) => arm.th0 + Math.log(r / arm.r0) / arm.k;
    cfg.arms.forEach((arm, ai) => {
      const hA = arm.h || 0.5;
      const ea = Math.exp(-arm.rs / hA), eb = Math.exp(-arm.re / hA);
      let made = 0, guard = 0;
      while (made < arm.n && guard++ < arm.n * 6) {
        const r0 = -hA * Math.log(ea - rnd() * (ea - eb));
        const th0 = armR(arm, r0);
        const patch = T.fbm(th0 * 2.6 + ai * 13.7, r0 * 9 + ai * 3.1, 4);
        if (patch < 0.5 && rnd() < (0.5 - patch) * 4.5) continue;
        const wdt = arm.w * (0.6 + 0.9 * r0);
        const kind = rnd();
        const sp = kind < 0.72 ? (rnd() < 0.35 ? 2.2 : 1) : 0.45; // 밝은 젊은 별일수록 팔 등줄기에 모인다
        const r = r0 + G() * wdt * sp, th = th0 + G() * 0.035;
        if (r < 0.03 || r > 1.03) continue;
        const fadeEnd = Math.min(1, (arm.re - r0) / 0.12 + 0.15) * Math.min(1, (r0 - arm.rs) / 0.03 + 0.4);
        const y = sech(0.0065) + warp(r, th);
        const x = r * Math.cos(th), z = r * Math.sin(th);
        if (kind < 0.72) {
          const m = rnd();
          stars.add(x, y, z, 0.62 + 0.3 * m, 0.78 + 0.14 * m, 1.0, 0.42 * B * fadeEnd, 0.0085 + rnd() * 0.005, 1.25);
        } else if (kind < 0.93) {
          stars.add(x, y, z, 0.55, 0.72, 1.0, 0.75 * B * fadeEnd, 0.011 + rnd() * 0.006, 1.5); // OB 성협
        } else {
          stars.add(x, y, z, 1.0, 0.36, 0.56, 0.8 * B * fadeEnd, 0.013 + rnd() * 0.009, 1.7); // H II 영역
        }
        made++;
      }
      const nDust = Math.round(arm.n * cfg.dustFrac);
      for (let i = 0; i < nDust; i++) {
        const r0 = -hA * Math.log(ea - rnd() * (ea - eb));
        if (r0 > 0.92) continue;
        const th = armR(arm, r0) + G() * 0.03;
        const r = r0 * (1 - 0.05) - Math.abs(G()) * arm.w * 0.35;
        dust.add(r * Math.cos(th), sech(0.003) + warp(r, th), r * Math.sin(th), 0.012, 0.014, 0.028, cfg.dustA, 0.03 + rnd() * 0.02, 1.5);
      }
    });
    // ④ 고리 (안드로메다의 별 탄생 고리)
    (cfg.rings || []).forEach((ring, ri) => {
      let made = 0, guard = 0;
      while (made < ring.n && guard++ < ring.n * 6) {
        const th = rnd() * Math.PI * 2;
        const patch = T.fbm(th * 3.4 + ri * 7.7, ri * 5.3, 4);
        if (patch < 0.5 && rnd() < (0.5 - patch) * 5) continue;
        const r = ring.r * (1 + ring.oval * Math.cos(2 * (th - 0.6))) + G() * ring.sig;
        const x = r * Math.cos(th) + ring.off[0], z = r * Math.sin(th) + ring.off[1];
        const y = sech(0.0065) + warp(r, th);
        const kind = rnd();
        if (kind < 0.7) stars.add(x, y, z, 0.66, 0.8, 1.0, 0.45 * B, 0.009 + rnd() * 0.005, 1.25);
        else if (kind < 0.9) stars.add(x, y, z, 0.55, 0.72, 1.0, 0.75 * B, 0.011 + rnd() * 0.006, 1.5);
        else stars.add(x, y, z, 1.0, 0.36, 0.56, 0.8 * B, 0.013 + rnd() * 0.008, 1.7);
        made++;
      }
      const nDust = Math.round(ring.n * cfg.dustFrac * 1.3);
      for (let i = 0; i < nDust; i++) {
        const th = rnd() * Math.PI * 2;
        const r = (ring.r - ring.sig * 1.3) * (1 + ring.oval * Math.cos(2 * (th - 0.6))) + G() * ring.sig * 0.5;
        dust.add(r * Math.cos(th) + ring.off[0], sech(0.003), r * Math.sin(th) + ring.off[1], 0.012, 0.014, 0.028, cfg.dustA, 0.03 + rnd() * 0.02, 1.5);
      }
    });
    // 막대 앞쪽 가장자리의 먼지 띠
    if (cfg.bar) {
      const cb = Math.cos(cfg.bar.angle), sb = Math.sin(cfg.bar.angle);
      for (let i = 0; i < 260; i++) {
        const s = i % 2 ? 1 : -1;
        const a = s * (0.04 + rnd() * (cfg.bar.half - 0.03));
        const b = -s * (cfg.bar.wid * 0.55) * (1 - 0.5 * Math.abs(a) / cfg.bar.half) + G() * 0.006;
        dust.add(a * cb - b * sb, G() * 0.003, a * sb + b * cb, 0.012, 0.014, 0.028, cfg.dustA * 0.8, 0.028, 1.5);
      }
    }

    // ⑤ 별 헤일로 + 구상성단 (원반과 함께 돌지 않는다)
    for (let i = 0; i < cfg.nHalo; i++) {
      const r = 0.06 * Math.pow(1 - rnd() * (1 - Math.pow(0.06 / 1.0, 1.5)), -1 / 1.5) * 1.0;
      if (r > 1.0) continue;
      const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * Math.PI * 2;
      halo.add(r * st * Math.cos(ph), r * ct * 0.8, r * st * Math.sin(ph), 1.0, 0.9, 0.78, 0.3, 0.006, 1.1);
    }
    for (let i = 0; i < cfg.nGC; i++) {
      const u = 0.02 + rnd() * 0.9;
      const r = cfg.gcA / Math.sqrt(Math.pow(u, -2 / 3) - 1);
      if (r > 0.98) continue;
      const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * Math.PI * 2;
      halo.add(r * st * Math.cos(ph), r * ct * 0.85, r * st * Math.sin(ph), 1.0, 0.88, 0.62, 0.95, 0.011, 2.1);
    }
    // ⑥ 위성 은하
    (cfg.sats || []).forEach((s) => {
      for (let i = 0; i < s.n; i++) {
        const u = 0.02 + rnd() * 0.9;
        const r = 0.45 / Math.sqrt(Math.pow(u, -2 / 3) - 1);
        if (r > 2.2) continue;
        const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * Math.PI * 2;
        let x = r * st * Math.cos(ph) * s.rad[0], y = r * ct * s.rad[1], z = r * st * Math.sin(ph) * s.rad[2];
        const c = Math.cos(s.rot), sn = Math.sin(s.rot);
        halo.add(s.pos[0] + x * c - z * sn, s.pos[1] + y, s.pos[2] + x * sn + z * c, 1.0, 0.84, 0.6, s.alpha, s.size, 1.2);
      }
      this._czLabel(tilt, s.name, s.pos[0], s.pos[1] + s.rad[1] * 1.6 + 0.045, s.pos[2], 0.03, '#fde68a');
    });

    this._czPoints('galStars', spin, stars, { alphaIndex: 1 });
    this._czPoints('galDust', spin, dust, { blend: 'alpha', alphaIndex: 2 });
    this._czPoints('galHalo', tilt, halo, { alphaIndex: 3 });
    return { tilt, spin };
  },

  buildGalaxy(root, isAndromeda) {
    if (isAndromeda) {
      // 안드로메다: 반지름 1 = 110,000 광년. 촘촘히 감긴 팔 + 반지름 약 3.3만 광년(10 kpc)의 별 탄생 고리
      const k = Math.tan(8.5 * Math.PI / 180);
      this._czGalaxy(root, {
        seed: 3001, tiltX: -0.42, tiltZ: 0.3, spin: 0.022, bright: 0.9,
        nDisc: 14000, hDisc: 0.165, nBulge: 5200, bulgeA: 0.04, bulgeFlat: 0.72,
        bar: null,
        arms: [
          { r0: 0.11, th0: 0.4, k, rs: 0.11, re: 0.86, n: 5200, w: 0.02, h: 0.42 },
          { r0: 0.11, th0: 0.4 + Math.PI, k, rs: 0.11, re: 0.86, n: 5200, w: 0.02, h: 0.42 }
        ],
        rings: [
          { r: 0.30, sig: 0.017, n: 5600, off: [0.018, -0.012], oval: 0.03 },
          { r: 0.45, sig: 0.022, n: 1900, off: [0.0, 0.0], oval: 0.02 },
          { r: 0.15, sig: 0.012, n: 900, off: [0.012, 0.01], oval: 0.05 }
        ],
        dustFrac: 0.11, dustA: 0.3,
        warpR: 0.62, warpA: 0.05, warpTh: 1.2,
        nHalo: 1500, nGC: 320, gcA: 0.09,
        sats: [
          { name: 'M32', pos: [0.1, 0.05, -0.115], rad: [0.016, 0.014, 0.014], rot: 0, n: 420, alpha: 0.4, size: 0.008 },
          { name: 'M110', pos: [-0.17, 0.07, 0.19], rad: [0.045, 0.024, 0.026], rot: 0.8, n: 620, alpha: 0.3, size: 0.009 }
        ]
      });
      return;
    }
    // 우리은하: 반지름 1 = 52,850 광년. 태양은 중심에서 26,000 광년(0.49).
    const k = Math.tan(12.5 * Math.PI / 180);
    const thS = -1.25;                 // 태양의 방위각 (기본 카메라에서 앞쪽에 오도록)
    const q = Math.exp(k * Math.PI / 2); // 이웃한 팔 사이의 반지름 비 (네 팔, 90° 간격) ≈ 1.416
    const barAng = thS - 0.5;          // 막대의 가까운 끝은 태양-중심 선에서 약 28° 앞쪽(은경 +쪽)
    const built = this._czGalaxy(root, {
      seed: 2901, tiltX: -0.78, tiltZ: 0.12, spin: 0.03, bright: 1,
      nDisc: 14000, hDisc: 0.2, nBulge: 2400, bulgeA: 0.035, bulgeFlat: 0.7,
      bar: { angle: barAng, half: 0.262, wid: 0.045, hgt: 0.032, n: 4600 },
      arms: [
        // 태양 방위각에서의 반지름: 방패–센타우루스 0.30, 궁수 0.425, 페르세우스 0.60, 바깥(직각자–백조) 0.85
        { r0: 0.30, th0: thS, k, rs: 0.262, re: 1.0, n: 4700, w: 0.03, h: 0.55 },            // 방패–센타우루스 (주요 팔)
        { r0: 0.30 * q, th0: thS, k, rs: 0.25, re: 0.98, n: 2600, w: 0.024, h: 0.5 },         // 궁수–용골 (작은 팔)
        { r0: 0.30 * q * q, th0: thS, k, rs: 0.262, re: 1.0, n: 4700, w: 0.03, h: 0.55 },     // 페르세우스 (주요 팔)
        { r0: 0.30 * q * q * q, th0: thS, k, rs: 0.25, re: 0.98, n: 2600, w: 0.024, h: 0.5 }, // 직각자–바깥 팔 (작은 팔)
        { r0: 0.497, th0: thS, k: k * 1.15, rs: 0.455, re: 0.55, n: 520, w: 0.012, h: 0.5 }   // 오리온 가지 (태양이 있는 곳)
      ],
      rings: [],
      dustFrac: 0.14, dustA: 0.32,
      warpR: 0.6, warpA: 0.045, warpTh: 0.6,
      nHalo: 1300, nGC: 160, gcA: 0.085,
      sats: []
    });
    // 태양의 위치 (오리온 가지 안쪽 가장자리)
    const sx = 0.49 * Math.cos(thS), sz = 0.49 * Math.sin(thS);
    const mk = this._czBuf();
    mk.add(sx, 0, sz, 1.0, 0.95, 0.6, 1.0, 0.012, 3.5);
    this._czPoints('galSun', built.spin, mk, { alphaIndex: 6 });
    this._czRing(built.spin, sx, 0, sz, 0.07, '#fde047');
    this._czLabel(built.spin, '태양계', sx, 0.085, sz, 0.036, '#fde68a');
    const lab = (txt, r, dth, yy) => this._czLabel(built.spin, txt, r * Math.cos(thS + dth), yy, r * Math.sin(thS + dth), 0.028, '#bfdbfe');
    lab('페르세우스 팔', 0.60 * Math.exp(k * 0.75), 0.75, 0.05);
    lab('방패–센타우루스 팔', 0.30 * Math.exp(k * 1.9), 1.9, 0.05);
    lab('궁수 팔', 0.425 * Math.exp(k * -0.9), -0.9, 0.05);
    this._czLabel(built.spin, '막대', 0.17 * Math.cos(barAng + Math.PI), 0.09, 0.17 * Math.sin(barAng + Math.PI), 0.028, '#fed7aa');
  },

  // =========================================================================
  // 31. 국부 은하군 — 반지름 1 = 500만 광년 (1,533 kpc). 실제 은하 좌표(은경·은위·거리) 사용
  // =========================================================================
  buildLocalGroup(root) {
    const rnd = this._czRng(3101);
    const G = () => this._czGauss(rnd);
    const tilt = this._czNode('lgTilt', root);
    tilt.rotation.x = -0.25;
    const spin = this._czNode('lgSpin', tilt);
    this.animatedNodes.push({ node: spin, rotY: 0.035 });
    const D = Math.PI / 180, U = 1533.0;
    const gc = (l, b, d) => { const cb = Math.cos(b * D); return [d * cb * Math.cos(l * D) - 8.2, d * cb * Math.sin(l * D), d * Math.sin(b * D)]; };
    const M31 = gc(121.17, -21.57, 780);
    const mid = [M31[0] / 2, M31[1] / 2, M31[2] / 2];
    const len = Math.hypot(M31[0], M31[1], M31[2]);
    const e1 = [M31[0] / len, M31[1] / len, M31[2] / len];
    let e2 = [-e1[2] * e1[0], -e1[2] * e1[1], 1 - e1[2] * e1[2]];
    const l2 = Math.hypot(e2[0], e2[1], e2[2]); e2 = [e2[0] / l2, e2[1] / l2, e2[2] / l2];
    const e3 = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const dir = (v) => [v[0] * e1[0] + v[1] * e1[1] + v[2] * e1[2], v[0] * e2[0] + v[1] * e2[1] + v[2] * e2[2], -(v[0] * e3[0] + v[1] * e3[1] + v[2] * e3[2])];
    const mdl = (p) => dir([(p[0] - mid[0]) / U, (p[1] - mid[1]) / U, (p[2] - mid[2]) / U]);

    const buf = this._czBuf();
    const disc = (c, nrm, rad, n, bright) => {
      // nrm 에 수직인 두 축
      const nl = Math.hypot(nrm[0], nrm[1], nrm[2]); const nn = [nrm[0] / nl, nrm[1] / nl, nrm[2] / nl];
      let a = Math.abs(nn[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let p = [a[1] * nn[2] - a[2] * nn[1], a[2] * nn[0] - a[0] * nn[2], a[0] * nn[1] - a[1] * nn[0]];
      const pl = Math.hypot(p[0], p[1], p[2]); p = [p[0] / pl, p[1] / pl, p[2] / pl];
      const qv = [nn[1] * p[2] - nn[2] * p[1], nn[2] * p[0] - nn[0] * p[2], nn[0] * p[1] - nn[1] * p[0]];
      for (let i = 0; i < n; i++) {
        const core = i < n * 0.3;
        const r = core ? Math.abs(G()) * rad * 0.14 : rad * Math.min(1, -0.3 * Math.log(1 - rnd() * 0.96));
        const th = core ? rnd() * 6.283 : (i % 2) * Math.PI + 4.2 * Math.log(1 + (r / rad) * 4) + G() * 0.3;
        const hgt = G() * rad * (core ? 0.08 : 0.02);
        const x = c[0] + (p[0] * Math.cos(th) + qv[0] * Math.sin(th)) * r + nn[0] * hgt;
        const y = c[1] + (p[1] * Math.cos(th) + qv[1] * Math.sin(th)) * r + nn[1] * hgt;
        const z = c[2] + (p[2] * Math.cos(th) + qv[2] * Math.sin(th)) * r + nn[2] * hgt;
        if (core) buf.add(x, y, z, 1.0, 0.86, 0.6, 0.5 * bright, rad * 0.22, 1.2);
        else buf.add(x, y, z, 0.68, 0.82, 1.0, 0.5 * bright, rad * 0.16, 1.2);
      }
    };
    const pMW = mdl([0, 0, 0]), pM31 = mdl(M31), pM33 = mdl(gc(133.61, -31.33, 850));
    const nMW = dir([0, 0, 1]);
    const c77 = Math.cos(77 * D), s77 = Math.sin(77 * D);
    const nM31 = [-c77, s77 * 0.82, -s77 * 0.57];
    // 두 거대 은하의 암흑 물질 헤일로(비리얼 반지름 약 80만 광년)를 옅은 빛으로 표시
    buf.add(pMW[0], pMW[1], pMW[2], 0.35, 0.5, 1.0, 0.2, 0.42, 8);
    buf.add(pM31[0], pM31[1], pM31[2], 0.6, 0.45, 1.0, 0.2, 0.48, 8);
    buf.add(pMW[0], pMW[1], pMW[2], 0.8, 0.88, 1.0, 0.4, 0.035, 5);
    buf.add(pM31[0], pM31[1], pM31[2], 0.9, 0.85, 1.0, 0.4, 0.06, 6);
    buf.add(pM33[0], pM33[1], pM33[2], 0.7, 0.85, 1.0, 0.3, 0.025, 4);
    disc(pMW, nMW, 0.0106, 520, 1);                 // 우리은하: 지름 10.6만 광년
    disc(pM31, nM31, 0.022, 900, 1);                // 안드로메다: 지름 22만 광년
    disc(pM33, [0.3, 0.8, -0.5], 0.006, 260, 0.9);  // 삼각형자리 은하: 지름 약 6만 광년
    // 대·소마젤란 은하 (불규칙 은하)
    const blob = (p, rad, n, r, g, b) => { for (let i = 0; i < n; i++) buf.add(p[0] + G() * rad, p[1] + G() * rad * 0.6, p[2] + G() * rad, r, g, b, 0.55, rad * 0.5, 1.2); };
    const pLMC = mdl(gc(280.47, -32.89, 50)), pSMC = mdl(gc(302.8, -44.3, 62));
    blob(pLMC, 0.0016, 70, 0.75, 0.85, 1.0);
    blob(pSMC, 0.001, 40, 0.75, 0.85, 1.0);
    buf.add(pLMC[0], pLMC[1], pLMC[2], 0.8, 0.9, 1.0, 0.9, 0.005, 2.6);
    buf.add(pSMC[0], pSMC[1], pSMC[2], 0.8, 0.9, 1.0, 0.9, 0.004, 2.2);

    // 왜소은하 (은경, 은위, 거리 kpc, 종류 0=구형(붉은 늙은 별) 1=불규칙(푸름), 밝기)
    const dwarfs = [
      [5.6, -14.1, 26, 0, 1], [105.0, 44.8, 76, 0, 0.7], [86.4, 34.7, 76, 0, 0.7], [287.5, -83.2, 86, 0, 0.8],
      [243.5, 42.3, 86, 0, 0.7], [260.1, -22.2, 106, 0, 0.7], [237.1, -65.7, 147, 0, 1], [220.2, 67.2, 233, 0, 0.7],
      [226.0, 49.1, 254, 0, 0.9], [74.3, 79.8, 218, 0, 0.6], [25.3, -18.4, 480, 1, 1.1], [119.0, -3.3, 794, 1, 1.1],
      [129.7, -60.6, 755, 1, 1.1], [75.9, -73.6, 933, 1, 1], [196.9, 52.4, 798, 1, 0.8], [272.2, -68.9, 415, 1, 0.7],
      [322.9, -47.4, 887, 0, 0.7], [101.5, -72.9, 755, 0, 0.7], [94.8, -43.6, 920, 1, 0.8], [34.0, -31.3, 1000, 1, 0.7],
      [21.1, -16.3, 1067, 1, 0.7], [121.15, -21.98, 805, 0, 1.3], [120.72, -21.14, 824, 0, 1.3], [119.8, -14.25, 690, 0, 1.1],
      [120.8, -14.5, 617, 0, 1.1], [121.7, -24.8, 745, 0, 0.7], [128.9, -29.2, 652, 0, 0.7], [119.4, -26.3, 748, 0, 0.7],
      [126.2, -15.1, 773, 0, 0.6], [106.0, -36.3, 783, 0, 0.7], [109.5, -10.0, 762, 0, 0.7], [126.8, -40.9, 769, 1, 0.6],
      [262.1, 23.1, 1300, 1, 1], [246.2, 39.9, 1320, 1, 0.9], [233.2, 43.8, 1360, 1, 0.9], [263.1, 22.3, 1350, 1, 0.6]
    ];
    const addDwarf = (p, kind, br) => {
      if (kind === 0) buf.add(p[0], p[1], p[2], 1.0, 0.78, 0.5, 1.0, 0.014 * br, 2.6 + 1.6 * br);
      else buf.add(p[0], p[1], p[2], 0.6, 0.82, 1.0, 1.0, 0.014 * br, 2.6 + 1.6 * br);
    };
    dwarfs.forEach((d) => addDwarf(mdl(gc(d[0], d[1], d[2])), d[3], d[4]));
    // 이름 없는 초희미 왜소은하들: 두 거대 은하 둘레에 통계적으로 흩뿌림
    const around = (c, n, a, max) => {
      let made = 0;
      while (made < n) {
        const u = 0.03 + rnd() * 0.9, r = a / Math.sqrt(Math.pow(u, -2 / 3) - 1);
        if (r > max || r < 0.012) continue;
        const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * 6.283;
        addDwarf([c[0] + r * st * Math.cos(ph), c[1] + r * ct, c[2] + r * st * Math.sin(ph)], 0, 0.45 + rnd() * 0.2);
        made++;
      }
    };
    around(pMW, 26, 0.06, 0.19);
    around(pM31, 22, 0.075, 0.22);
    this._czPoints('lgPoints', spin, buf);

    // 두 은하 사이 거리
    const ln = [], lc = [];
    for (let i = 0; i < 24; i++) {
      const a = (i + 0.15) / 24, b = (i + 0.7) / 24;
      ln.push([new BABYLON.Vector3(pMW[0] + (pM31[0] - pMW[0]) * a, pMW[1] + (pM31[1] - pMW[1]) * a, pMW[2] + (pM31[2] - pMW[2]) * a),
        new BABYLON.Vector3(pMW[0] + (pM31[0] - pMW[0]) * b, pMW[1] + (pM31[1] - pMW[1]) * b, pMW[2] + (pM31[2] - pMW[2]) * b)]);
      lc.push([new BABYLON.Color4(0.75, 0.8, 1, 0.45), new BABYLON.Color4(0.75, 0.8, 1, 0.45)]);
    }
    this._czLines('lgDist', spin, ln, lc);
    this._czLabel(spin, '약 250만 광년', 0, 0.05, 0, 0.028, '#cbd5e1');
    this._czLabel(spin, '우리은하 · 마젤란 은하', pMW[0], pMW[1] - 0.11, pMW[2], 0.034, '#bae6fd');
    this._czLabel(spin, '안드로메다 은하 (M31)', pM31[0], pM31[1] + 0.12, pM31[2], 0.034, '#e9d5ff');
    this._czLabel(spin, '삼각형자리 은하 (M33)', pM33[0], pM33[1] - 0.075, pM33[2], 0.028, '#c7d2fe');
    const nm = (txt, l, b, d) => { const p = mdl(gc(l, b, d)); this._czLabel(spin, txt, p[0], p[1] + 0.05, p[2], 0.026, '#a8b5c8'); };
    nm('NGC 6822', 25.3, -18.4, 480); nm('IC 1613', 129.7, -60.6, 755); nm('WLM', 75.9, -73.6, 933); nm('레오 A', 196.9, 52.4, 798); nm('NGC 3109', 262.1, 23.1, 1300);
  },

  // =========================================================================
  // 32. 처녀자리 초은하단 — 반지름 1 = 5,500만 광년 (16.86 Mpc). 초은하 좌표(SGX,SGY,SGZ) 사용
  // =========================================================================
  buildSupercluster(root) {
    const rnd = this._czRng(3201);
    const G = () => this._czGauss(rnd);
    const tilt = this._czNode('vsTilt', root);
    tilt.rotation.x = -0.4;
    const spin = this._czNode('vsSpin', tilt);
    spin.rotation.y = 2.2;
    this.animatedNodes.push({ node: spin, rotY: 0.03 });
    const C = [-2.5, 13.0, -1.0], U = 16.86;
    const mdl = (X, Y, Z) => [(X - C[0]) / U, (Z - C[2]) / U, (Y - C[1]) / U]; // 초은하 평면이 수평
    const V = [-3.7, 16.1, -0.7];
    const buf = this._czBuf();
    const gal = (X, Y, Z, eFrac, bright) => {
      const p = mdl(X, Y, Z);
      if (p[0] * p[0] + p[1] * p[1] + p[2] * p[2] > 0.99) return;
      const b = (0.6 + rnd() * 0.5) * (bright || 1);
      if (rnd() < eFrac) buf.add(p[0], p[1], p[2], 1.0, 0.8, 0.5, 0.6 * b, 0.0085, 1.5);   // 타원·렌즈형 (은하단 중심에 많다)
      else buf.add(p[0], p[1], p[2], 0.66, 0.82, 1.0, 0.7 * b, 0.0085, 1.5);                  // 나선·불규칙
    };
    // 덩어리: [SGX, SGY, SGZ, 개수, 퍼짐(Mpc), 처녀자리 쪽으로 늘어난 정도, 타원은하 비율]
    const clump = (c, n, sig, stretch, eFrac) => {
      let dx = V[0] - c[0], dy = V[1] - c[1], dz = V[2] - c[2];
      const dl = Math.hypot(dx, dy, dz) || 1; dx /= dl; dy /= dl; dz /= dl;
      for (let i = 0; i < n; i++) {
        const u = 0.03 + rnd() * 0.92, r = sig * 0.75 / Math.sqrt(Math.pow(u, -2 / 3) - 1);
        if (r > sig * 4) continue;
        const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * 6.283;
        let x = r * st * Math.cos(ph), y = r * st * Math.sin(ph), z = r * ct * 0.7;
        const al = (x * dx + y * dy + z * dz) * (stretch - 1);
        x += dx * al; y += dy * al; z += dz * al;
        gal(c[0] + x, c[1] + y, c[2] + z, eFrac * Math.exp(-r / sig), 1);
      }
    };
    const strand = (a, b, n, sig, eFrac) => {
      for (let i = 0; i < n; i++) {
        const t = rnd();
        gal(a[0] + (b[0] - a[0]) * t + G() * sig, a[1] + (b[1] - a[1]) * t + G() * sig, a[2] + (b[2] - a[2]) * t + G() * sig * 0.6, eFrac, 1);
      }
    };
    clump(V, 1000, 1.5, 1, 0.75);                       // 처녀자리 은하단 (M87 중심)
    clump([-4.3, 16.3, -1.9], 300, 0.7, 1, 0.6);         // M49 부분 은하단
    strand([-4.5, 15.5, -1.5], [-8.5, 13.5, -4.0], 380, 0.9, 0.2);   // 처녀자리 남쪽 연장 (처녀 II 구름)
    strand([-4.5, 17.0, 0.5], [-13.5, 20.0, 6.5], 300, 1.1, 0.2);    // 처녀 III 구름
    clump([-14.0, 20.0, 7.0], 120, 0.8, 1, 0.5);         // NGC 5846 은하군
    clump([7.3, 16.4, 0.9], 400, 1.6, 1.7, 0.08);        // 큰곰자리 은하단
    clump([0.5, 15.0, 0.5], 170, 1.0, 1.5, 0.2);         // 머리털자리 I 은하군
    strand([0.8, 3.5, 0.3], [5.0, 12.5, 0.8], 300, 0.85, 0.05);      // 사냥개자리 구름 (M94, M106)
    clump([2.8, 5.7, 2.7], 50, 0.5, 1, 0.05);            // M101 은하군
    clump([2.4, 7.3, 2.3], 50, 0.5, 1, 0.05);            // M51 은하군
    clump([-0.6, 9.6, -4.8], 140, 0.8, 1.4, 0.3);        // 사자자리 I 은하군 (M96, M66)
    clump([0.0, 20.0, -8.0], 270, 2.0, 1.8, 0.15);       // 사자자리 II 구름
    clump([-9.0, 18.0, -12.0], 170, 1.8, 1.6, 0.15);     // 컵자리 구름
    clump([2.7, 2.4, 0.04], 45, 0.35, 1, 0.05);          // M81 은하군
    clump([3.2, 0.6, 0.0], 35, 0.4, 1, 0.05);            // IC 342 / 마페이 은하군
    clump([-3.6, 1.3, -0.35], 60, 0.5, 1, 0.15);         // 센타우루스 A / M83 은하군
    clump([0.1, -3.5, -0.3], 35, 0.5, 1, 0.0);           // 조각가자리 은하군
    clump([0, 0, 0], 40, 0.35, 1, 0.05);                 // 국부 은하군
    // 초은하 평면에 납작하게 깔린 은하들 (처녀자리 쪽으로 갈수록 빽빽)
    let made = 0;
    while (made < 1500) {
      const r = -6.5 * Math.log(1 - rnd() * 0.97), th = rnd() * 6.283;
      const X = V[0] + r * Math.cos(th), Y = V[1] + r * Math.sin(th), Z = V[2] + G() * 1.5;
      // 국부 은하군 위쪽(+SGZ)의 국부 보이드는 비워 둔다
      if (Z > 1.2 && Math.hypot(X - 1, Y + 1, Z - 9) < 9.5) continue;
      gal(X, Y, Z, 0.12, 0.8);
      made++;
    }
    // 거대 타원은하 M87, M49, M86
    [[-3.7, 16.1, -0.7], [-4.3, 16.3, -1.9], [-3.5, 16.5, -0.5]].forEach((g3) => {
      const p = mdl(g3[0], g3[1], g3[2]);
      buf.add(p[0], p[1], p[2], 1.0, 0.85, 0.6, 1.0, 0.02, 3.5);
    });
    const pV = mdl(V[0], V[1], V[2]), pL = mdl(0, 0, 0);
    buf.add(pV[0], pV[1], pV[2], 1.0, 0.8, 0.55, 0.08, 0.3, 8);
    buf.add(pL[0], pL[1], pL[2], 0.8, 0.95, 1.0, 1.0, 0.014, 3.5);
    this._czPoints('vsPoints', spin, buf, { cue: 0.35 });

    this._czRing(spin, pL[0], pL[1], pL[2], 0.085, '#fde047');
    this._czLabel(spin, '국부 은하군 (우리)', pL[0], pL[1] + 0.1, pL[2], 0.036, '#fde68a');
    this._czLabel(spin, '처녀자리 은하단', pV[0], pV[1] + 0.2, pV[2], 0.036, '#fed7aa');
    const pU = mdl(7.3, 16.4, 0.9), pLeo = mdl(0, 20, -8), pCV = mdl(2.9, 8, 0.6);
    this._czLabel(spin, '큰곰자리 은하단', pU[0], pU[1] + 0.14, pU[2], 0.028, '#bfdbfe');
    this._czLabel(spin, '사자자리 II 구름', pLeo[0], pLeo[1] - 0.15, pLeo[2], 0.028, '#bfdbfe');
    this._czLabel(spin, '사냥개자리 구름', pCV[0], pCV[1] + 0.1, pCV[2], 0.028, '#bfdbfe');
    const ln = [], lc = [];
    for (let i = 0; i < 20; i++) {
      const a = (i + 0.15) / 20, b = (i + 0.7) / 20;
      ln.push([new BABYLON.Vector3(pL[0] + (pV[0] - pL[0]) * a, pL[1] + (pV[1] - pL[1]) * a, pL[2] + (pV[2] - pL[2]) * a),
        new BABYLON.Vector3(pL[0] + (pV[0] - pL[0]) * b, pL[1] + (pV[1] - pL[1]) * b, pL[2] + (pV[2] - pL[2]) * b)]);
      lc.push([new BABYLON.Color4(1, 0.9, 0.6, 0.4), new BABYLON.Color4(1, 0.9, 0.6, 0.4)]);
    }
    this._czLines('vsDist', spin, ln, lc);
    this._czLabel(spin, '약 5,400만 광년', (pL[0] + pV[0]) / 2, (pL[1] + pV[1]) / 2 - 0.05, (pL[2] + pV[2]) / 2, 0.028, '#cbd5e1');
  },

  // =========================================================================
  // 33. 라니아케아 — 반지름 1 = 2억 6천만 광년 (80 Mpc). 특이 속도 흐름선이 거대 인력체로 모인다
  // =========================================================================
  buildLaniakea(root) {
    const rnd = this._czRng(3301);
    const G = () => this._czGauss(rnd);
    const tilt = this._czNode('lanTilt', root);
    tilt.rotation.x = -0.45;
    const spin = this._czNode('lanSpin', tilt);
    spin.rotation.y = 0.5;
    this.animatedNodes.push({ node: spin, rotY: 0.03 });
    const C = [-47, 7, 3], U = 80;
    const mdl = (X, Y, Z) => [(X - C[0]) / U, (Z - C[2]) / U, (Y - C[1]) / U];
    const GA = mdl(-60, -6, 8), CEN = mdl(-40, 18, -9), HYD = mdl(-30, 26, -30), VIR = mdl(-3.7, 16.1, -0.7);
    const LG = mdl(0, 0, 0), PAV = mdl(-50, -30, 20), ANT = mdl(-24, 22, -25), FOR = mdl(-2, -14, -13);
    // 흐름 모형: '강줄기'(은하 필라멘트)로 모여든 뒤 강줄기를 따라 거대 인력체로 흘러든다 (유역 = 라니아케아)
    const rivers = [
      [[0.97, -0.03, -0.02], [0.75, -0.05, 0.06], VIR, [0.33, -0.1, 0.16], CEN, GA],            // 국부 초은하단 → 센타우루스 → 인력체
      [[0.42, -0.62, 0.38], HYD, [0.17, -0.3, 0.2], CEN],                                        // 바다뱀–공기펌프 → 센타우루스
      [[0.18, 0.4, -0.82], [0.05, 0.3, -0.62], PAV, [-0.1, 0.13, -0.3], GA],                     // 공작–인디언 필라멘트
      [[0.85, -0.3, -0.42], FOR, [0.3, -0.12, -0.3], [0.02, -0.02, -0.24], GA],                  // 화로–에리다누스 가닥
      [[-0.96, 0.08, 0.05], [-0.62, 0.1, -0.02], [-0.38, 0.04, -0.12], GA],                      // 먼 쪽(샤플리 방향) 가장자리에서
      [[-0.62, -0.3, 0.62], [-0.42, -0.14, 0.3], [-0.26, -0.02, 0.02], GA],
      [[-0.3, 0.42, 0.45], [-0.24, 0.26, 0.12], GA],
      [[-0.55, 0.05, -0.75], [-0.38, 0.08, -0.45], GA]
    ];
    const segs = [];
    rivers.forEach((rv) => { for (let i = 0; i + 1 < rv.length; i++) {
      const a = rv[i], b = rv[i + 1], vx = b[0] - a[0], vy = b[1] - a[1], vz = b[2] - a[2], l = Math.hypot(vx, vy, vz);
      segs.push({ a, vx, vy, vz, l2: l * l, tx: vx / l, ty: vy / l, tz: vz / l });
    } });
    const field = (p, out) => {
      let fx = 0, fy = 0, fz = 0;
      for (let i = 0; i < segs.length; i++) {
        const sg = segs[i];
        let t = ((p[0] - sg.a[0]) * sg.vx + (p[1] - sg.a[1]) * sg.vy + (p[2] - sg.a[2]) * sg.vz) / sg.l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const cx = sg.a[0] + sg.vx * t - p[0], cy = sg.a[1] + sg.vy * t - p[1], cz = sg.a[2] + sg.vz * t - p[2];
        const d2 = cx * cx + cy * cy + cz * cz, d = Math.sqrt(d2);
        const w = 1 / Math.pow(d2 + 0.0025, 1.6);
        const pull = 1.5 / (d + 0.05), along = 0.09 / (d + 0.07);
        fx += w * (cx * pull + sg.tx * along); fy += w * (cy * pull + sg.ty * along); fz += w * (cz * pull + sg.tz * along);
      }
      // 거대 인력체 자체의 끌림
      const gx = GA[0] - p[0], gy = GA[1] - p[1], gz = GA[2] - p[2], gd = Math.hypot(gx, gy, gz) + 1e-6;
      const gw = 14 / (gd * gd + 0.01);
      fx += gw * gx / gd; fy += gw * gy / gd; fz += gw * gz / gd;
      const l = Math.hypot(fx, fy, fz) || 1;
      out[0] = fx / l; out[1] = fy / l; out[2] = fz / l;
    };
    const trace = (start) => {
      const pts = [start.slice()], p = start.slice(), f = [0, 0, 0];
      let prev = null;
      for (let s = 0; s < 300; s++) {
        field(p, f);
        if (prev && prev[0] * f[0] + prev[1] * f[1] + prev[2] * f[2] < -0.3) break;
        prev = f.slice();
        const h = 0.011;
        p[0] += f[0] * h; p[1] += f[1] * h; p[2] += f[2] * h;
        pts.push(p.slice());
        if (Math.hypot(p[0] - GA[0], p[1] - GA[1], p[2] - GA[2]) < 0.03) break;
      }
      return pts;
    };
    // 흐름선의 출발점: 라니아케아의 납작한 덩어리 가장자리 쪽 + 알려진 구조 부근
    const seeds = [];
    let guard = 0;
    while (seeds.length < 170 && guard++ < 5000) {
      const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * 6.283;
      const rr = 0.5 + 0.5 * Math.pow(rnd(), 0.6);
      const n = 0.82 + 0.18 * this.tex.fbm(ph * 1.3 + 5, ct * 2 + 9, 3) * 2;
      const p = [0.97 * rr * st * Math.cos(ph) * n, 0.52 * rr * ct * n, 0.82 * rr * st * Math.sin(ph) * n];
      if (Math.hypot(p[0], p[1], p[2]) > 0.985) continue;
      seeds.push(p);
    }
    [VIR, HYD, ANT, PAV, FOR, CEN].forEach((c) => { for (let i = 0; i < 4; i++) seeds.push([c[0] + G() * 0.05, c[1] + G() * 0.04, c[2] + G() * 0.05]); });
    const paths = seeds.map(trace).filter((p) => p.length > 18);
    const lines = [], colors = [];
    paths.forEach((pts) => {
      const n = pts.length, vs = [], cs = [];
      for (let i = 0; i < n; i++) {
        const t = Math.pow(i / (n - 1), 1.4);
        vs.push(new BABYLON.Vector3(pts[i][0], pts[i][1], pts[i][2]));
        cs.push(new BABYLON.Color4(0.32 + 0.68 * t, 0.36 + 0.3 * t, 0.85 - 0.1 * t, 0.16 + 0.55 * t));
      }
      lines.push(vs); colors.push(cs);
    });
    // 우리가 떠내려가는 길
    const ours = trace(LG);
    lines.push(ours.map((p) => new BABYLON.Vector3(p[0], p[1], p[2])));
    colors.push(ours.map(() => new BABYLON.Color4(1.0, 0.92, 0.35, 1.0)));
    this._czLines('lanStreams', spin, lines, colors);

    // 은하: 흐름선을 따라 + 은하단 덩어리
    const buf = this._czBuf();
    for (let i = 0; i < 5200; i++) {
      const pts = paths[Math.floor(rnd() * paths.length)];
      const p = pts[Math.floor(Math.pow(rnd(), 0.8) * pts.length)];
      const s = 0.028;
      const b = 0.55 + rnd() * 0.45;
      buf.add(p[0] + G() * s, p[1] + G() * s * 0.8, p[2] + G() * s, 0.72 * b, 0.8 * b, 1.0 * b, 0.6, 0.0075, 1.4);
    }
    const cl = (c, n, sig, bright) => {
      for (let i = 0; i < n; i++) {
        const u = 0.03 + rnd() * 0.92, r = sig / Math.sqrt(Math.pow(u, -2 / 3) - 1);
        if (r > sig * 5) continue;
        const ct = 2 * rnd() - 1, st = Math.sqrt(1 - ct * ct), ph = rnd() * 6.283;
        buf.add(c[0] + r * st * Math.cos(ph), c[1] + r * ct, c[2] + r * st * Math.sin(ph), 1.0, 0.84, 0.6, 0.7 * bright, 0.008, 1.5);
      }
    };
    cl(GA, 900, 0.035, 1); cl(CEN, 520, 0.03, 1); cl(HYD, 320, 0.025, 1); cl(VIR, 300, 0.022, 1);
    cl(PAV, 380, 0.04, 0.9); cl(ANT, 160, 0.022, 0.9); cl(FOR, 120, 0.02, 0.9);
    buf.add(GA[0], GA[1], GA[2], 1.0, 0.55, 0.75, 0.22, 0.3, 8);
    buf.add(LG[0], LG[1], LG[2], 1.0, 0.95, 0.6, 1.0, 0.014, 3.5);
    this._czPoints('lanGalaxies', spin, buf);

    // 흐름선을 따라 흘러가는 알갱이 (특이 속도의 방향을 보여 준다)
    const NT = 300, tb = this._czBuf(), tr = [];
    for (let i = 0; i < NT; i++) {
      const pi = i < 12 ? -1 : Math.floor(rnd() * paths.length);
      tr.push({ pts: pi < 0 ? ours : paths[pi], s: rnd(), v: 0.05 + rnd() * 0.03 });
      if (pi < 0) tb.add(0, 0, 0, 1.0, 0.95, 0.5, 1.0, 0.012, 2.6);
      else tb.add(0, 0, 0, 1.0, 0.8, 0.95, 0.9, 0.0095, 2.0);
    }
    const tMesh = this._czPoints('lanTracers', spin, tb, { updatable: true });
    const tPos = new Float32Array(NT * 3), tCol = new Float32Array(tb.c), tCol0 = new Float32Array(tb.c);
    this.addTicker(root, (dt) => {
      for (let i = 0; i < NT; i++) {
        const k = tr[i];
        k.s += dt * k.v * (0.6 + 1.6 * k.s); // 인력체에 가까울수록 빨라진다
        if (k.s >= 1) k.s -= 1;
        const f = k.s * (k.pts.length - 1), i0 = Math.floor(f), w = f - i0;
        const a = k.pts[i0], b = k.pts[Math.min(k.pts.length - 1, i0 + 1)];
        tPos[i * 3] = a[0] + (b[0] - a[0]) * w; tPos[i * 3 + 1] = a[1] + (b[1] - a[1]) * w; tPos[i * 3 + 2] = a[2] + (b[2] - a[2]) * w;
        tCol[i * 4 + 3] = tCol0[i * 4 + 3] * Math.min(1, k.s * 8, (1 - k.s) * 10);
      }
      tMesh.updateVerticesData(BABYLON.VertexBuffer.PositionKind, tPos, false, false);
      tMesh.updateVerticesData(BABYLON.VertexBuffer.ColorKind, tCol, false, false);
    });

    this._czRing(spin, LG[0], LG[1], LG[2], 0.08, '#fde047');
    this._czLabel(spin, '우리은하 (국부 은하군)', LG[0], LG[1] - 0.1, LG[2], 0.034, '#fde68a');
    this._czLabel(spin, '거대 인력체 (직각자자리 은하단 부근)', GA[0], GA[1] + 0.15, GA[2], 0.036, '#fbcfe8');
    this._czLabel(spin, '처녀자리 은하단', VIR[0], VIR[1] + 0.08, VIR[2], 0.028, '#bfdbfe');
    this._czLabel(spin, '센타우루스자리 은하단', CEN[0], CEN[1] - 0.08, CEN[2], 0.028, '#bfdbfe');
    this._czLabel(spin, '바다뱀자리 은하단', HYD[0], HYD[1] - 0.08, HYD[2], 0.028, '#bfdbfe');
    this._czLabel(spin, '공작–인디언자리', PAV[0], PAV[1] + 0.1, PAV[2], 0.028, '#bfdbfe');
  },

  // =========================================================================
  // 34. 우주 거미줄 — 보로노이 그물: 세포 속 = 보이드, 면 = 벽, 모서리 = 필라멘트, 꼭짓점 = 은하단
  // =========================================================================
  _czWeb(buf, o) {
    const rnd = o.rnd, Gn = o.G, L = 1.25, h = (2 * L) / Gn, R = o.R || 0.99;
    const G = () => this._czGauss(rnd);
    const N = Gn * Gn * Gn;
    const sx = new Float32Array(N), sy = new Float32Array(N), sz = new Float32Array(N);
    for (let i = 0; i < Gn; i++) for (let j = 0; j < Gn; j++) for (let k = 0; k < Gn; k++) {
      const id = (i * Gn + j) * Gn + k;
      sx[id] = -L + (i + 0.5 + (rnd() - 0.5) * 0.95) * h;
      sy[id] = -L + (j + 0.5 + (rnd() - 0.5) * 0.95) * h;
      sz[id] = -L + (k + 0.5 + (rnd() - 0.5) * 0.95) * h;
    }
    const bi = [0, 0, 0, 0], bd = [0, 0, 0, 0];
    const nearest = (x, y, z, rg) => {
      bd[0] = bd[1] = bd[2] = bd[3] = 1e9; bi[0] = bi[1] = bi[2] = bi[3] = -1;
      const ci = Math.floor((x + L) / h), cj = Math.floor((y + L) / h), ck = Math.floor((z + L) / h);
      for (let i = ci - rg; i <= ci + rg; i++) { if (i < 0 || i >= Gn) continue;
        for (let j = cj - rg; j <= cj + rg; j++) { if (j < 0 || j >= Gn) continue;
          for (let k = ck - rg; k <= ck + rg; k++) { if (k < 0 || k >= Gn) continue;
            const id = (i * Gn + j) * Gn + k;
            const dx = x - sx[id], dy = y - sy[id], dz = z - sz[id], d = dx * dx + dy * dy + dz * dz;
            if (d < bd[3]) {
              let q = 3;
              while (q > 0 && bd[q - 1] > d) { bd[q] = bd[q - 1]; bi[q] = bi[q - 1]; q--; }
              bd[q] = d; bi[q] = id;
            }
          }
        }
      }
    };
    const A = o.alpha || 1, SZ = o.size || 1;
    let made = 0, guard = 0;
    const seen = {};
    while (made < o.n && guard++ < o.n * 12) {
      let nodeKey = '';
      let x = (rnd() * 2 - 1) * R, y = (rnd() * 2 - 1) * R, z = (rnd() * 2 - 1) * R;
      if (x * x + y * y + z * z > R * R) continue;
      const u = rnd();
      const type = u < 0.006 ? 0 : u < 0.16 ? 1 : u < 0.73 ? 2 : 3;
      if (type > 0) {
        nearest(x, y, z, 2);
        const i1 = bi[0], i2 = bi[1], i3 = bi[2], i4 = bi[3];
        if (i4 < 0) continue;
        const x0 = x, y0 = y, z0 = z;
        // 벽: 가장 가까운 두 씨앗의 수직 이등분면으로 옮긴다
        let ux = sx[i2] - sx[i1], uy = sy[i2] - sy[i1], uz = sz[i2] - sz[i1];
        const ul = Math.sqrt(ux * ux + uy * uy + uz * uz); ux /= ul; uy /= ul; uz /= ul;
        let t = (bd[1] - bd[0]) / (2 * ul);
        x += ux * t; y += uy * t; z += uz * t;
        let vx = 0, vy = 0, vz = 0;
        if (type >= 2) { // 필라멘트: 세 씨앗에서 같은 거리인 선으로
          const ax = sx[i3] - sx[i1], ay = sy[i3] - sy[i1], az = sz[i3] - sz[i1];
          const du = ax * ux + ay * uy + az * uz;
          vx = ax - du * ux; vy = ay - du * uy; vz = az - du * uz;
          const vl = Math.sqrt(vx * vx + vy * vy + vz * vz);
          if (vl < h * 0.15) continue;
          vx /= vl; vy /= vl; vz /= vl;
          const d1 = (x - sx[i1]) * (x - sx[i1]) + (y - sy[i1]) * (y - sy[i1]) + (z - sz[i1]) * (z - sz[i1]);
          const d3 = (x - sx[i3]) * (x - sx[i3]) + (y - sy[i3]) * (y - sy[i3]) + (z - sz[i3]) * (z - sz[i3]);
          t = (d3 - d1) / (2 * (ax * vx + ay * vy + az * vz));
          x += vx * t; y += vy * t; z += vz * t;
        }
        if (type === 3) { // 마디: 네 씨앗에서 같은 거리인 점 (보로노이 꼭짓점)
          const wx = uy * vz - uz * vy, wy = uz * vx - ux * vz, wz = ux * vy - uy * vx;
          const ax = sx[i4] - sx[i1], ay = sy[i4] - sy[i1], az = sz[i4] - sz[i1];
          const dw = ax * wx + ay * wy + az * wz;
          if (Math.abs(dw) < h * 0.12) continue;
          const d1 = (x - sx[i1]) * (x - sx[i1]) + (y - sy[i1]) * (y - sy[i1]) + (z - sz[i1]) * (z - sz[i1]);
          const d4 = (x - sx[i4]) * (x - sx[i4]) + (y - sy[i4]) * (y - sy[i4]) + (z - sz[i4]) * (z - sz[i4]);
          t = (d4 - d1) / (2 * dw);
          x += wx * t; y += wy * t; z += wz * t;
        }
        if ((x - x0) * (x - x0) + (y - y0) * (y - y0) + (z - z0) * (z - z0) > h * h * 1.69) continue;
        if (type === 3) nodeKey = [i1, i2, i3, i4].sort((p1, p2) => p1 - p2).join('_');
        // 옮긴 자리가 정말로 그 씨앗들의 경계인지 확인
        const dd = (x - sx[i1]) * (x - sx[i1]) + (y - sy[i1]) * (y - sy[i1]) + (z - sz[i1]) * (z - sz[i1]);
        nearest(x, y, z, 1);
        if (bd[0] < dd - 1e-5) continue;
        const sg = type === 1 ? 0.02 * h : type === 2 ? 0.028 * h : 0.06 * h * Math.pow(rnd(), 0.7);
        x += G() * sg; y += G() * sg; z += G() * sg;
      }
      const r2 = x * x + y * y + z * z;
      if (r2 > R * R) continue;
      const b = 0.6 + rnd() * 0.4;
      if (type === 0) buf.add(x, y, z, 0.45 * b, 0.5 * b, 0.9 * b, 0.25 * A, 0.006 * SZ, 1.1);
      else if (type === 1) buf.add(x, y, z, 0.42 * b, 0.48 * b, 1.0 * b, 0.3 * A, 0.0065 * SZ, 1.1);
      else if (type === 2) buf.add(x, y, z, 0.6 * b, 0.82 * b, 1.0 * b, 0.62 * A, 0.0075 * SZ, 1.3);
      else {
        buf.add(x, y, z, 1.0 * b, 0.9 * b, 0.72 * b, 0.85 * A, 0.0085 * SZ, 1.5);
        if (nodeKey && !seen[nodeKey]) { seen[nodeKey] = 1; buf.add(x, y, z, 1.0, 0.85, 0.65, 0.22 * A, 0.04 * SZ, 3); } // 마디마다 은하단의 빛 하나
      }
      made++;
    }
  },

  buildCosmicWeb(root) {
    const tilt = this._czNode('webTilt', root);
    tilt.rotation.x = -0.25;
    const spin = this._czNode('webSpin', tilt);
    this.animatedNodes.push({ node: spin, rotY: 0.03 });
    const buf = this._czBuf();
    this._czWeb(buf, { rnd: this._czRng(3401), G: 7, n: 32000, R: 0.99, alpha: 1, size: 1 });
    this._czPoints('webPoints', spin, buf, { cue: 0.85 });
  },

  // =========================================================================
  // 35. 관측 가능한 우주 — 반지름 1 = 465억 광년. 겉면 = CMB(마지막 산란면), 중심 = 관측자(우리)
  // =========================================================================
  buildObservableUniverse(root) {
    const S = this.scene;
    const tilt = this._czNode('ouTilt', root);
    tilt.rotation.x = -0.42;
    const spin = this._czNode('ouSpin', tilt);
    const BASE = 2.45; // 도려낸 쪽(방위각 0~90°)이 기본 카메라를 향하는 각
    spin.rotation.y = BASE;
    const cmb = this.tex.getCosmicCMBTexture();
    // 구의 1/4 을 도려내 안쪽이 보이게 한다 (도려낸 쪽이 늘 앞을 향하도록 천천히 흔들기만 한다)
    const mk = (name, inside, dark) => {
      const s = BABYLON.MeshBuilder.CreateSphere(name, { diameter: dark ? 2.002 : 2.0, segments: 48, arc: 0.75, sideOrientation: inside ? BABYLON.Mesh.BACKSIDE : BABYLON.Mesh.FRONTSIDE }, S);
      const m = new BABYLON.StandardMaterial(name + 'Mat', S);
      m.diffuseColor = BABYLON.Color3.Black();
      m.specularColor = BABYLON.Color3.Black();
      if (dark) m.emissiveColor = new BABYLON.Color3(0.004, 0.007, 0.018);
      else m.emissiveTexture = cmb;
      m.disableLighting = true;
      m.backFaceCulling = true;
      if (dark) { m.alpha = 0.93; s.alphaIndex = 0; }        // 안쪽 면의 어두운 바탕
      else if (inside) { m.alpha = 0.3; s.alphaIndex = 1; }  // 안쪽에서 본 CMB (우리가 실제로 보는 쪽) — 옅게
      else { m.alpha = 0.97; s.alphaIndex = 60; }
      m.disableDepthWrite = true;
      s.material = m;
      s.isPickable = false;
      s.parent = spin;
      if (this.glow) this.glow.addExcludedMesh(s);
      return s;
    };
    mk('ouDarkInside', true, true);
    mk('ouCmbInside', true, false);
    mk('ouCmbOutside', false, false);

    const buf = this._czBuf();
    this._czWeb(buf, { rnd: this._czRng(3501), G: 13, n: 15000, R: 0.95, alpha: 0.9, size: 1.1 });
    buf.add(0, 0, 0, 1.0, 0.95, 0.6, 1.0, 0.016, 4);
    this._czPoints('ouWeb', spin, buf, { alphaIndex: 10, cue: 0.4 });

    // 도려낸 쐐기의 한가운데 방향으로 반지름 표시
    const wa = Math.PI / 4;
    const ex = Math.cos(wa), ez = Math.sin(wa);
    const ln = [], lc = [];
    for (let i = 0; i < 22; i++) {
      const a = (i + 0.2) / 22, b = (i + 0.75) / 22;
      ln.push([new BABYLON.Vector3(ex * a, 0, ez * a), new BABYLON.Vector3(ex * b, 0, ez * b)]);
      lc.push([new BABYLON.Color4(1, 0.95, 0.7, 0.9), new BABYLON.Color4(1, 0.95, 0.7, 0.9)]);
    }
    // 도려낸 단면의 테두리 (두 자오선 반원)
    [0, Math.PI / 2].forEach((az) => {
      const arc = [], ac = [];
      for (let i = 0; i <= 64; i++) {
        const la = -Math.PI / 2 + (i / 64) * Math.PI;
        arc.push(new BABYLON.Vector3(Math.cos(la) * Math.cos(az) * 1.003, Math.sin(la) * 1.003, Math.cos(la) * Math.sin(az) * 1.003));
        ac.push(new BABYLON.Color4(1, 0.9, 0.6, 0.85));
      }
      ln.push(arc); lc.push(ac);
    });
    const rl = this._czLines('ouRadius', spin, ln, lc);
    rl.alphaIndex = 70;
    this._czRing(spin, 0, 0, 0, 0.1, '#fde047').alphaIndex = 71;
    this._czLabel(spin, '우리 (관측자 = 중심)', 0, 0.12, 0, 0.038, '#fde68a').alphaIndex = 72;
    this._czLabel(spin, '반지름 465억 광년', ex * 0.55, -0.07, ez * 0.55, 0.032, '#fef3c7').alphaIndex = 72;
    this._czLabel(spin, '겉면: 우주 배경 복사 (빅뱅 38만 년 뒤의 빛)', -0.15, 0.93, 0.15, 0.032, '#ffffff').alphaIndex = 72;
    this.addTicker(root, (dt, t) => { spin.rotation.y = BASE + 0.28 * Math.sin(t * 0.13); });
  }
});
