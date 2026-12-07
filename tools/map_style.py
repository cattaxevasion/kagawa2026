#!/usr/bin/env python3
"""OpenFreeMap 'positron' 스타일을 받아서 사이트용으로 단순화·재색칠한 뒤 assets/map-style.json 에 저장.

- 도로명, 고속도로 번호판, 공항, 작은 마을·동네 이름, 철도 지선 등 자잘한 요소 제거
- 종이색 바탕, 옅은 바다, 부드러운 고속도로 색으로 사이트 톤에 맞춤
- 지명은 한국어 이름(name:ko)이 있으면 한국어, 없으면 현지 이름

사용: python3 tools/map_style.py
"""
import json, os, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "assets", "map-style.json")
SRC = "https://tiles.openfreemap.org/styles/positron"

DROP = {
    "highway-name-path", "highway-name-minor", "highway-name-major",
    "highway-shield-non-us", "highway-shield-us-interstate", "road_shield_us",
    "airport", "label_other", "label_village", "waterway_line_label", "water_name_line_label",
    "highway_path", "railway_service", "railway_service_dashline", "railway_transit_dashline",
    "railway_dashline", "aeroway-taxiway", "boundary_3", "boundary_disputed",
    "landcover_ice_shelf", "landcover_glacier", "road_pier", "road_area_pier",
}

PAPER, INK, INK2 = "#f4eee2", "#3a3f4f", "#7b7466"
COLORS = {
    "background": {"background-color": PAPER},
    "water": {"fill-color": "#cfe0e6"},
    "park": {"fill-color": "#e5e9d6"},
    "landcover_wood": {"fill-color": "#e6e8d6"},
    "landuse_residential": {"fill-color": "#efe7d7"},
    "building": {"fill-color": "#ebe2d2", "fill-outline-color": "#e2d7c3"},
    "waterway": {"line-color": "#cfe0e6"},
    "highway_minor": {"line-color": "#fbf7ef"},
    "highway_major_casing": {"line-color": "#e4d9c5"},
    "highway_major_inner": {"line-color": "#fffdf8"},
    "highway_major_subtle": {"line-color": "#ece3d2"},
    "highway_motorway_casing": {"line-color": "#e8cf9f"},
    "highway_motorway_inner": {"line-color": "#f8e6c2"},
    "highway_motorway_subtle": {"line-color": "#efdcb6"},
    "highway_motorway_bridge_casing": {"line-color": "#e8cf9f"},
    "highway_motorway_bridge_inner": {"line-color": "#f8e6c2"},
    "tunnel_motorway_casing": {"line-color": "#eadfc9"},
    "tunnel_motorway_inner": {"line-color": "#f4ead6"},
    "railway": {"line-color": "#d9cfbd"},
    "railway_transit": {"line-color": "#d9cfbd"},
    "boundary_2": {"line-color": "#cbbfa8"},
}
NAME = ["coalesce", ["get", "name:ko"], ["get", "name"]]


def main():
    style = json.load(urllib.request.urlopen(urllib.request.Request(SRC, headers={"User-Agent": "trip-site-builder/1.0"}), timeout=30))
    style["sources"].pop("ne2_shaded", None)  # 저배율 음영 래스터 제거
    layers = []
    for l in style["layers"]:
        if l["id"] in DROP or l.get("source") == "ne2_shaded":
            continue
        l.setdefault("paint", {}).update(COLORS.get(l["id"], {}))
        if l["type"] == "symbol" and "text-field" in l.get("layout", {}):
            l["layout"]["text-field"] = NAME
            l["layout"].pop("icon-image", None)  # 지명 옆 점 아이콘 제거
            water = l["id"].startswith("water")
            l["paint"].update({"text-color": "#5c7f8e" if water else (INK if l["id"].startswith("label_city") else INK2),
                               "text-halo-color": "rgba(244,238,226,.9)", "text-halo-width": 1.4, "text-halo-blur": 0.5})
        layers.append(l)
    style["layers"] = layers
    style["name"] = "kagawa2026 (based on OpenFreeMap positron)"
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(style, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"saved {OUT}: {len(layers)} layers ({os.path.getsize(OUT)} bytes)")


if __name__ == "__main__":
    main()
