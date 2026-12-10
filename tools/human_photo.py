# 인간 사진(앞·뒤)으로 입체 모형 자료 tools/human_photo.js 를 만든다.
#   1) 4배로 키우고(JPEG 잡티 제거 → Lanczos → 약한 선명화) 흰 배경을 지운다
#   2) 뒤 사진을 좌우로 뒤집어 앞 사진의 윤곽에 맞게 줄마다 늘이고 줄인다 → 앞·뒤가 같은 윤곽을 쓰므로 빈틈없이 닫힌다
#   3) 윤곽 안에서 푸아송 방정식을 풀어 두께를 만든다 (팔다리는 둥글게, 몸통은 실제 두께로 눌러서)
# 원본: Wikimedia Commons "Clothed human male front.jpg" / "Clothed human male back.jpg" (Jhenderson777, CC BY-SA 4.0)
# 사용: python tools/human_photo.py <front.jpg> <back.jpg> [미리보기 폴더]
import sys, io, base64
from PIL import Image
import numpy as np, cv2
from scipy import ndimage as ndi
from scipy.sparse import lil_matrix, csr_matrix
from scipy.sparse.linalg import spsolve

K = 4                     # 확대 배율
ZMAX = 0.26               # 두께 그림에서 255 가 뜻하는 값 (키 = 2 인 단위)


def cutout(path):
    bgr = cv2.imread(path)
    bgr = cv2.fastNlMeansDenoisingColored(bgr, None, 3, 3, 5, 15)                   # JPEG 블록·잡티
    big = cv2.resize(bgr, None, fx=K, fy=K, interpolation=cv2.INTER_LANCZOS4)
    blur = cv2.GaussianBlur(big, (0, 0), 2.2)
    big = cv2.addWeighted(big, 1.55, blur, -0.55, 0)                                # 약한 선명화
    a = cv2.cvtColor(big, cv2.COLOR_BGR2RGB).astype(np.int16)
    near_white = (255 - a).max(axis=2) < 34
    lab, n = ndi.label(near_white)
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    sizes = ndi.sum(near_white, lab, range(1, n + 1))
    holes = {i + 1 for i, s in enumerate(sizes) if s > 100 * K * K}                 # 다리 사이처럼 몸에 둘러싸인 흰 배경
    fg = ~np.isin(lab, list(border | holes))
    fg = ndi.binary_opening(fg, iterations=K // 2)
    lab2, n2 = ndi.label(fg); s2 = ndi.sum(fg, lab2, range(1, n2 + 1)); fg = lab2 == (1 + int(np.argmax(s2)))
    fg = ndi.binary_erosion(fg, iterations=K)                                       # 흰 테 깎기
    fg = ndi.gaussian_filter(fg.astype(np.float32), K * 0.9) > 0.5                  # 계단 없는 매끈한 윤곽
    ys, xs = np.where(fg); x0, x1, y0, y1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    return a[y0:y1, x0:x1].astype(np.uint8), fg[y0:y1, x0:x1]


def spans(row, minlen):
    d = np.diff(np.concatenate([[0], row.astype(np.int8), [0]]))
    s, e = np.where(d == 1)[0], np.where(d == -1)[0]
    return [(a, b) for a, b in zip(s, e) if b - a >= minlen]


def fill_outside(rgb, mask):
    idx = ndi.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return rgb[idx[0], idx[1]]


front, fm = cutout(sys.argv[1])
back, bm = cutout(sys.argv[2])
H, W = fm.shape
PAD = 4 * K
front = np.pad(front, ((PAD, PAD), (PAD, PAD), (0, 0)), mode='edge'); fm = np.pad(fm, PAD)
H, W = fm.shape

# ---- 뒤 사진을 앞 윤곽에 맞춘다 (좌우를 뒤집은 뒤, 줄마다 토막끼리 짝지어 늘이고 줄임)
back = back[:, ::-1]; bm = bm[:, ::-1]
bh = H - 2 * PAD; bw = int(round(back.shape[1] * bh / back.shape[0]))
back = cv2.resize(back, (bw, bh), interpolation=cv2.INTER_LANCZOS4)
bm = cv2.resize(bm.astype(np.uint8), (bw, bh), interpolation=cv2.INTER_NEAREST) > 0
back = fill_outside(back, bm)
def skin(rgb, mask, y0, y1):
    """팔·손: 검은 옷 바깥의 밝은 살색 (목 아래 ~ 허벅지 사이에서만)"""
    r, g, b_ = [rgb[..., i].astype(int) for i in range(3)]
    sk = mask & (np.maximum(r, g) > 72) & (r > b_ + 12)
    sk[:y0] = False; sk[y1:] = False
    sk = ndi.binary_closing(ndi.binary_opening(sk, iterations=K), iterations=2 * K)
    lab, n = ndi.label(sk)
    if n:
        sz = ndi.sum(sk, lab, range(1, n + 1)); sk = np.isin(lab, [i + 1 for i, v in enumerate(sz) if v > 150 * K * K])
    return ndi.binary_dilation(sk, iterations=K) & mask


def landmarks(mask, body):
    h = mask.shape[0]; wd = mask.sum(axis=1)
    neck = int(0.06 * h) + int(np.argmin(wd[int(0.06 * h):int(0.22 * h)]))
    ys_, xs_ = np.where(body[int(0.30 * h):int(0.50 * h)]); cx = xs_.mean(); tol = 0.10 * body.shape[1]
    crotch = None
    for y in range(int(0.45 * h), int(0.75 * h)):                 # 몸 한가운데에 틈이 생기는 첫 줄
        g = leg_gap(body[y], cx, tol)
        if g and all(leg_gap(body[y2], cx, tol) for y2 in range(y, min(h, y + 6 * K))): crotch = y; break
    return neck, crotch, cx


def leg_gap(row, cx, tol):
    sp = spans(row, K)
    for (a, b), (c, d) in zip(sp, sp[1:]):
        if abs((b + c) / 2 - cx) < tol and c - b >= 2: return sp[0][0], b, c, sp[-1][1]
    return None


fmask = fm[PAD:H - PAD, PAD:W - PAD]; fimg = front[PAD:H - PAD, PAD:W - PAD]
nf0 = landmarks(fmask, fmask)[0]; nb0 = landmarks(bm, bm)[0]

arm_f = skin(fimg, fmask, nf0 + int(0.03 * bh), int(0.62 * bh)); arm_b = skin(back, bm, nb0 + int(0.03 * bh), int(0.62 * bh))
body_f, body_b = fmask & ~arm_f, bm & ~arm_b
(nf, cf, cxf), (nb, cb, cxb) = landmarks(fmask, body_f), landmarks(bm, body_b)
ky_f, ky_b = [0, nf], [0, nb]
if cf and cb: ky_f.append(cf); ky_b.append(cb)
ky_f.append(bh - 1); ky_b.append(bh - 1)
print('landmarks front', ky_f, 'back', ky_b)
ysrc = np.interp(np.arange(bh), ky_f, ky_b)                                           # 목·가랑이 높이를 맞춘 세로 대응
# 앞 사진의 팔: 살색 + (세 토막으로 갈라지는 줄의 바깥 토막)
for y in range(nf, int(0.62 * bh)):
    sp = spans(fmask[y], K)
    if len(sp) >= 3:
        arm_f[y, sp[0][0]:sp[0][1]] = True; arm_f[y, sp[-1][0]:sp[-1][1]] = True
arm_f = ndi.binary_dilation(arm_f, iterations=K) & fmask; body_f = fmask & ~arm_f


def edges(body, lo, hi, inward, cx):
    """줄마다 몸(팔 제외)의 토막 경계를 구해 세로로 매끈하게 다듬는다. 다리는 두 토막."""
    h = body.shape[0]; E = np.full((h, 4), np.nan)
    for y in range(h):
        sp = spans(body[y], K)
        if not sp: continue
        g = leg_gap(body[y], cx, 0.10 * body.shape[1]) if y >= hi else None
        E[y] = list(g) if g else [sp[0][0], np.nan, np.nan, sp[-1][1]]
    if inward:                                                    # 몸통 옆에 붙은 팔 자국을 떼어 낸다
        w = int(0.03 * h)
        hi2 = int(0.62 * h)
        E[lo:hi2, 0] = ndi.maximum_filter1d(np.nan_to_num(E[lo:hi2, 0], nan=-1e9), 2 * w + 1)
        E[lo:hi2, 3] = ndi.minimum_filter1d(np.nan_to_num(E[lo:hi2, 3], nan=1e9), 2 * w + 1)
    for c in range(4):
        v = ~np.isnan(E[:, c])
        if v.sum() > 10:
            seg = E[v, c]; seg = ndi.median_filter(seg, 6 * K + 1, mode='nearest'); E[v, c] = ndi.gaussian_filter1d(seg, 2.5 * K, mode='nearest')
    return E


sh_f, sh_b = nf + int(0.10 * bh), nb + int(0.10 * bh)             # 소매 아래 ~ 가랑이: 몸통 옆선
Ef, Eb = edges(body_f, sh_f, cf or int(0.55 * bh), False, cxf), edges(body_b, sh_b, cb or int(0.55 * bh), True, cxb)
mapx = np.zeros((H, W), np.float32); mapy = np.zeros((H, W), np.float32); ok = np.zeros((H, W), bool)
for y in range(bh):
    yb = int(round(ysrc[y])); f, b_ = Ef[y], Eb[yb]
    if np.isnan(f[0]) or np.isnan(b_[0]): continue
    if np.isnan(f[1]) or np.isnan(b_[1]): pairs = [((f[0], f[3]), (b_[0], b_[3]))]
    else: pairs = [((f[0], f[1]), (b_[0], b_[1])), ((f[2], f[3]), (b_[2], b_[3]))]
    for (a, b), (c, d) in pairs:
        a, b = int(round(a)), int(round(b))
        if b - a < 2: continue
        t = (np.arange(a, b) - a + 0.5) / (b - a)
        mapx[y + PAD, a + PAD:b + PAD] = c + t * (d - c) - 0.5; mapy[y + PAD, a + PAD:b + PAD] = ysrc[y]; ok[y + PAD, a + PAD:b + PAD] = True
idx = ndi.distance_transform_edt(~ok, return_distances=False, return_indices=True)   # 빈 곳은 가까운 값으로
mapx, mapy = mapx[idx[0], idx[1]], mapy[idx[0], idx[1]]
mapx = cv2.GaussianBlur(mapx, (0, 0), K * 1.5); mapy = cv2.GaussianBlur(mapy, (0, 0), K * 1.5)   # 줄 사이 어긋남 없애기
core = body_b.copy(); xsb = np.arange(bw)
for y in range(sh_b, int(0.62 * bh)):
    if not np.isnan(Eb[y, 0]): core[y] &= (xsb >= Eb[y, 0] + K) & (xsb <= Eb[y, 3] - K)
back_noarm = fill_outside(back, core)                                               # 뒤 사진의 팔은 지우고 옷 색으로 메움
backw = cv2.remap(back_noarm, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
# 팔과 손은 자세가 달라 맞출 수 없으므로 앞 사진의 팔을 그대로 쓴다 (조금 어둡게)
wa = cv2.GaussianBlur(np.pad(arm_f, PAD).astype(np.float32), (0, 0), K * 0.8)[..., None]
backw = (backw * (1 - wa) + front.astype(np.float32) * 0.93 * wa).astype(np.uint8)

# 손: 팔 덩어리(왼·오른)마다 맨 아래에서 손 길이(키의 약 10.5%)만큼
hand = np.zeros((H, W), np.float32); labA, nA = ndi.label(arm_f)
for i in range(1, nA + 1):
    comp = labA == i
    if comp.sum() < 400 * K * K: continue
    yb_ = np.where(comp.any(axis=1))[0].max(); y0_ = yb_ - int(0.105 * bh)
    ramp = np.clip((np.arange(bh) - y0_) / (0.02 * bh), 0, 1)[:, None]          # 손목에서 부드럽게 시작
    hand[PAD:H - PAD, PAD:W - PAD] = np.maximum(hand[PAD:H - PAD, PAD:W - PAD], comp * ramp)
hand = cv2.GaussianBlur(hand, (0, 0), K)
# 손등: 뒤에서는 손바닥이 보이면 안 되므로, 손바닥의 주름·밝은 살을 지우고 팔뚝 색에 가깝게 한다
armpix = front[PAD:H - PAD, PAD:W - PAD][arm_f & (hand[PAD:H - PAD, PAD:W - PAD] < 0.05)]
arm_col = np.median(armpix, axis=0) if len(armpix) else np.array([190, 150, 130])
smooth_front = cv2.GaussianBlur(fill_outside(front, fm), (0, 0), 3.5 * K).astype(np.float32)
dorsal = 0.45 * smooth_front + 0.55 * arm_col * 0.93
backw = (backw * (1 - hand[..., None]) + dorsal * hand[..., None]).astype(np.uint8)

# 사진의 손은 흐릿하고 손가락이 붙어 있어서 손목에서 잘라 낸다. 그 자리에 손가락이 있는 입체 손을 붙인다 (tools/human_part.js)
hands_js = []; yy_, xx_ = np.mgrid[0:bh, 0:W - 2 * PAD]; su = 2.0 / bh
for i in range(1, nA + 1):
    comp = labA == i
    if comp.sum() < 400 * K * K: continue
    yb_ = np.where(comp.any(axis=1))[0].max(); yw = yb_ - int(0.100 * bh); ye = yw - int(0.07 * bh)
    cen = lambda y: np.array([np.where(comp[y - 2 * K:y + 2 * K].any(axis=0))[0].mean(), y])
    pw, pe = cen(yw), cen(ye); d = (pw - pe) / np.linalg.norm(pw - pe)
    along = (xx_ - pw[0]) * d[0] + (yy_ - pw[1]) * d[1]; across = np.abs(-(xx_ - pw[0]) * d[1] + (yy_ - pw[1]) * d[0])
    ww = 2 * across[comp & (np.abs(along) < K)].max()                                 # 손목 폭
    col = np.median(fimg[comp & (along > -0.02 * bh) & (along < 0)], axis=0)
    fm[PAD:H - PAD, PAD:W - PAD] &= ~(comp & (along > 0.012 * bh))
    hands_js.append('{ x: %.4f, y: %.4f, dx: %.4f, dy: %.4f, w: %.4f, col: [%d, %d, %d] }' % (
        (pw[0] + PAD - W / 2) * su, 1 - pw[1] * su, d[0], -d[1], ww * su, col[0], col[1], col[2]))
lab_, n_ = ndi.label(fm); fm = lab_ == (1 + int(np.argmax(ndi.sum(fm, lab_, range(1, n_ + 1)))))
print('hands', hands_js)

# ---- 두께: 윤곽 안에서 ∇²h = -1 (가장자리 h = 0) → z = √(2h) 는 띠 모양에서 정확히 원 단면이 된다
DH = 560; s = DH / H; DW = int(round(W * s))
m = cv2.resize(fm.astype(np.float32), (DW, DH), interpolation=cv2.INTER_AREA) > 0.5
ids = -np.ones(m.shape, int); ids[m] = np.arange(m.sum()); n = int(m.sum())
ys, xs = np.where(m); rows, cols, vals = [np.arange(n)], [np.arange(n)], [np.full(n, 4.0)]
for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
    yy, xx = ys + dy, xs + dx
    inb = (yy >= 0) & (yy < DH) & (xx >= 0) & (xx < DW); nb = np.full(n, -1); nb[inb] = ids[yy[inb], xx[inb]]
    k = nb >= 0; rows.append(np.arange(n)[k]); cols.append(nb[k]); vals.append(np.full(k.sum(), -1.0))
A = csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(n, n))
h = spsolve(A.tocsc(), np.ones(n))
z = np.zeros(m.shape); z[m] = np.sqrt(2 * h) * (2.0 / (DH - 2 * PAD * s))           # 키 = 2 인 단위
yrel = (np.arange(DH) - PAD * s) / (DH - 2 * PAD * s)                                # 0 = 정수리, 1 = 발바닥
CAP = 0.132                                                                          # 몸통 반두께 (약 11.5 cm)
body = CAP * np.tanh(z / CAP)                                                        # 넓은 몸통은 납작하게, 가는 팔다리는 둥글게
head = np.clip((0.150 - yrel) / 0.035, 0, 1)[:, None]                                # 머리는 앞뒤로 깊다
foot = np.clip((yrel - 0.945) / 0.02, 0, 1)[:, None]                                 # 발은 앞으로 길다
zf = body * (1 + 0.55 * head + 1.3 * foot); zb = body * (1 + 0.65 * head + 0.25 * foot)
zb *= 1 - 0.18 * np.exp(-((yrel - 0.30) / 0.10) ** 2)[:, None]
hand_d = cv2.resize(hand, (DW, DH), interpolation=cv2.INTER_AREA)
zf *= 1 - 0.62 * hand_d; zb *= 1 - 0.62 * hand_d                                   # 손은 납작하다 (두께 약 3 cm)
# 옆면 정도: 가장자리 0 → 가운데 1. 앞·뒤 사진을 옆면에서 서로 섞어 이음매 띠를 없애는 데 쓴다
zloc = cv2.GaussianBlur(ndi.maximum_filter(body, size=int(0.10 * DH)), (0, 0), 0.02 * DH) + 1e-6
zn = cv2.resize(np.clip(body / zloc, 0, 1).astype(np.float32), (W, H), interpolation=cv2.INTER_LINEAR)
tt = np.clip(zn / 0.62, 0, 1); side = (0.5 * (1 - tt * tt * (3 - 2 * tt)))[..., None]   # 가장자리에서 0.5, 안쪽으로 0                       # 등은 가슴보다 평평하게
dep = np.zeros((DH, DW, 3), np.uint8)
dep[..., 0] = np.clip(zf / ZMAX * 255, 0, 255); dep[..., 1] = np.clip(zb / ZMAX * 255, 0, 255)

alpha = (ndi.gaussian_filter(fm.astype(np.float32), 1.0) * 255).astype(np.uint8)
out = {}
def rim_fill(rgb):
    """윤곽 근처는 옆면으로 길게 늘어나 보이므로, 조금 안쪽 색으로 채우고 고르게 해서 줄무늬를 없앤다"""
    inner = ndi.binary_erosion(fm, iterations=3 * K)
    f = fill_outside(rgb, inner); sm = cv2.GaussianBlur(f, (0, 0), 2.5 * K)
    w = cv2.GaussianBlur((~ndi.binary_erosion(fm, iterations=2 * K)).astype(np.float32), (0, 0), K)[..., None]
    return (f * (1 - w) + sm * w).astype(np.uint8)


F2, B2 = rim_fill(front).astype(np.float32), rim_fill(backw).astype(np.float32)
Fs, Bs = cv2.GaussianBlur(F2, (0, 0), 1.5 * K), cv2.GaussianBlur(B2, (0, 0), 1.5 * K)
mixF, mixB = (F2 * (1 - side) + Bs * side).astype(np.uint8), (B2 * (1 - side) + Fs * side).astype(np.uint8)
for name, rgb in (('front', mixF), ('back', mixB)):
    buf = io.BytesIO(); Image.fromarray(np.dstack([rgb, alpha]), 'RGBA').save(buf, 'WEBP', quality=90, method=6); out[name] = ('webp', buf.getvalue())
    print(name, rgb.shape[1], rgb.shape[0], len(buf.getvalue()))
    if len(sys.argv) > 3: Image.fromarray(np.dstack([rgb, alpha]), 'RGBA').save('%s/cut_%s.png' % (sys.argv[3], name))
buf = io.BytesIO(); Image.fromarray(dep, 'RGB').save(buf, 'PNG', optimize=True); out['depth'] = ('png', buf.getvalue()); print('depth', DW, DH, len(buf.getvalue()))
if len(sys.argv) > 3: Image.fromarray(dep, 'RGB').save('%s/depth.png' % sys.argv[3])
js = ("  // 인간 사진 자료 (tools/human_photo.py 로 생성). 출처: Wikimedia Commons 'Clothed human male front/back.jpg', Jhenderson777, CC BY-SA 4.0.\n"
      "  // front·back: 배경을 지우고 4배로 키운 앞·뒤 사진 (뒤는 앞 윤곽에 맞춰 변형). depth: 빨강 = 앞 두께, 초록 = 뒤 두께 (255 = %g)\n"
      "  const HUMAN_PHOTO = {\n    zmax: %g, pad: %g,\n    hands: [%s],\n" % (ZMAX, ZMAX, PAD / H, ", ".join(hands_js)))
for k, (ext, b) in out.items(): js += "    %s: 'data:image/%s;base64,%s',\n" % (k, ext, base64.b64encode(b).decode())
open('tools/human_photo.js', 'w', encoding='utf-8', newline='\n').write(js + "  };\n")
