# 손 모형 자료 tools/human_hand.js 를 만든다.
#   · 손가락·손바닥·손목을 "거리 함수"로 적고 부드럽게 이어 붙여 한 덩어리 곡면으로 만든다 (원통을 이어 붙인 티가 나지 않게)
#   · 곡면은 서피스 넷(surface nets)으로 삼각형 그물로 바꾼다
#   · 꼭짓점마다 색 배율을 굽는다: 손가락 사이 그늘, 손바닥(밝고 붉음)·손등, 마디 주름, 손톱, 손끝의 붉은 기
# 좌표: 손목이 원점, +y 손끝, +x 엄지 쪽, 손바닥이 -z 를 향한다. 길이 단위는 m.
# 사용: python tools/human_hand.py [미리보기.png]
import sys, base64
import numpy as np

RAD = np.pi / 180
VOX = 0.0019


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def cone(p, a, b, r0, r1):
    """끝으로 갈수록 가늘어지는 둥근 막대까지의 거리, 그리고 막대 위 위치 t (0~1)"""
    ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1) - (r0 + t * (r1 - r0)), t


def direction(out_deg, curl_deg):
    a, c = out_deg * RAD, curl_deg * RAD
    return np.array([np.sin(a) * np.cos(c), np.cos(a) * np.cos(c), -np.sin(c)])


# ---- 뼈대: 손가락마다 마디 선분 [(시작, 끝, 시작 굵기, 끝 굵기), ...]
FINGERS = []          # 검지, 중지, 약지, 새끼
for n, (kx, ky, L, r, splay) in enumerate([(0.0300, 0.094, 0.074, 0.0093, 6), (0.0100, 0.100, 0.084, 0.0096, 1),
                                           (-0.0100, 0.096, 0.077, 0.0090, -4), (-0.0290, 0.086, 0.060, 0.0080, -10)]):
    p = np.array([kx, ky, -0.001]); segs = []
    for j, (frac, curl) in enumerate(zip((0.46, 0.30, 0.24), (12 + 3 * n, 33 + 4 * n, 52 + 5 * n))):
        q = p + direction(splay, curl) * L * frac
        segs.append((p, q, r * (1 - 0.085 * j), r * (1 - 0.085 * (j + 1)) * (0.93 if j == 2 else 1))); p = q
    FINGERS.append(segs)
p = np.array([0.0290, 0.020, -0.006]); THUMB = []
for L, r0, r1, out, curl in ((0.043, 0.0128, 0.0110, 46, 20), (0.034, 0.0106, 0.0096, 33, 28), (0.029, 0.0096, 0.0080, 22, 33)):
    q = p + direction(out, curl) * L; THUMB.append((p, q, r0, r1)); p = q


def finger_sdf(p, segs, k=0.0035):
    d = None
    for a, b, r0, r1 in segs:
        e = cone(p, a, b, r0, r1)[0]
        e = smin(e, np.linalg.norm(p - a, axis=1) - r0 * 1.07, 0.002)           # 마디가 살짝 불거진다
        d = e if d is None else smin(d, e, k)
    return d


def sdf(p):
    # 손바닥: 모서리가 둥근 납작한 상자 + 손등뼈 + 엄지 두덩 + 새끼 두덩
    q = np.abs(p - np.array([0.0, 0.052, 0.0])) - np.array([0.0290, 0.039, 0.0035])
    palm = np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(axis=1), 0) - 0.0120
    for segs in FINGERS:
        k0 = segs[0][0]; palm = smin(palm, cone(p, np.array([k0[0] * 0.5, 0.012, 0.0]), k0, 0.0115, 0.0100)[0], 0.006)
    palm = smin(palm, cone(p, np.array([0.012, 0.014, -0.006]), np.array([0.031, 0.046, -0.008]), 0.0135, 0.0120)[0], 0.008)
    palm = smin(palm, cone(p, np.array([-0.029, 0.016, -0.004]), np.array([-0.032, 0.060, -0.004]), 0.0105, 0.0095)[0], 0.008)
    pw = p * np.array([1 / 1.36, 1, 1])                                            # 손목은 옆으로 넓적하다
    palm = smin(palm, cone(pw, np.array([0, -0.034, 0.0]), np.array([0, 0.012, 0.0]), 0.0205, 0.0200)[0], 0.010)
    d = smin(palm, finger_sdf(p, THUMB), 0.006)
    f = None
    for segs in FINGERS:                                                           # 손가락끼리는 붙지 않게 그냥 최솟값
        e = finger_sdf(p, segs); f = e if f is None else np.minimum(f, e)
    return smin(d, f, 0.0045)


# ---- 격자에서 거리 함수 값 구하기
lo, hi = np.array([-0.050, -0.040, -0.075]), np.array([0.085, 0.190, 0.030])
shape = np.ceil((hi - lo) / VOX).astype(int) + 1
gx, gy, gz = [lo[i] + np.arange(shape[i]) * VOX for i in range(3)]
P = np.stack(np.meshgrid(gx, gy, gz, indexing='ij'), -1).reshape(-1, 3)
F = np.concatenate([sdf(P[i:i + 400000]) for i in range(0, len(P), 400000)]).reshape(shape)

# ---- 서피스 넷: 표면이 지나는 칸마다 꼭짓점 하나(모서리 교점들의 평균), 부호가 바뀌는 모서리마다 사각형 하나
ins = F < 0; cs = shape - 1
corner = lambda dx, dy, dz, A: A[dx:dx + cs[0], dy:dy + cs[1], dz:dz + cs[2]]
acc = np.zeros(tuple(cs) + (3,)); cnt = np.zeros(tuple(cs))
C = [(dx, dy, dz) for dx in (0, 1) for dy in (0, 1) for dz in (0, 1)]
for a in C:
    for b in C:
        if sum(abs(np.array(a) - np.array(b))) != 1 or a > b: continue
        fa, fb = corner(*a, F), corner(*b, F); m = (fa < 0) != (fb < 0)
        t = np.where(m, fa / np.where(m, fa - fb, 1), 0)
        for ax in range(3): acc[..., ax] += m * (a[ax] + t * (b[ax] - a[ax]))
        cnt += m
act = cnt > 0; vid = -np.ones(tuple(cs), int); vid[act] = np.arange(act.sum())
ii = np.argwhere(act); V = lo + (ii + acc[act] / cnt[act][:, None]) * VOX
quads = []
for ax in range(3):
    o = [0, 0, 0]; o[ax] = 1; u, v = [(1, 2), (2, 0), (0, 1)][ax]
    sl = [slice(1, shape[i] - 1) for i in range(3)]; sl[ax] = slice(0, shape[ax] - 1)
    a_in = ins[tuple(sl)]; sl2 = list(sl); sl2[ax] = slice(1, shape[ax]); b_in = ins[tuple(sl2)]
    e = np.argwhere(a_in != b_in); flip = a_in[a_in != b_in]
    e[:, [i for i in range(3) if i != ax]] += 1
    def cell(du, dv):
        c = e.copy(); c[:, u] -= du; c[:, v] -= dv; return vid[c[:, 0], c[:, 1], c[:, 2]]
    q = np.stack([cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)], 1); q[flip] = q[flip][:, ::-1]; quads.append(q)
Q = np.concatenate(quads); assert (Q >= 0).all()
T = np.concatenate([Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]])
for _ in range(2):                                                                 # 그물을 살짝 다듬어 계단 티를 없앤다
    s = np.zeros_like(V); c = np.zeros(len(V))
    for a, b in ((0, 1), (1, 2), (2, 0)):
        np.add.at(s, T[:, a], V[T[:, b]]); np.add.at(c, T[:, a], 1)
    V = 0.5 * V + 0.5 * s / c[:, None]
for _ in range(3):                                                                 # 다듬은 꼭짓점을 다시 정확한 곡면 위로 옮긴다
    g = np.stack([sdf(V + d) - sdf(V - d) for d in np.eye(3) * 0.0006], 1); g /= np.linalg.norm(g, axis=1, keepdims=True)
    V = V - sdf(V)[:, None] * g
eps = 0.0006; N = np.stack([sdf(V + d) - sdf(V - d) for d in np.eye(3) * eps], 1); N /= np.linalg.norm(N, axis=1, keepdims=True)
cen = V.mean(axis=0); tn = np.cross(V[T[:, 1]] - V[T[:, 0]], V[T[:, 2]] - V[T[:, 0]])
if (tn * N[T[:, 0]]).sum() < 0: T = T[:, ::-1]                                    # 바깥쪽이 앞면
print('hand mesh', len(V), 'verts', len(T), 'tris')

# ---- 색 배율 굽기
col = np.ones((len(V), 3))
ao = np.clip(0.5 * sdf(V + N * 0.005) / 0.005 + 0.5 * sdf(V + N * 0.013) / 0.013, 0, 1)
col *= (0.50 + 0.50 * ao ** 0.8)[:, None]                                          # 손가락 사이·주름의 그늘
palmar = np.clip(-N[:, 2] * 1.6 + 0.2, 0, 1)[:, None]
col *= palmar * np.array([1.13, 1.02, 0.99]) + (1 - palmar) * np.array([0.98, 0.95, 0.92])     # 손바닥은 밝고 붉다
Z = np.array([0, 0, 1.0])
for segs in FINGERS + [THUMB]:
    dall = finger_sdf(V, segs)
    near = dall < 0.0025
    for j, (a, b, r0, r1) in enumerate(segs):
        d, t = cone(V, a, b, r0, r1); on = near & (d < 0.003)
        ax = (b - a) / np.linalg.norm(b - a); L = np.linalg.norm(b - a); s_al = t * L
        dors = Z - (Z @ ax) * ax; dors /= np.linalg.norm(dors); lat = np.cross(ax, dors)
        rel = V - (a + np.outer(t, b - a)); hd, hl = rel @ dors, rel @ lat; r = r0 + t * (r1 - r0)
        back = np.clip(hd / r * 2.2, 0, 1) * on; front = np.clip(-hd / r * 2.2, 0, 1) * on
        # 마디 주름: 마디 시작 쪽에 손등은 세 줄, 손바닥 쪽은 한 줄
        w = sum(np.exp(-((s_al - o) / 0.0008) ** 2) for o in (0.0005, 0.0026, 0.0047))
        col *= (1 - 0.16 * np.clip(w, 0, 1) * back)[:, None]
        col *= (1 - 0.22 * np.exp(-((s_al - 0.0012) / 0.0010) ** 2) * front)[:, None]
        if j == len(segs) - 1:                                                     # 끝마디: 손톱과 붉은 손끝
            nail = on & (hd > 0.38 * r) & (np.abs(hl) < 0.74 * r) & (t > 0.36) & (t < 0.985)
            edge = np.clip((0.985 - t) / 0.06, 0, 1)                               # 손톱 끝의 흰 테
            ncol = np.array([1.34, 1.16, 1.12])[None] * edge[:, None] + np.array([1.5, 1.45, 1.38])[None] * (1 - edge[:, None])
            col[nail] = (ncol * (0.80 + 0.20 * ao[:, None]))[nail]
            rim = on & ~nail & (hd > 0.25 * r) & (np.abs(hl) < 0.86 * r) & (t > 0.30)
            col[rim] *= 0.90                                                       # 손톱 둘레 살
            tip = (np.clip((t - 0.45) / 0.5, 0, 1) * front)[:, None]
            col *= 1 + tip * (np.array([1.10, 0.95, 0.93]) - 1)
# 손바닥 굵은 손금 세 줄
x, y = V[:, 0], V[:, 1]; pm = palmar[:, 0] * (y > 0.01) * (y < 0.095)
for fn in (lambda x: 0.078 - 0.10 * (x + 0.005) ** 2 * 20 + 0.10 * x, lambda x: 0.062 + 0.18 * x - 4.0 * x * x, lambda x: 0.045 + 1.0 * (x - 0.004) - 14.0 * (x - 0.004) ** 2):
    col *= (1 - 0.09 * np.exp(-((y - fn(x)) / 0.0009) ** 2) * pm)[:, None]
for _ in range(2):                                                                 # 색을 이웃끼리 고르게 해 얼룩을 없앤다
    s_ = np.zeros_like(col); c_ = np.zeros(len(V))
    for a, b in ((0, 1), (1, 2), (2, 0)):
        np.add.at(s_, T[:, a], col[T[:, b]]); np.add.at(c_, T[:, a], 1)
    col = 0.5 * col + 0.5 * s_ / c_[:, None]
col8 = np.clip(col / 1.6 * 255, 0, 255).astype(np.uint8)

q = np.round((V - lo) / (hi - lo).max() * 65535).astype(np.uint16)
assert len(V) < 65536
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
open('tools/human_hand.js', 'w', encoding='utf-8', newline='\n').write(
    "  // 손 모형 자료 (tools/human_hand.py 로 생성). 손목이 원점, +y 손끝, +x 엄지 쪽, 손바닥이 -z. pos 는 16비트 정수 (lo + 값/65535*size, 단위 m), col 은 색 배율 (값/255*1.6)\n"
    "  const HUMAN_HAND = { lo: [%g, %g, %g], size: %g,\n    pos: '%s',\n    col: '%s',\n    idx: '%s' };\n" % (lo[0], lo[1], lo[2], (hi - lo).max(), b64(q), b64(col8), b64(T.astype(np.uint16))))

if len(sys.argv) > 1:                                                              # 미리보기: 손바닥 쪽과 손등 쪽을 간단히 그린다
    from PIL import Image
    S = 5000; im = np.zeros((int(0.24 * S), int(0.30 * S), 3)); zb = np.full(im.shape[:2], -9.0)
    base = np.array([205, 160, 140.0]); light = np.array([0.3, 0.3, 0.9]); light /= np.linalg.norm(light)
    for k, sgn in enumerate((-1, 1)):
        vis = N[:, 2] * sgn > 0.05; sh = 0.45 + 0.55 * np.clip(N[vis] @ (light * np.array([1, 1, sgn])), 0, 1)
        px = ((V[vis, 0] * (-sgn) + 0.075) * S).astype(int) + k * int(0.15 * S); py = ((0.195 - V[vis, 1]) * S).astype(int)
        for dx in range(-3, 4):
            for dy in range(-3, 4):
                yy, xx = py + dy, px + dx; z = V[vis, 2] * sgn; m = z > zb[yy, xx]
                zb[yy[m], xx[m]] = z[m]; im[yy[m], xx[m]] = (base * col[vis] * sh[:, None])[m]
    Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(sys.argv[1])
