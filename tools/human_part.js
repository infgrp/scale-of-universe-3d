  const B = BABYLON, proto = UniverseObjectBuilder.prototype;
  proto.buildHumanMannequin = proto.buildHuman;      // 사진을 못 읽으면 예전 마네킹으로

  const loadImage = (src) => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });

  // 앞·뒤 사진과 두께 그림으로 빈틈없이 닫힌 몸 하나를 만든다. 키는 2.0 (= 1.75 m), 가운데가 원점.
  //  · 앞면과 뒷면이 같은 윤곽을 쓰고 가장자리 꼭짓점을 함께 써서, 옆에서 봐도 이음매 없이 둥글게 이어진다
  //  · 두께는 미리 계산해 둔 그림(빨강 = 앞, 초록 = 뒤)에서 읽는다
  function photoBody(scene, depthImg) {
    const P = HUMAN_PHOTO, DW = depthImg.naturalWidth, DH = depthImg.naturalHeight;
    const cv = document.createElement('canvas'); cv.width = DW; cv.height = DH;
    const g = cv.getContext('2d', { willReadFrequently: true }); g.drawImage(depthImg, 0, 0);
    const px = g.getImageData(0, 0, DW, DH).data;
    const GY = 340, GX = Math.round(GY * DW / DH), nx = GX + 1, ny = GY + 1;
    const sample = (u, v, ch) => {                              // 두께 그림을 부드럽게 읽기
      const x = Math.min(DW - 1.001, Math.max(0, u * DW - 0.5)), y = Math.min(DH - 1.001, Math.max(0, v * DH - 0.5));
      const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * DW + x0) * 4 + ch;
      return ((px[i] * (1 - fx) + px[i + 4] * fx) * (1 - fy) + (px[i + DW * 4] * (1 - fx) + px[i + DW * 4 + 4] * fx) * fy) / 255 * P.zmax;
    };
    const zf = new Float32Array(nx * ny), zb = new Float32Array(nx * ny), inside = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i; zf[k] = sample(i / GX, j / GY, 0); zb[k] = sample(i / GX, j / GY, 1);
      inside[k] = zf[k] > 0.004 ? 1 : 0; if (!inside[k]) zf[k] = zb[k] = 0;
    }
    const span = 1 - 2 * P.pad, unit = 2 / span;                // 그림 세로 전체 = unit, 몸 = 2
    const pos = [], uv = [], rims = [], idF = new Int32Array(nx * ny).fill(-1), idB = new Int32Array(nx * ny).fill(-1);
    const vert = (i, j, back) => {
      const k = j * nx + i, rim = !inside[k], ids = (back && !rim) ? idB : idF;       // 가장자리(두께 0)는 앞·뒤가 함께 쓴다
      if (ids[k] >= 0) return ids[k];
      const u = i / GX, v = j / GY;
      pos.push((u - 0.5) * unit * DW / DH, 1 - (v - P.pad) * unit, rim ? 0 : (back ? zb[k] : -zf[k])); uv.push(u, 1 - v);
      ids[k] = pos.length / 3 - 1; if (rim) rims.push(ids[k], i, j);
      return ids[k];
    };
    const tris = [[], []];
    for (let j = 0; j < GY; j++) for (let i = 0; i < GX; i++) {
      const k = j * nx + i; if (!(inside[k] || inside[k + 1] || inside[k + nx] || inside[k + nx + 1])) continue;
      for (let s = 0; s < 2; s++) {
        const a = vert(i, j, s), b = vert(i + 1, j, s), c = vert(i, j + 1, s), d = vert(i + 1, j + 1, s);
        if (s === 0) tris[0].push(a, c, b, b, c, d); else tris[1].push(a, b, c, b, d, c);
      }
    }
    // 바깥쪽이 앞면이 되게 감는 방향을 확인한다 (앞 껍질은 -z, 뒤 껍질은 +z 를 향해야 함)
    for (let s = 0; s < 2; s++) {
      const n = []; B.VertexData.ComputeNormals(pos, tris[s], n);
      let nz = 0; for (let i = 2; i < n.length; i += 3) nz += n[i];
      if (nz * (s ? 1 : -1) < 0) for (let i = 0; i < tris[s].length; i += 3) { const t = tris[s][i + 1]; tris[s][i + 1] = tris[s][i + 2]; tris[s][i + 2] = t; }
    }
    const idx = tris[0].concat(tris[1]), nor = []; B.VertexData.ComputeNormals(pos, idx, nor);
    // 가장자리 꼭짓점은 앞·뒤 면의 법선이 서로 지워져 0 이 되므로, 윤곽 바깥쪽을 향하는 옆 방향으로 직접 정한다
    const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny) ? 0 : inside[j * nx + i];
    for (let r = 0; r < rims.length; r += 3) {
      const v = rims[r], i = rims[r + 1], j = rims[r + 2]; let gx = 0, gy = 0;
      for (let d = -1; d <= 1; d++) { gx += at(i - 1, j + d) - at(i + 1, j + d); gy += at(i + d, j + 1) - at(i + d, j - 1); }
      const l = Math.hypot(gx, gy);
      nor[v * 3] = l ? gx / l : 0; nor[v * 3 + 1] = l ? gy / l : 0; nor[v * 3 + 2] = l ? 0 : -1;
    }
    for (let i = 0; i < nor.length; i += 3) if (!(Math.hypot(nor[i], nor[i + 1], nor[i + 2]) > 0.5)) { nor[i] = 0; nor[i + 1] = 0; nor[i + 2] = -1; }
    const mesh = new B.Mesh('human_photo_body', scene), vd = new B.VertexData();
    vd.positions = pos; vd.indices = idx; vd.normals = nor; vd.uvs = uv; vd.applyToMesh(mesh);
    const mk = (key) => {
      const tex = new B.Texture(P[key], scene, false, true, B.Texture.TRILINEAR_SAMPLINGMODE); tex.hasAlpha = true;
      tex.wrapU = tex.wrapV = B.Texture.CLAMP_ADDRESSMODE; tex.anisotropicFilteringLevel = 16;
      const mat = new B.StandardMaterial('human_photo_' + key, scene);
      mat.diffuseTexture = tex; mat.emissiveTexture = tex; tex.level = 1; mat.diffuseColor = new B.Color3(0.5, 0.5, 0.5);   // 살색이 조명에 하얗게 뜨지 않게
      mat.emissiveColor = new B.Color3(0, 0, 0); mat.useEmissiveAsIllumination = false;
      mat.specularColor = new B.Color3(0.05, 0.05, 0.05); mat.specularPower = 12;
      mat.transparencyMode = B.Material.MATERIAL_ALPHATEST; mat.alphaCutOff = 0.5; mat.backFaceCulling = true;
      return mat;
    };
    const multi = new B.MultiMaterial('human_photo_mat', scene); multi.subMaterials.push(mk('front'), mk('back'));
    mesh.subMeshes = []; const nv = pos.length / 3;
    new B.SubMesh(0, 0, nv, 0, tris[0].length, mesh); new B.SubMesh(1, 0, nv, tris[0].length, tris[1].length, mesh);
    mesh.material = multi; mesh.isPickable = false;
    return mesh;
  }

  // 손가락 다섯 개가 마디까지 있는 손. 손목이 원점, 손끝 방향·엄지 쪽·손바닥 방향(-z)을 받아 그 자리에 만든다.
  // 치수는 성인 손 (길이 약 19 cm) 을 키 2.0 단위로 옮긴 것. 힘을 뺀 손처럼 손가락을 조금 오므린다.
  function buildHand(scene, h, name) {
    const V = B.Vector3, s = Math.min(1.2, Math.max(0.92, h.w / 0.072));
    const Y = new V(h.dx, h.dy, 0).normalize(), X = new V(-h.dy, h.dx, 0).normalize(); if (X.x * h.x < 0) X.scaleInPlace(-1);   // 엄지는 몸 바깥쪽
    const W0 = new V(h.x, h.y, 0), P = (x, y, z) => W0.add(X.scale(x * s)).add(Y.scale(y * s)).add(new V(0, 0, z * s));
    const parts = [], rad = Math.PI / 180;
    const seg = (a, b, r0) => {
      const d = b.subtract(a), len = d.length(), r = r0 * s;
      const m = B.MeshBuilder.CreateCapsule('c', { radius: r, height: len + 2 * r, tessellation: 14, subdivisions: 1, capSubdivisions: 6 }, scene);
      const u = d.scale(1 / len), ax = V.Cross(V.Up(), u), al = ax.length();
      m.rotationQuaternion = al < 1e-6 ? B.Quaternion.Identity() : B.Quaternion.RotationAxis(ax.scale(1 / al), Math.acos(Math.max(-1, Math.min(1, u.y))));
      m.position = a.add(b).scale(0.5); parts.push(m);
    };
    const blob = (c, sx, sy, sz) => {                            // 길쭉한 덩어리 (손바닥·손목)
      const m = B.MeshBuilder.CreateSphere('b', { diameter: 1, segments: 14 }, scene); m.scaling.set(sx * s, sy * s, sz * s);
      const u = Y, ax = V.Cross(V.Up(), u), al = ax.length();
      m.rotationQuaternion = al < 1e-6 ? B.Quaternion.Identity() : B.Quaternion.RotationAxis(ax.scale(1 / al), Math.acos(Math.max(-1, Math.min(1, u.y))));
      m.position = c; parts.push(m);
    };
    // 손가락: [손등뼈 시작 x, 손가락 뿌리 x, 뿌리 y, 길이, 굵기, 벌어짐 각]
    const F = [[0.020, 0.034, 0.110, 0.080, 0.0098, 7], [0.007, 0.012, 0.117, 0.090, 0.0102, 1], [-0.007, -0.011, 0.112, 0.083, 0.0096, -5], [-0.020, -0.032, 0.100, 0.064, 0.0086, -12]];
    F.forEach((f, n) => {
      const k = P(f[1], f[2], -0.002); seg(P(f[0], 0.012, 0), k, 0.0150);             // 손등뼈 (손바닥을 이룬다)
      let p = k; const a = f[5] * rad, curl = [14 + n * 2, 36 + n * 4, 54 + n * 5], part = [0.46, 0.30, 0.24];
      for (let j = 0; j < 3; j++) {
        const c = curl[j] * rad, L = f[3] * part[j];
        const q = p.add(X.scale(Math.sin(a) * Math.cos(c) * L * s)).add(Y.scale(Math.cos(a) * Math.cos(c) * L * s)).add(new V(0, 0, -Math.sin(c) * L * s));
        seg(p, q, f[4] * (1 - 0.09 * j)); p = q;
      }
    });
    // 엄지: 손목 옆에서 비스듬히 나와 두 마디
    let p = P(0.022, 0.018, -0.004); const T = [[0.048, 0.0150, 42, 22], [0.036, 0.0112, 30, 30], [0.030, 0.0100, 20, 36]];
    T.forEach((t) => {
      const a = t[2] * rad, c = t[3] * rad;
      const q = p.add(X.scale(Math.sin(a) * Math.cos(c) * t[0] * s)).add(Y.scale(Math.cos(a) * Math.cos(c) * t[0] * s)).add(new V(0, 0, -Math.sin(c) * t[0] * s));
      seg(p, q, t[1]); p = q;
    });
    blob(P(0.002, 0.062, 0.001), 0.090, 0.112, 0.030);            // 손바닥
    blob(P(0.020, 0.040, -0.006), 0.040, 0.060, 0.030);           // 엄지 두덩
    blob(P(0, 0.004, 0), h.w / s * 0.98, 0.070, h.w / s * 0.66);  // 손목 (사진의 팔뚝 끝과 이어지는 곳)
    const mesh = B.Mesh.MergeMeshes(parts, true, true); mesh.name = name;
    const c = new B.Color3(h.col[0] / 255, h.col[1] / 255, h.col[2] / 255), mat = new B.StandardMaterial(name + '_mat', scene);
    mat.diffuseColor = c.scale(0.42); mat.emissiveColor = c.scale(0.62);          // 사진으로 입힌 팔뚝과 같은 밝기로 보이게 맞춘 값
    mat.specularColor = new B.Color3(0, 0, 0);                                         // 살은 번들거리지 않는다
    mesh.material = mat; mesh.isPickable = false;
    return mesh;
  }

  proto.buildHuman = function (root) {
    const scene = this.scene, self = this;
    loadImage(HUMAN_PHOTO.depth).then((img) => {
      if (root.isDisposed()) return;
      const m = photoBody(scene, img); m.parent = root; if (self.glow) self.glow.addExcludedMesh(m);
      (HUMAN_PHOTO.hands || []).forEach((h, i) => { const hm = buildHand(scene, h, 'human_hand_' + i); hm.parent = root; if (self.glow) self.glow.addExcludedMesh(hm); });
    }).catch(() => { if (!root.isDisposed()) self.buildHumanMannequin(root); });
  };
