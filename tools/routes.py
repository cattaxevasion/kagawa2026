#!/usr/bin/env python3
"""일정(private/trip.json)으로 날짜별 이동 경로를 계산해 private/routes.json에 저장.
차량 구간은 OSRM 공개 서버로 실제 도로 경로를, 도보 구간(walk: true)은 직선으로 저장한다.
사용: python3 tools/routes.py
"""
import json, math, time, urllib.request, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TRIP = os.path.join(ROOT, "private", "trip.json")
OUT = os.path.join(ROOT, "private", "routes.json")
CACHE = os.path.join(ROOT, "private", ".route-cache.json")


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (ay, ax), (by, bx) = pts[a], pts[b]
        dx, dy = bx - ax, by - ay
        L = math.hypot(dx, dy) or 1e-12
        best, idx = 0, None
        for i in range(a + 1, b):
            py, px = pts[i]
            d = abs(dy * px - dx * py + bx * ay - by * ax) / L
            if d > best:
                best, idx = d, i
        if idx is not None and best > tol:
            keep[idx] = True
            stack += [(a, idx), (idx, b)]
    return [p for p, k in zip(pts, keep) if k]


def haversine(a, b):
    R = 6371000
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def main():
    trip = json.load(open(TRIP, encoding="utf-8"))
    places = trip["places"]
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    out = {}
    for day in trip["days"]:
        legs = []
        prev = day.get("startPlace")
        for s in day["stops"]:
            cur = s["place"]
            leg = None
            if prev and prev != cur:
                A, B = places[prev], places[cur]
                a, b = (A["lat"], A["lng"]), (B["lat"], B["lng"])
                if s.get("walk"):
                    leg = {"mode": "walk", "dist": round(haversine(a, b)), "dur": None,
                           "coords": [list(a), list(b)]}
                else:
                    key = f"{a[1]},{a[0]};{b[1]},{b[0]}"
                    if key not in cache:
                        url = f"https://router.project-osrm.org/route/v1/driving/{key}?overview=full&geometries=geojson"
                        req = urllib.request.Request(url, headers={"User-Agent": "trip-site-builder/1.0"})
                        cache[key] = json.load(urllib.request.urlopen(req, timeout=30))["routes"][0]
                        time.sleep(1)
                    r = cache[key]
                    pts = [[round(y, 5), round(x, 5)] for x, y in r["geometry"]["coordinates"]]
                    pts = simplify(pts, 0.00008)
                    leg = {"mode": "drive", "dist": round(r["distance"]), "dur": round(r["duration"]), "coords": pts}
                leg.update({"from": prev, "to": cur})
                print(f"{day['id']} {prev:>12} → {cur:<12} {leg['mode']:5} {leg['dist']/1000:7.1f}km "
                      f"{(leg['dur'] or 0)/60:6.0f}min pts={len(leg['coords'])}")
            legs.append(leg)
            prev = cur
        out[day["id"]] = legs
    json.dump(cache, open(CACHE, "w"))
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("saved", OUT, os.path.getsize(OUT), "bytes")


if __name__ == "__main__":
    main()
