# 거리 함수(SDF)로 적은 모양을 삼각형 그물로 바꾸는 공용 도구. tools/human_hand.py, tools/human_ear.py 가 쓴다.
import numpy as np


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def cone(p, a, b, r0, r1):
    """끝으로 갈수록 가늘어지는 둥근 막대까지의 거리, 그리고 막대 위 위치 t (0~1)"""
    ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1) - (r0 + t * (r1 - r0)), t


def mesh(sdf, lo, hi, VOX):
    """거리 함수 sdf 의 0 곡면을 서피스 넷으로 그물로 만든다. (꼭짓점 V, 삼각형 T, 바깥 법선 N) 을 돌려준다."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    # ---- 격자에서 거리 함수 값 구하기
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
    return V, T, N
