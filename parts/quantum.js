    // ============================================================================
    // 양자 영역 모형 (플랑크 길이 · 초끈 · 중성미자 · 쿼크 · 양성자)
    // ============================================================================
    Object.assign(UniverseObjectBuilder.prototype, {
      // 항상 카메라를 보는 글자판. 빛 번짐에서 빼서 글자가 뭉개지지 않게 한다
      makeLabel(root, text, opts = {}) {
        const { size = 0.22, color = '#ffffff', sub = '', x = 0, y = 0, z = 0 } = opts;
        const W = 512, H = sub ? 192 : 128;
        const tex = new BABYLON.DynamicTexture('lbl_' + text, { width: W, height: H }, this.scene, true);
        tex.hasAlpha = true;
        const ctx = tex.getContext();
        const draw = (main, small) => {
          ctx.clearRect(0, 0, W, H);
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          const fit = (txt, px, wt) => {   // 글자가 판 너비를 넘으면 글자 크기를 줄인다
            ctx.font = `${wt} ${px}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
            const w = ctx.measureText(txt).width;
            if (w > W - 28) ctx.font = `${wt} ${Math.floor(px * (W - 28) / w)}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
          };
          fit(main, 72, 700);
          ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(2,6,23,0.9)'; ctx.strokeText(main, W / 2, small ? 62 : H / 2);
          ctx.fillStyle = color; ctx.fillText(main, W / 2, small ? 62 : H / 2);
          if (small) {
            fit(small, 46, 500);
            ctx.lineWidth = 8; ctx.strokeText(small, W / 2, 140);
            ctx.fillStyle = '#cbd5e1'; ctx.fillText(small, W / 2, 140);
          }
          tex.update();
        };
        draw(text, sub);
        const plane = BABYLON.MeshBuilder.CreatePlane('lblPlane', { width: size * W / H, height: size }, this.scene);
        const mat = new BABYLON.StandardMaterial('lblMat', this.scene);
        mat.diffuseTexture = tex; mat.emissiveColor = BABYLON.Color3.White(); mat.disableLighting = true;
        mat.useAlphaFromDiffuseTexture = true; mat.backFaceCulling = false;
        plane.material = mat;
        // billboardMode 는 크기가 바뀐 부모 아래에서 위치가 어긋난다. 대신 매 프레임 카메라와 같은 방향으로 돌려 준다
        plane.rotationQuaternion = new BABYLON.Quaternion();
        const inv = new BABYLON.Quaternion();
        this.addTicker(root, () => {
          const cam = this.scene.activeCamera;
          if (!cam || plane.isDisposed()) return;
          root.absoluteRotationQuaternion.conjugateToRef(inv);
          inv.multiplyToRef(cam.absoluteRotation, plane.rotationQuaternion);
        });
        plane.position.set(x, y, z); plane.parent = root; plane.isPickable = false; plane.renderingGroupId = 1;
        if (this.glow) this.glow.addExcludedMesh(plane);
        plane.onDisposeObservable.add(() => { tex.dispose(); mat.dispose(); });
        plane.setText = draw;
        return plane;
      },

      // 1. 플랑크 길이: 양자 거품 — 시공간 격자가 끊임없이 일렁이고, 작은 거품(요동)이 생겼다 사라진다
      buildPlanck(root) {
        const N = 5, step = 0.36, half = (N - 1) / 2;
        const base = [];
        for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) for (let z = 0; z < N; z++)
          base.push(new BABYLON.Vector3((x - half) * step, (y - half) * step, (z - half) * step));
        const idx = (x, y, z) => (x * N + y) * N + z;
        const pairs = [];
        for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) for (let z = 0; z < N; z++) {
          if (x < N - 1) pairs.push([idx(x, y, z), idx(x + 1, y, z)]);
          if (y < N - 1) pairs.push([idx(x, y, z), idx(x, y + 1, z)]);
          if (z < N - 1) pairs.push([idx(x, y, z), idx(x, y, z + 1)]);
        }
        const cur = base.map((p) => p.clone());
        const lines = pairs.map(([a, b]) => [cur[a], cur[b]]);
        let grid = BABYLON.MeshBuilder.CreateLineSystem('planckGrid', { lines, updatable: true }, this.scene);
        grid.color = new BABYLON.Color3(0.96, 0.42, 0.8); grid.alpha = 0.8; grid.parent = root; grid.isPickable = false;
        // 격자점
        const dot = BABYLON.MeshBuilder.CreateSphere('planckDot', { diameter: 0.05, segments: 6 }, this.scene);
        dot.material = this.createMaterial('planckDotMat', '#ffffff', '#7dd3fc', 1); dot.parent = root;
        const mats = new Float32Array(16 * cur.length);
        // 거품: 생겼다 사라지는 작은 공
        const bubbles = [];
        const bMat = this.createMaterial('planckBubbleMat', '#f0abfc', '#c026d3', 0.32);
        bMat.emissiveFresnelParameters = new BABYLON.FresnelParameters();
        bMat.emissiveFresnelParameters.leftColor = BABYLON.Color3.White(); bMat.emissiveFresnelParameters.rightColor = new BABYLON.Color3(0.4, 0.05, 0.5);
        bMat.emissiveFresnelParameters.power = 2;
        for (let i = 0; i < 9; i++) {
          const b = BABYLON.MeshBuilder.CreateSphere('planckBubble' + i, { diameter: 1, segments: 14 }, this.scene);
          b.material = bMat; b.parent = root;
          bubbles.push({ mesh: b, phase: Math.random() * 6, period: 1.2 + Math.random() * 1.6, size: 0.18 + Math.random() * 0.22 });
        }
        // 한 변이 플랑크 길이임을 알려 주는 테두리
        const s = half * step + 0.14;
        const c = [[-s, -s, -s], [s, -s, -s], [s, s, -s], [-s, s, -s], [-s, -s, s], [s, -s, s], [s, s, s], [-s, s, s]].map((v) => new BABYLON.Vector3(...v));
        const box = BABYLON.MeshBuilder.CreateLineSystem('planckBox', { lines: [[c[0], c[1], c[2], c[3], c[0]], [c[4], c[5], c[6], c[7], c[4]], [c[0], c[4]], [c[1], c[5]], [c[2], c[6]], [c[3], c[7]]] }, this.scene);
        box.color = new BABYLON.Color3(0.5, 0.8, 1); box.alpha = 0.35; box.parent = root; box.isPickable = false;

        const place = (b) => { b.mesh.position.set((Math.random() - 0.5) * 1.3, (Math.random() - 0.5) * 1.3, (Math.random() - 0.5) * 1.3); };
        bubbles.forEach(place);
        const m = BABYLON.Matrix.Identity();
        this.addTicker(root, (dt, t) => {
          for (let i = 0; i < cur.length; i++) {
            const p = base[i], a = 0.085;   // 격자점마다 서로 다른 박자로 흔들린다
            cur[i].set(
              p.x + a * (Math.sin(t * 5.1 + i * 1.7) + Math.sin(t * 8.3 + i * 0.6)) * 0.6,
              p.y + a * (Math.sin(t * 4.7 + i * 2.3) + Math.sin(t * 9.1 + i * 1.1)) * 0.6,
              p.z + a * (Math.sin(t * 5.9 + i * 0.9) + Math.sin(t * 7.7 + i * 2.9)) * 0.6);
            m.setTranslation(cur[i]); m.copyToArray(mats, i * 16);
          }
          grid = BABYLON.MeshBuilder.CreateLineSystem('planckGrid', { lines, instance: grid });
          dot.thinInstanceSetBuffer('matrix', mats, 16, false);
          for (const b of bubbles) {
            const u = ((t + b.phase) % b.period) / b.period;      // 0→1: 부풀었다 꺼진다
            const sc = Math.sin(u * Math.PI) * b.size + 0.001;
            b.mesh.scaling.set(sc, sc, sc);
            if (u < 0.03 && !b.moved) { place(b); b.moved = true; } else if (u > 0.5) b.moved = false;
          }
        });
        this.animatedNodes.push({ node: root, rotY: 0.18 });
      },

      // 2. 초끈: 닫힌 끈(고리)과 열린 끈이 진동 모드를 바꿔 가며 떤다
      buildSuperstring(root) {
        const SEG = 140;
        const mk = (name, closed, hex, emis) => {
          const path = []; for (let i = 0; i <= SEG; i++) path.push(new BABYLON.Vector3(i * 0.01, 0, 0));
          let tube = BABYLON.MeshBuilder.CreateTube(name, { path, radius: closed ? 0.032 : 0.026, tessellation: 10, updatable: true, cap: BABYLON.Mesh.NO_CAP }, this.scene);
          tube.material = this.createMaterial(name + 'Mat', hex, emis, 1);
          tube.parent = root;
          return { path, get: () => tube, set: (tb) => { tube = tb; } };
        };
        const loop = mk('stringClosed', true, '#f5d0fe', '#d946ef');
        const open = mk('stringOpen', false, '#bae6fd', '#0ea5e9');
        const ends = [0, 1].map((i) => { const e = BABYLON.MeshBuilder.CreateSphere('stringEnd' + i, { diameter: 0.085, segments: 10 }, this.scene); e.material = this.createMaterial('stringEndMat' + i, '#ffffff', '#7dd3fc', 1); e.parent = root; return e; });
        // 진동이 지나간 자리(껍질)를 희미하게 보여 주는 고리
        const rest = BABYLON.MeshBuilder.CreateTorus('stringRest', { diameter: 1.24, thickness: 0.006, tessellation: 80 }, this.scene);
        rest.material = this.createMaterial('stringRestMat', '#e879f9', '#a21caf', 0.35); rest.position.y = 0.2; rest.rotation.x = Math.PI / 2; rest.scaling.set(1.11, 1, 0.6); rest.parent = root; rest.isPickable = false;

        const lblLoop = this.makeLabel(root, '닫힌 끈 · 모드 n=2', { size: 0.26, color: '#f5d0fe', sub: '중력자에 해당하는 떨림', y: 0.86 });
        const lblOpen = this.makeLabel(root, '열린 끈 · 모드 n=1', { size: 0.26, color: '#bae6fd', sub: '가장 낮은 떨림', y: -0.86 });
        let nL = 2, nO = 1, lastSwitch = -1;
        const R = 0.6;
        this.addTicker(root, (dt, t) => {
          // 3.5초마다 진동 모드를 바꾼다 (모드가 높을수록 마디가 많고 에너지=질량이 크다)
          const k = Math.floor(t / 3.5);
          if (k !== lastSwitch) {
            lastSwitch = k; nL = 2 + (k % 3); nO = 1 + (k % 4);
            lblLoop.setText(`닫힌 끈 · 모드 n=${nL}`, nL === 2 ? '중력자에 해당하는 떨림' : '마디가 많을수록 무거운 입자');
            lblOpen.setText(`열린 끈 · 모드 n=${nO}`, nO === 1 ? '가장 낮은 떨림' : '마디가 많을수록 무거운 입자');
          }
          const w = 5.2;
          // 닫힌 끈: 고리를 따라 시계 방향·반시계 방향으로 도는 두 파동의 겹침 (반지름 방향과 위아래 방향)
          for (let i = 0; i <= SEG; i++) {
            const s = (i % SEG) / SEG * Math.PI * 2;
            const left = Math.cos(nL * (s - w * t / nL * 0.5) );
            const right = Math.cos(nL * (s + w * t / nL * 0.5) + 0.9);
            const rad = R + 0.085 * (left + right);
            const up = 0.11 * (Math.sin(nL * (s - w * t / nL * 0.5)) - Math.sin(nL * (s + w * t / nL * 0.5) + 0.9)) + 0.03 * Math.cos((nL + 1) * s + t * 3.1);
            loop.path[i].set(Math.cos(s) * rad * 1.15, 0.2 + Math.sin(s) * rad * 0.62, up * 1.6);
          }
          loop.set(BABYLON.MeshBuilder.CreateTube('stringClosed', { path: loop.path, radius: 0.032, instance: loop.get() }));
          // 열린 끈: 양 끝이 자유롭게 움직이는 정상파 (끝이 배, 안쪽에 마디 n개)
          for (let i = 0; i <= SEG; i++) {
            const s = i / SEG * Math.PI;
            const a = 0.16 * Math.cos(nO * s) * Math.cos(w * t), b2 = 0.1 * Math.cos(nO * s) * Math.sin(w * t + 0.6);
            open.path[i].set(-0.72 + 1.44 * i / SEG, -0.5 + a, b2);
          }
          open.set(BABYLON.MeshBuilder.CreateTube('stringOpen', { path: open.path, radius: 0.026, instance: open.get() }));
          ends[0].position.copyFrom(open.path[0]); ends[1].position.copyFrom(open.path[SEG]);
        });
        this.animatedNodes.push({ node: rest, rotY: 0.0 });
      },

      // 3. 중성미자: 전자·뮤온·타우 세 종류 사이를 오가는 진동
      buildNeutrino(root) {
        const cols = [new BABYLON.Color3(0.25, 0.75, 1.0), new BABYLON.Color3(0.45, 1.0, 0.6), new BABYLON.Color3(1.0, 0.55, 0.85)];
        const core = BABYLON.MeshBuilder.CreateSphere('neutrinoCore', { diameter: 0.62, segments: 32 }, this.scene);
        const cMat = new BABYLON.StandardMaterial('neutrinoCoreMat', this.scene);
        cMat.diffuseColor = new BABYLON.Color3(0.1, 0.1, 0.15); cMat.alpha = 0.55; cMat.specularColor = BABYLON.Color3.Black();
        cMat.emissiveFresnelParameters = new BABYLON.FresnelParameters(); cMat.emissiveFresnelParameters.power = 1.6; cMat.emissiveFresnelParameters.bias = 0.15;
        cMat.emissiveFresnelParameters.rightColor = BABYLON.Color3.Black();
        core.material = cMat; core.parent = root;
        const names = [['νₑ', '전자 중성미자'], ['νμ', '뮤온 중성미자'], ['ντ', '타우 중성미자']];
        const sats = names.map(([sym, ko], i) => {
          const a = i * Math.PI * 2 / 3 + Math.PI / 2, pos = new BABYLON.Vector3(Math.cos(a) * 0.68, Math.sin(a) * 0.62 - 0.02, 0);
          const sp = BABYLON.MeshBuilder.CreateSphere('neutrinoFlavor' + i, { diameter: 0.36, segments: 20 }, this.scene);
          const m = new BABYLON.StandardMaterial('neutrinoFlavorMat' + i, this.scene);
          m.diffuseColor = cols[i].scale(0.5); m.emissiveColor = cols[i].scale(0.75); m.alpha = 0.9; sp.material = m; sp.position.copyFrom(pos); sp.parent = root;
          this.makeLabel(root, sym, { size: 0.22, color: cols[i].toHexString(), sub: ko, x: pos.x, y: pos.y - 0.3 });
          return sp;
        });
        // 지나가는 흔적: 아무것과도 부딪히지 않고 곧게 지나간다
        const trail = BABYLON.MeshBuilder.CreateLines('neutrinoTrail', { points: [new BABYLON.Vector3(-1, 0, -0.25), new BABYLON.Vector3(1, 0, -0.25)] }, this.scene);
        trail.color = new BABYLON.Color3(0.6, 0.85, 1); trail.alpha = 0.3; trail.parent = root; trail.isPickable = false;
        const mix = new BABYLON.Color3();
        this.addTicker(root, (dt, t) => {
          // 세 확률의 합은 항상 1. 서로 다른 박자로 오르내린다 (실제 진동을 단순화한 그림)
          const a = 0.5 + 0.5 * Math.sin(t * 1.3), b = 0.5 + 0.5 * Math.sin(t * 0.8 + 2.1), c = 0.5 + 0.5 * Math.sin(t * 1.05 + 4.0);
          const sum = a + b + c, P = [a / sum, b / sum, c / sum];
          mix.set(0, 0, 0);
          P.forEach((p, i) => { const sc = 0.45 + 1.25 * Math.sqrt(p); sats[i].scaling.set(sc, sc, sc); mix.addInPlace(cols[i].scale(p)); });
          cMat.emissiveFresnelParameters.leftColor = mix; cMat.emissiveColor = mix.scale(0.25);
        });
      },

      // 4. 쿼크: 세 세대 여섯 종류. 공 크기는 콤프턴 파장(질량이 클수록 짧다)을 로그로 줄여 그린 것
      buildQuark(root) {
        const HBARC = 197.327; // MeV·fm
        const Q = [
          { s: 'u', ko: '위', m: 2.16, q: '+⅔', col: 0, row: 0 }, { s: 'd', ko: '아래', m: 4.70, q: '−⅓', col: 0, row: 1 },
          { s: 'c', ko: '맵시', m: 1273, q: '+⅔', col: 1, row: 0 }, { s: 's', ko: '기묘', m: 93.5, q: '−⅓', col: 1, row: 1 },
          { s: 't', ko: '꼭대기', m: 172570, q: '+⅔', col: 2, row: 0 }, { s: 'b', ko: '바닥', m: 4183, q: '−⅓', col: 2, row: 1 },
        ];
        const RGB = [new BABYLON.Color3(1, 0.22, 0.25), new BABYLON.Color3(0.2, 0.9, 0.35), new BABYLON.Color3(0.25, 0.5, 1)];
        const fmt = (m) => m >= 1000 ? (m / 1000).toFixed(m >= 100000 ? 0 : 2).replace(/\.?0+$/, '') + ' GeV' : m.toFixed(m < 10 ? 1 : 0) + ' MeV';
        const items = Q.map((q, i) => {
          const lam = HBARC / q.m;                                   // 환산 콤프턴 파장 (fm)
          const r = 0.085 + 0.034 * (Math.log10(lam) + 3);           // 로그로 줄인 반지름
          const x = (q.col - 1) * 0.62, y = q.row === 0 ? 0.42 : -0.28;
          const sp = BABYLON.MeshBuilder.CreateSphere('quark_' + q.s, { diameter: 2 * r, segments: 28 }, this.scene);
          const mat = new BABYLON.StandardMaterial('quarkMat_' + q.s, this.scene);
          mat.specularColor = new BABYLON.Color3(0.5, 0.5, 0.5); mat.specularPower = 40;
          sp.material = mat; sp.position.set(x, y, 0); sp.parent = root;
          // 흐릿한 가장자리: 딱딱한 공이 아니라 퍼져 있는 범위임을 나타낸다
          const halo = BABYLON.MeshBuilder.CreateSphere('quarkHalo_' + q.s, { diameter: 2 * r * 1.28, segments: 20 }, this.scene);
          const hm = new BABYLON.StandardMaterial('quarkHaloMat_' + q.s, this.scene);
          hm.alpha = 0.22; hm.diffuseColor = BABYLON.Color3.Black(); hm.specularColor = BABYLON.Color3.Black();
          hm.emissiveFresnelParameters = new BABYLON.FresnelParameters(); hm.emissiveFresnelParameters.power = 2.2; hm.emissiveFresnelParameters.rightColor = BABYLON.Color3.Black();
          halo.material = hm; halo.position.copyFrom(sp.position); halo.parent = root; halo.isPickable = false;
          this.makeLabel(root, `${q.s} ${q.ko}`, { size: 0.2, color: '#ffffff', sub: `${fmt(q.m)} · 전하 ${q.q}`, x, y: y - r - 0.14 });
          return { sp, mat, hm, phase: i * 1.7 };
        });
        // 세대 구분선과 이름
        ['1세대', '2세대', '3세대'].forEach((g, i) => this.makeLabel(root, g, { size: 0.1, color: '#94a3b8', x: (i - 1) * 0.62, y: 0.9 }));
        this.makeLabel(root, '무거울수록 작게 그렸다', { size: 0.2, color: '#fbbf24', sub: '공 크기 = 콤프턴 파장 (실제 크기는 미측정)', y: -0.88 });
        const tmp = new BABYLON.Color3();
        this.addTicker(root, (dt, t) => {
          // 색전하: 글루온을 주고받으며 적 → 녹 → 청으로 계속 바뀐다
          for (const it of items) {
            const u = (t * 0.55 + it.phase) % 3, a = Math.floor(u), f = u - a, e = f * f * (3 - 2 * f);
            BABYLON.Color3.LerpToRef(RGB[a], RGB[(a + 1) % 3], e, tmp);
            it.mat.diffuseColor.copyFrom(tmp); it.mat.emissiveColor.copyFrom(tmp).scaleInPlace(0.42);
            it.hm.emissiveFresnelParameters.leftColor = tmp.clone();
            it.sp.position.z = 0.03 * Math.sin(t * 2.3 + it.phase);
          }
        });
      },

      // 5. 양성자: 위·위·아래 쿼크 셋이 글루온 다발(Y자 끈)로 묶여 있고, 그 사이에서 쿼크–반쿼크 쌍이 생겼다 사라진다
      buildProton(root) {
        const shell = BABYLON.MeshBuilder.CreateSphere('protonShell', { diameter: 1.96, segments: 40 }, this.scene);
        const sm = new BABYLON.StandardMaterial('protonShellMat', this.scene);
        sm.diffuseColor = new BABYLON.Color3(0.25, 0.12, 0.05); sm.alpha = 0.16; sm.specularColor = BABYLON.Color3.Black(); sm.backFaceCulling = false;
        sm.emissiveFresnelParameters = new BABYLON.FresnelParameters(); sm.emissiveFresnelParameters.power = 2.4;
        sm.emissiveFresnelParameters.leftColor = new BABYLON.Color3(1, 0.6, 0.25); sm.emissiveFresnelParameters.rightColor = BABYLON.Color3.Black();
        shell.material = sm; shell.parent = root;
        const RGB = [new BABYLON.Color3(1, 0.22, 0.25), new BABYLON.Color3(0.2, 0.9, 0.35), new BABYLON.Color3(0.25, 0.5, 1)];
        const kinds = [['u', '+⅔'], ['u', '+⅔'], ['d', '−⅓']];
        const quarks = kinds.map(([s, q], i) => {
          const sp = BABYLON.MeshBuilder.CreateSphere('protonQuark' + i, { diameter: s === 'u' ? 0.3 : 0.27, segments: 24 }, this.scene);
          const mat = new BABYLON.StandardMaterial('protonQuarkMat' + i, this.scene); mat.specularPower = 40;
          sp.material = mat; sp.parent = root;
          const lbl = this.makeLabel(root, s, { size: 0.2, color: '#ffffff', sub: `전하 ${q}` });
          return { sp, mat, lbl, pos: new BABYLON.Vector3() };
        });
        // 글루온 다발: 쿼크 셋에서 가운데 이음점으로 모이는 Y자 끈 (구불거리며 떤다)
        const SEG = 24;
        const tubes = quarks.map((q, i) => {
          const path = []; for (let k = 0; k <= SEG; k++) path.push(new BABYLON.Vector3(k * 0.01, 0, 0));
          let tube = BABYLON.MeshBuilder.CreateTube('protonGluon' + i, { path, radius: 0.035, tessellation: 8, updatable: true, cap: BABYLON.Mesh.NO_CAP }, this.scene);
          tube.material = this.createMaterial('protonGluonMat' + i, '#fde68a', '#f59e0b', 0.85); tube.parent = root; tube.isPickable = false;
          return { path, get: () => tube, set: (v) => { tube = v; } };
        });
        // 바다 쿼크: 쿼크–반쿼크 쌍이 잠깐 나타났다 사라진다
        const seaMat = [this.createMaterial('protonSeaQ', '#93c5fd', '#3b82f6', 0.9), this.createMaterial('protonSeaAQ', '#fca5a5', '#ef4444', 0.9)];
        const sea = [];
        for (let i = 0; i < 7; i++) {
          const a = BABYLON.MeshBuilder.CreateSphere('protonSea' + i + 'a', { diameter: 0.075, segments: 10 }, this.scene);
          const b = BABYLON.MeshBuilder.CreateSphere('protonSea' + i + 'b', { diameter: 0.075, segments: 10 }, this.scene);
          a.material = seaMat[0]; b.material = seaMat[1]; a.parent = root; b.parent = root;
          sea.push({ a, b, c: new BABYLON.Vector3(), d: new BABYLON.Vector3(), phase: Math.random() * 5, period: 0.9 + Math.random() * 1.3, done: false });
        }
        const rnd = (v, r) => { do { v.set(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1); } while (v.lengthSquared() > 1); v.scaleInPlace(r); };
        sea.forEach((s) => { rnd(s.c, 0.7); rnd(s.d, 1); s.d.normalize(); });
        const J = new BABYLON.Vector3(), tmp = new BABYLON.Color3(), n1 = new BABYLON.Vector3(), n2 = new BABYLON.Vector3(), dir = new BABYLON.Vector3();
        this.addTicker(root, (dt, t) => {
          // 쿼크 셋은 반지름 0.5 안팎에서 쉬지 않고 움직인다. 색은 서로 달라서 합치면 항상 흰색(무색)
          J.set(0, 0, 0);
          quarks.forEach((q, i) => {
            const a = t * 0.9 + i * Math.PI * 2 / 3;
            q.pos.set(Math.cos(a) * 0.5 + 0.08 * Math.sin(t * 3.1 + i), Math.sin(a * 1.0) * 0.36 * Math.cos(i + t * 0.4) + 0.1 * Math.sin(t * 2.3 + i * 2), Math.sin(a) * 0.5 + 0.08 * Math.cos(t * 2.7 + i));
            q.sp.position.copyFrom(q.pos); q.lbl.position.set(q.pos.x, q.pos.y + 0.27, q.pos.z);
            const u = (t * 0.7) % 3, k = Math.floor(u), f = u - k, e = f * f * (3 - 2 * f);
            BABYLON.Color3.LerpToRef(RGB[(i + k) % 3], RGB[(i + k + 1) % 3], e, tmp);
            q.mat.diffuseColor.copyFrom(tmp); q.mat.emissiveColor.copyFrom(tmp).scaleInPlace(0.45);
            J.addInPlace(q.pos);
          });
          J.scaleInPlace(1 / 3);
          quarks.forEach((q, i) => {
            const tb = tubes[i];
            q.pos.subtractToRef(J, dir); const len = dir.length(); dir.scaleInPlace(1 / len);
            BABYLON.Vector3.CrossToRef(dir, BABYLON.Axis.Y, n1); if (n1.lengthSquared() < 1e-6) n1.set(1, 0, 0); n1.normalize();
            BABYLON.Vector3.CrossToRef(dir, n1, n2);
            for (let k = 0; k <= SEG; k++) {
              const s = k / SEG, env = Math.sin(s * Math.PI) * 0.045;   // 양 끝은 고정, 가운데가 구불거린다
              const w1 = env * Math.sin(s * 14 - t * 9 + i), w2 = env * Math.cos(s * 14 - t * 9 + i);
              tb.path[k].set(J.x + dir.x * len * s + n1.x * w1 + n2.x * w2, J.y + dir.y * len * s + n1.y * w1 + n2.y * w2, J.z + dir.z * len * s + n1.z * w1 + n2.z * w2);
            }
            tb.set(BABYLON.MeshBuilder.CreateTube('protonGluon' + i, { path: tb.path, radius: 0.035, instance: tb.get() }));
          });
          for (const s of sea) {
            const u = ((t + s.phase) % s.period) / s.period, sc = Math.sin(u * Math.PI), sep = 0.03 + 0.13 * sc;
            s.a.position.set(s.c.x + s.d.x * sep, s.c.y + s.d.y * sep, s.c.z + s.d.z * sep);
            s.b.position.set(s.c.x - s.d.x * sep, s.c.y - s.d.y * sep, s.c.z - s.d.z * sep);
            s.a.scaling.setAll(sc + 0.001); s.b.scaling.setAll(sc + 0.001);
            if (u < 0.05 && !s.done) { rnd(s.c, 0.7); rnd(s.d, 1); s.d.normalize(); s.done = true; } else if (u > 0.5) s.done = false;
          }
        });
      },
    });
