# 귀 모형 자료 tools/human_ear.js 를 만든다 (손과 같은 방식: 거리 함수 → 한 덩어리 곡면 → 꼭짓점 색 굽기).
#   · 귓바퀴 판, 귓바퀴 테(이륜), 안쪽 둔덕(대이륜), 귓구멍 앞 오목(이갑개), 귀구슬(이주), 귓불, 머리에 묻히는 뿌리
# 좌표: 귀 앞쪽이 머리에 붙는 자리가 원점, +x 머리 바깥쪽, +y 위, +z 뒤통수 쪽. 길이 단위는 m.
# 사용: python tools/human_ear.py [미리보기.png]
import sys, base64
import numpy as np
from sdf_mesh import smin, mesh

RAD = np.pi / 180
VOX = 0.0012
A, Bv = 0.0165, 0.0320                    # 귓바퀴 반너비(앞뒤), 반높이
OPEN, TILT = 23 * RAD, 9 * RAD            # 머리에서 벌어진 각, 위쪽이 뒤로 기운 각


def ear_coords(p):
    """모형 좌표 → 귓바퀴 판 좌표 (u 뒤쪽, v 위, w 판에서 바깥쪽)"""
    X, Y, Z = p[:, 0], p[:, 1], p[:, 2]
    v = Y * np.cos(TILT) + Z * np.sin(TILT); Zt = -Y * np.sin(TILT) + Z * np.cos(TILT)
    return Zt * np.cos(OPEN) + X * np.sin(OPEN) - A, v, -Zt * np.sin(OPEN) + X * np.cos(OPEN)


def ellipsoid(u, v, w, c, r):
    return (np.sqrt(((u - c[0]) / r[0]) ** 2 + ((v - c[1]) / r[1]) ** 2 + ((w - c[2]) / r[2]) ** 2) - 1) * min(r)


def outline(u, v, a, b, cu=0.0, cv=0.0, top=0.0):
    """달걀꼴 윤곽까지의 (어림) 거리와 둘레 각. top > 0 이면 위쪽이 넓고 뒤로 기운다"""
    sv = np.clip((v - cv) / b, -1, 1); aa = a * (1 + top * sv); uu = u - cu - 0.0028 * top / 0.22 * sv if top else u - cu
    return (np.sqrt((uu / aa) ** 2 + ((v - cv) / b) ** 2) - 1) * a, np.arctan2((v - cv) / b, uu / aa)


def parts(p):
    u, v, w = ear_coords(p)
    d2, th = outline(u, v, A, Bv, top=0.22)
    # 가운데가 오목한 얇은 판 (귓구멍 앞이 가장 깊다)
    bowl = -0.0050 * np.exp(-((u + 0.0020) / 0.0070) ** 2 - ((v + 0.0030) / 0.0105) ** 2)
    ww = w - bowl; t = 0.0013
    q0, q1 = d2, np.abs(ww) - t
    plate = np.sqrt(np.maximum(q0, 0) ** 2 + np.maximum(q1, 0) ** 2) + np.minimum(np.maximum(q0, q1), 0) - 0.0011
    # 귓바퀴 테: 앞쪽 위에서 시작해 위를 돌아 뒤로 내려와 귓불 위에서 사라진다
    deg = np.degrees(th)                                                   # 0 = 뒤, 90 = 위, ±180 = 앞, -90 = 아래
    on = np.clip((deg + 62) / 30, 0, 1) * np.clip((178 - deg) / 55, 0, 1)  # -62° ~ 178° 구간, 앞쪽으로 갈수록 서서히 낮아진다
    on = np.where(deg < -100, 0, on)
    helix = np.sqrt((d2 + 0.0012) ** 2 + (w - 0.0022) ** 2) - (0.0029 * on - 0.004 * (1 - on))
    # 안쪽 둔덕: 테 안쪽을 따라 도는 낮은 능선 (뒤쪽·위쪽만)
    d3, th3 = outline(u, v, 0.0085, 0.0170, cu=0.0015, cv=0.0015)
    deg3 = np.degrees(th3); on3 = np.clip((deg3 + 75) / 30, 0, 1) * np.clip((125 - deg3) / 30, 0, 1); on3 = np.where(deg3 < -110, 0, on3)
    anti = np.sqrt(d3 ** 2 + (ww - 0.0020) ** 2) - (0.0026 * on3 - 0.004 * (1 - on3))
    tragus = ellipsoid(u, v, w, (-0.0125, -0.0050, 0.0010), (0.0042, 0.0058, 0.0034))          # 귀구슬
    anti_tr = ellipsoid(u, v, w, (0.0035, -0.0165, 0.0005), (0.0040, 0.0036, 0.0030))          # 맞구슬
    lobe = ellipsoid(u, v, w, (-0.0015, -0.0255, 0.0002), (0.0088, 0.0085, 0.0040))            # 귓불
    root = ellipsoid(u, v, w, (-0.0115, 0.0010, -0.0060), (0.0095, 0.0230, 0.0085))            # 머리 속에 묻히는 뿌리
    return plate, helix, anti, tragus, anti_tr, lobe, root, (u, v, w, bowl)


def sdf(p):
    plate, helix, anti, tragus, anti_tr, lobe, root, _ = parts(p)
    d = smin(plate, helix, 0.0022); d = smin(d, anti, 0.0036); d = smin(d, lobe, 0.0035)
    d = smin(d, tragus, 0.0025); d = smin(d, anti_tr, 0.0022)
    return smin(d, root, 0.0045)


lo, hi = np.array([-0.020, -0.042, -0.014]), np.array([0.028, 0.042, 0.044])
V, T, N = mesh(sdf, lo, hi, VOX)
print('ear mesh', len(V), 'verts', len(T), 'tris')

# ---- 색 배율 굽기: 오목한 곳의 그늘, 귓구멍, 테와 귓불의 붉은 기
u, v, w, bowl = parts(V)[-1]
col = np.ones((len(V), 3))
ao = np.clip(0.4 * sdf(V + N * 0.0025) / 0.0025 + 0.6 * sdf(V + N * 0.0070) / 0.0070, 0, 1)
col *= (0.52 + 0.48 * ao ** 0.8)[:, None]
outer = np.clip(N @ np.array([np.cos(OPEN), 0, -np.sin(OPEN)]) * 2, 0, 1)                    # 바깥을 보는 면
hole = np.exp(-((u + 0.0055) / 0.0030) ** 2 - ((v + 0.0045) / 0.0038) ** 2) * outer
col *= (1 - 0.50 * hole)[:, None]                                                            # 귓구멍
deep = np.clip(-bowl / 0.005, 0, 1)[:, None] * outer[:, None]
col *= 1 + deep * (np.array([0.93, 0.84, 0.82]) - 1)                                         # 오목한 안쪽은 붉고 어둡다
d2 = outline(u, v, A, Bv, top=0.22)[0]
rimw = np.clip(1 + d2 / 0.006, 0, 1)[:, None]
col *= 1 + rimw * (np.array([1.05, 0.95, 0.93]) - 1)                                         # 테와 귓불은 피가 비쳐 조금 붉다
for _ in range(2):
    s_ = np.zeros_like(col); c_ = np.zeros(len(V))
    for a, b in ((0, 1), (1, 2), (2, 0)):
        np.add.at(s_, T[:, a], col[T[:, b]]); np.add.at(c_, T[:, a], 1)
    col = 0.5 * col + 0.5 * s_ / c_[:, None]
col8 = np.clip(col / 1.6 * 255, 0, 255).astype(np.uint8)

size = (hi - lo).max(); q = np.round((V - lo) / size * 65535).astype(np.uint16)
assert len(V) < 65536
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
open('tools/human_ear.js', 'w', encoding='utf-8', newline='\n').write(
    "  // 귀 모형 자료 (tools/human_ear.py 로 생성). 머리에 붙는 자리가 원점, +x 머리 바깥쪽, +y 위, +z 뒤통수 쪽. pos 는 16비트 정수 (lo + 값/65535*size, 단위 m), col 은 색 배율 (값/255*1.6)\n"
    "  const HUMAN_EAR = { lo: [%g, %g, %g], size: %g,\n    pos: '%s',\n    col: '%s',\n    idx: '%s' };\n" % (lo[0], lo[1], lo[2], size, b64(q), b64(col8), b64(T.astype(np.uint16))))

if len(sys.argv) > 1:                                                                        # 미리보기: 옆(바깥)에서, 뒤에서, 앞에서
    from PIL import Image
    S = 9000; cell = int(0.075 * S); im = np.zeros((int(0.095 * S), cell * 3, 3)); zb = np.full(im.shape[:2], -9.0)
    base = np.array([205, 160, 140.0])
    views = [(np.array([0, 0, 1.0]), np.array([1.0, 0, 0])),      # 바깥에서: 가로 = z, 깊이 = x
             (np.array([-1.0, 0, 0]), np.array([0, 0, 1.0])),     # 뒤에서: 가로 = -x, 깊이 = z
             (np.array([1.0, 0, 0]), np.array([0, 0, -1.0]))]     # 앞에서: 가로 = x, 깊이 = -z
    for k, (hx, dz) in enumerate(views):
        light = dz + np.array([0.0, 0.5, 0.0]) + hx * 0.4; light /= np.linalg.norm(light)
        vis = N @ dz > 0.02; sh = 0.40 + 0.60 * np.clip(N[vis] @ light, 0, 1)
        px = ((V[vis] @ hx + 0.035) * S).astype(int) + k * cell; py = ((0.047 - V[vis, 1]) * S).astype(int); z = V[vis] @ dz
        for dx in range(-6, 7):
            for dy in range(-6, 7):
                yy, xx = py + dy, px + dx; m = z > zb[yy, xx]
                zb[yy[m], xx[m]] = z[m]; im[yy[m], xx[m]] = (base * col[vis] * sh[:, None])[m]
    Image.fromarray(np.clip(im, 0, 255).astype(np.uint8)).save(sys.argv[1])
