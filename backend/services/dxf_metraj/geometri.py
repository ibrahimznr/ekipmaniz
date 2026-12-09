"""Küçük geometri yardımcıları ve basit ızgara dizini (Faz 5). Dış bağımlılık yok."""
from __future__ import annotations

import math
from collections import defaultdict


def uzunluk(s) -> float:
    return math.hypot(s[2] - s[0], s[3] - s[1])


def nokta_parca_mesafe(px, py, x1, y1, x2, y2):
    """Noktanın parçaya en kısa mesafesi ve parça üzerindeki en yakın nokta."""
    dx, dy = x2 - x1, y2 - y1
    L2 = dx * dx + dy * dy
    if L2 == 0:
        return math.hypot(px - x1, py - y1), (x1, y1)
    t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / L2))
    qx, qy = x1 + t * dx, y1 + t * dy
    return math.hypot(px - qx, py - qy), (qx, qy)


def _ccw(ax, ay, bx, by, cx, cy):
    return (cy - ay) * (bx - ax) - (by - ay) * (cx - ax)


def kesisir(a, b, c, d) -> bool:
    """[a,b] ile [c,d] parçaları (uç noktalara değme hariç) kesişiyor mu."""
    d1 = _ccw(*c, *d, *a)
    d2 = _ccw(*c, *d, *b)
    d3 = _ccw(*a, *b, *c)
    d4 = _ccw(*a, *b, *d)
    return d1 * d2 < 0 and d3 * d4 < 0


def aci(s) -> float:
    """Parçanın yönü, 0..180 derece."""
    a = math.degrees(math.atan2(s[3] - s[1], s[2] - s[0])) % 180.0
    return a


def ayni_dogrultu(s1, s2, tol_derece=10.0) -> bool:
    f = abs(aci(s1) - aci(s2))
    return min(f, 180.0 - f) <= tol_derece


class Izgara:
    """Parça / nokta için sabit hücreli uzaysal dizin."""

    def __init__(self, hucre: float):
        self.h = max(hucre, 1e-6)
        self.d = defaultdict(list)

    def _hucreler(self, x1, y1, x2, y2):
        h = self.h
        for i in range(int(math.floor(min(x1, x2) / h)), int(math.floor(max(x1, x2) / h)) + 1):
            for j in range(int(math.floor(min(y1, y2) / h)), int(math.floor(max(y1, y2) / h)) + 1):
                yield i, j

    def ekle_kutu(self, idx, x1, y1, x2, y2):
        for c in self._hucreler(x1, y1, x2, y2):
            self.d[c].append(idx)

    def ekle_nokta(self, idx, x, y):
        self.d[(int(math.floor(x / self.h)), int(math.floor(y / self.h)))].append(idx)

    def ara(self, x1, y1, x2, y2):
        gor = set()
        for c in self._hucreler(x1, y1, x2, y2):
            for i in self.d.get(c, ()):
                if i not in gor:
                    gor.add(i)
                    yield i

    def yakin(self, x, y, r):
        return self.ara(x - r, y - r, x + r, y + r)


class BirlesimKumesi:
    def __init__(self, n):
        self.p = list(range(n))

    def bul(self, a):
        p = self.p
        while p[a] != a:
            p[a] = p[p[a]]
            a = p[a]
        return a

    def birlestir(self, a, b):
        ra, rb = self.bul(a), self.bul(b)
        if ra != rb:
            self.p[ra] = rb


def kutu_icinde(x, y, kutu) -> bool:
    return kutu[0] <= x <= kutu[2] and kutu[1] <= y <= kutu[3]


def cokgen_merkez(koseler):
    xs = koseler[0::2]
    ys = koseler[1::2]
    return (sum(xs) / len(xs), sum(ys) / len(ys))


def cokgen_kutu(koseler):
    xs = koseler[0::2]
    ys = koseler[1::2]
    return (min(xs), min(ys), max(xs), max(ys))
