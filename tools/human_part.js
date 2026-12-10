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
    const GY = 560, GX = Math.round(GY * DW / DH), nx = GX + 1, ny = GY + 1;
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
    // 가장자리 꼭짓점은 격자점 그대로 두면 윤곽이 계단 모양이 되고 옆면에 가로 층이 진다.
    // 두께² 은 윤곽에서 멀어질수록 거의 일정하게 늘어나므로, 안쪽 두 점의 두께로 윤곽선의 실제 위치를 어림해 그리로 옮긴다.
    const offX = new Float32Array(nx * ny), offY = new Float32Array(nx * ny);
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i; if (inside[k]) continue; let sx = 0, sy = 0, n = 0;
      for (let pass = 0; pass < 2 && !n; pass++) for (const [dx, dy] of pass ? [[1, 1], [1, -1], [-1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k1 = k + dy * nx + dx; if (!inside[k1]) continue;
        const i2 = i + 2 * dx, j2 = j + 2 * dy, k2 = (i2 >= 0 && i2 < nx && j2 >= 0 && j2 < ny) ? j2 * nx + i2 : -1;
        const a1 = (zf[k1] + zb[k1]) ** 2, a2 = (k2 >= 0 && inside[k2]) ? (zf[k2] + zb[k2]) ** 2 : 0;
        const t = a2 > a1 ? Math.min(1, Math.max(0.08, a1 / (a2 - a1))) : 0.5;                 // 윤곽선에서 안쪽 첫 점까지의 거리 (칸)
        sx += dx * (1 - t); sy += dy * (1 - t); n++;
      }
      if (n) { offX[k] = sx / n; offY[k] = sy / n; }
    }
    for (const z of [zf, zb]) for (let pass = 0; pass < 2; pass++) {          // 8비트 두께 그림의 계단 티를 없앤다 (윤곽 안에서만)
      const o = z.slice();
      for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i; if (!inside[k]) continue; let sum = o[k] * 4, w = 4;
        for (const d of [-1, 1, -nx, nx]) if (inside[k + d]) { sum += o[k + d]; w++; }
        z[k] = sum / w;
      }
    }
    const span = 1 - 2 * P.pad, unit = 2 / span;                // 그림 세로 전체 = unit, 몸 = 2
    const pos = [], uv = [], rims = [], idF = new Int32Array(nx * ny).fill(-1), idB = new Int32Array(nx * ny).fill(-1);
    const vert = (i, j, back) => {
      const k = j * nx + i, rim = !inside[k], ids = (back && !rim) ? idB : idF;       // 가장자리(두께 0)는 앞·뒤가 함께 쓴다
      if (ids[k] >= 0) return ids[k];
      const u = (i + (rim ? offX[k] : 0)) / GX, v = (j + (rim ? offY[k] : 0)) / GY;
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
    for (let pass = 0; pass < 4; pass++) {                      // 법선을 이웃끼리 고르게 해서 옆면의 잔물결 그늘을 없앤다
      const acc = Float32Array.from(nor);
      for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
        const p = idx[t + e] * 3, q = idx[t + (e + 1) % 3] * 3;
        acc[p] += nor[q]; acc[p + 1] += nor[q + 1]; acc[p + 2] += nor[q + 2]; acc[q] += nor[p]; acc[q + 1] += nor[p + 1]; acc[q + 2] += nor[p + 2];
      }
      for (let i = 0; i < acc.length; i += 3) { const l = Math.hypot(acc[i], acc[i + 1], acc[i + 2]) || 1; nor[i] = acc[i] / l; nor[i + 1] = acc[i + 1] / l; nor[i + 2] = acc[i + 2] / l; }
    }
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

  // 손과 귀: 미리 만들어 둔 한 덩어리 곡면(HUMAN_HAND, HUMAN_EAR)을 사진에서 잰 자리·크기·살색에 맞춰 붙인다.
  const bytes = (b64) => { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
  const M = 1 / 0.875;                                                                                      // m → 키 2.0 단위
  // D: 모형 자료, place(x, y, z, out): 모형 좌표(m) → 몸 좌표, skin: 살색(0~255), gain: 밝기 배율
  function sculpted(scene, name, D, place, skin, gain) {
    const q = new Uint16Array(bytes(D.pos).buffer), cf = bytes(D.col), ix = new Uint16Array(bytes(D.idx).buffer), n = q.length / 3;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), o = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      place(D.lo[0] + q[i * 3] / 65535 * D.size, D.lo[1] + q[i * 3 + 1] / 65535 * D.size, D.lo[2] + q[i * 3 + 2] / 65535 * D.size, o);
      pos[i * 3] = o[0]; pos[i * 3 + 1] = o[1]; pos[i * 3 + 2] = o[2];
      for (let c = 0; c < 3; c++) col[i * 4 + c] = Math.min(1, skin[c] / 255 * cf[i * 3 + c] / 255 * 1.6 * (gain || 1));
      col[i * 4 + 3] = 1;
    }
    const idx = Uint32Array.from(ix);
    let nor = []; B.VertexData.ComputeNormals(pos, idx, nor);
    // 뒤집어 붙인 쪽(왼손·왼쪽 귀)은 감는 방향이 반대가 되므로, 법선이 바깥을 향하는지 보고 바로잡는다
    let out = 0, cx = 0, cy = 0, cz = 0; for (let i = 0; i < n; i++) { cx += pos[i * 3]; cy += pos[i * 3 + 1]; cz += pos[i * 3 + 2]; } cx /= n; cy /= n; cz /= n;
    for (let i = 0; i < n; i += 7) out += nor[i * 3] * (pos[i * 3] - cx) + nor[i * 3 + 1] * (pos[i * 3 + 1] - cy) + nor[i * 3 + 2] * (pos[i * 3 + 2] - cz);
    if (out < 0) { for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } nor = []; B.VertexData.ComputeNormals(pos, idx, nor); }
    const mesh = new B.Mesh(name, scene), vd = new B.VertexData();
    vd.positions = pos; vd.indices = idx; vd.normals = nor; vd.colors = col; vd.applyToMesh(mesh);
    const mat = new B.StandardMaterial(name + '_mat', scene);
    mat.diffuseColor = new B.Color3(0.46, 0.46, 0.46); mat.emissiveColor = new B.Color3(0.66, 0.66, 0.66);   // 사진으로 입힌 살과 같은 밝기로 보이게 맞춘 값
    mat.specularColor = new B.Color3(0, 0, 0);                                                              // 살은 번들거리지 않는다
    mesh.material = mat; mesh.isPickable = false; mesh.useVertexColors = true;
    return mesh;
  }
  // 손: 손목 위치·팔뚝 방향·손목 폭에 맞춘다. 왼손·오른손은 엄지가 몸 바깥쪽을 향하도록 같은 모형을 뒤집어 쓴다.
  function buildHand(scene, h, name) {
    const s = M * Math.min(1.10, Math.max(0.95, h.w * 0.875 / 0.058));                                       // 손목 폭에 맞춘 배율
    const yl = Math.hypot(h.dx, h.dy), Yx = h.dx / yl, Yy = h.dy / yl; let Xx = -Yy, Xy = Yx; if (Xx * h.x < 0) { Xx = -Xx; Xy = -Xy; }
    return sculpted(scene, name, HUMAN_HAND, (x, y, z, o) => { o[0] = h.x + (Xx * x + Yx * y) * s; o[1] = h.y + (Xy * x + Yy * y) * s; o[2] = z * s; }, h.col);
  }
  // 귀: 머리 옆 윤곽 바로 뒤에 앞쪽 뿌리를 머리 속에 묻어 붙인다. 왼쪽·오른쪽은 같은 모형을 뒤집어 쓴다.
  function buildEar(scene, e, name) {
    const s = M * e.s;
    return sculpted(scene, name, HUMAN_EAR, (x, y, z, o) => { o[0] = e.x + e.side * x * s; o[1] = e.y + y * s; o[2] = e.z + z * s; }, e.col, 1.32);   // 1.32: 사진 살(스스로 빛나는 재질)과 밝기를 맞추는 값
  }

  proto.buildHuman = function (root) {
    const scene = this.scene, self = this;
    loadImage(HUMAN_PHOTO.depth).then((img) => {
      if (root.isDisposed()) return;
      const m = photoBody(scene, img); m.parent = root; if (self.glow) self.glow.addExcludedMesh(m);
      const add = (pm) => { pm.parent = root; if (self.glow) self.glow.addExcludedMesh(pm); };
      (HUMAN_PHOTO.hands || []).forEach((h, i) => add(buildHand(scene, h, 'human_hand_' + i)));
      (HUMAN_PHOTO.ears || []).forEach((e, i) => add(buildEar(scene, e, 'human_ear_' + i)));
    }).catch(() => { if (!root.isDisposed()) self.buildHumanMannequin(root); });
  };
