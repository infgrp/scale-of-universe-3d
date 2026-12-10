  const B = BABYLON, proto = UniverseObjectBuilder.prototype;
  proto.buildHumanMannequin = proto.buildHuman;      // 사진을 못 읽으면 예전 마네킹으로

  // 사진 한 장을 한쪽 면(앞 또는 뒤)의 볼록한 껍질로 만든다.
  //  · 윤곽 안쪽으로 들어갈수록 두꺼워지게 해서(윤곽선까지 거리의 제곱근) 몸통·팔·다리가 둥글게 부풀어 보인다
  //  · 키는 2.0 (= 1.75 m), 가운데가 원점
  function photoShell(scene, img, back, name) {
    const W = img.naturalWidth, H = img.naturalHeight;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const px = g.getImageData(0, 0, W, H).data;
    const inside = new Uint8Array(W * H), dist = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) { inside[i] = px[i * 4 + 3] > 128 ? 1 : 0; dist[i] = inside[i] ? 1e6 : 0; }
    // 윤곽선까지의 거리 (두 번 훑는 근사 거리 변환)
    const D1 = 1, D2 = 1.4142;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!inside[i]) continue; let d = dist[i];
      if (x > 0) d = Math.min(d, dist[i - 1] + D1); else d = D1;
      if (y > 0) { d = Math.min(d, dist[i - W] + D1); if (x > 0) d = Math.min(d, dist[i - W - 1] + D2); if (x < W - 1) d = Math.min(d, dist[i - W + 1] + D2); } else d = D1;
      dist[i] = d;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x; if (!inside[i]) continue; let d = dist[i];
      if (x < W - 1) d = Math.min(d, dist[i + 1] + D1); else d = D1;
      if (y < H - 1) { d = Math.min(d, dist[i + W] + D1); if (x > 0) d = Math.min(d, dist[i + W - 1] + D2); if (x < W - 1) d = Math.min(d, dist[i + W + 1] + D2); } else d = D1;
      dist[i] = d;
    }
    const S = 3, gx = Math.ceil(W / S) + 1, gy = Math.ceil(H / S) + 1, unit = 2 / H;
    const DREF = H * 0.085, DEPTH = 0.135;                   // 몸통 한가운데의 반두께 ≈ 0.135 (= 약 12 cm)
    let z = new Float32Array(gx * gy); const inV = new Uint8Array(gx * gy);
    for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) {
      const x = Math.min(W - 1, i * S), y = Math.min(H - 1, j * S), k = y * W + x;
      inV[j * gx + i] = inside[k]; z[j * gx + i] = inside[k] ? DEPTH * Math.sqrt(Math.min(1, dist[k] / DREF)) : 0;
    }
    for (let pass = 0; pass < 3; pass++) {                    // 두께를 부드럽게
      const n = new Float32Array(z);
      for (let j = 1; j < gy - 1; j++) for (let i = 1; i < gx - 1; i++) { const k = j * gx + i; if (inV[k]) n[k] = (z[k] * 2 + z[k - 1] + z[k + 1] + z[k - gx] + z[k + gx]) / 6; }
      z = n;
    }
    const pos = [], uv = [], idx = [], map = new Int32Array(gx * gy).fill(-1), sx = back ? -1 : 1, sz = back ? 1 : -1;
    const vert = (i, j) => {
      const k = j * gx + i; if (map[k] >= 0) return map[k];
      const x = Math.min(W, i * S), y = Math.min(H, j * S);
      pos.push(sx * (x - W / 2) * unit, 1 - y * unit, sz * z[k]); uv.push(x / W, 1 - y / H);
      return (map[k] = pos.length / 3 - 1);
    };
    for (let j = 0; j < gy - 1; j++) for (let i = 0; i < gx - 1; i++) {
      const k = j * gx + i; if (!(inV[k] || inV[k + 1] || inV[k + gx] || inV[k + gx + 1])) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      idx.push(a, b, c, b, d, c);
    }
    let nor = []; B.VertexData.ComputeNormals(pos, idx, nor);
    let nz = 0; for (let i = 2; i < nor.length; i += 3) nz += nor[i];
    if (nz * sz < 0) {                                        // 바깥쪽이 앞면이 되게 (반대쪽 껍질이 비쳐 보이지 않도록)
      for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      nor = []; B.VertexData.ComputeNormals(pos, idx, nor);
    }
    const m = new B.Mesh(name, scene), vd = new B.VertexData();
    vd.positions = pos; vd.indices = idx; vd.normals = nor; vd.uvs = uv; vd.applyToMesh(m);
    const tex = new B.Texture(img.src, scene, false, true, B.Texture.TRILINEAR_SAMPLINGMODE); tex.hasAlpha = true;
    tex.wrapU = tex.wrapV = B.Texture.CLAMP_ADDRESSMODE; tex.anisotropicFilteringLevel = 8;
    const mat = new B.StandardMaterial(name + 'Mat', scene);
    mat.diffuseTexture = tex; mat.emissiveTexture = tex; mat.emissiveTexture.level = 0.78;
    mat.specularColor = new B.Color3(0.04, 0.04, 0.04); mat.useAlphaFromDiffuseTexture = false;
    mat.transparencyMode = B.Material.MATERIAL_ALPHATEST; mat.alphaCutOff = 0.5; mat.backFaceCulling = true;
    m.material = mat; m.isPickable = false;
    return m;
  }

  proto.buildHuman = function (root) {
    const scene = this.scene, self = this; let failed = false;
    const load = (key, back) => {
      const img = new Image();
      img.onload = () => { if (failed || root.isDisposed()) return; try { const m = photoShell(scene, img, back, 'human_photo_' + key); m.parent = root; if (self.glow) self.glow.addExcludedMesh(m); } catch (e) { fail(); } };
      img.onerror = fail; img.src = HUMAN_PHOTO[key];
    };
    function fail() { if (failed) return; failed = true; root.getChildMeshes().forEach((m) => m.dispose()); self.buildHumanMannequin(root); }
    load('front', false); load('back', true);
  };
