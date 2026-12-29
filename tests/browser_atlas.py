"""Exercise the new local explorer in isolated Chromium with no external traffic."""

import csv
import io
import json
import os
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

BASE = os.environ.get("ATLAS_URL", "http://127.0.0.1:8140/").rstrip("/") + "/"
if urlsplit(BASE).hostname not in {"localhost", "127.0.0.1", "::1"}:
    raise RuntimeError("Use an isolated local checkout")


def exercise(browser, width, height, locale):
    page = browser.new_page(
        viewport={"width": width, "height": height},
        locale=locale,
        service_workers="block",
        accept_downloads=True,
    )
    issues = []

    def isolate(rt):
        req = rt.request
        if req.url.startswith(BASE) and req.method == "GET":
            return rt.continue_()
        issues.append((req.method, urlsplit(req.url).hostname))
        rt.abort()

    page.route("**/*", isolate)
    page.on("pageerror", lambda e: issues.append(str(e)))
    page.on("response", lambda r: issues.append(r.status) if r.status >= 400 else None)
    page.set_default_timeout(5500)
    page.goto(BASE + "atlas.html?lang=en")
    loc = page.locator
    expect(loc("#loading")).to_be_hidden()
    expect(loc("#title")).to_have_text("Paldang Lake")
    expect(loc("#area")).to_contain_text("144.00")
    expect(loc("#divider")).to_be_in_viewport()
    expect(loc("#graph")).to_be_in_viewport()
    plot = loc("#graph").bounding_box()
    caption = loc(".trace-caption").bounding_box()
    assert plot["height"] > 36 and plot["y"] + plot["height"] <= caption["y"] + 1
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    assert page.evaluate("document.querySelector('#raster').toDataURL().length>16000")
    loc("#divider").press("ArrowRight")
    expect(loc("#divider")).to_have_attribute("aria-valuenow", "48")
    before = loc("[data-kind=steep] b").inner_text()
    loc("#threshold").press("End")
    assert before != loc("[data-kind=steep] b").inner_text()
    loc("[data-kind=water]").click()
    expect(loc("[data-view=mask]")).to_have_attribute("aria-pressed", "true")
    loc("[data-kind=water]").click()
    loc("[data-view=split]").click()
    loc("#plus").click()
    loc("#home").click()
    loc("#select").click()
    r = loc("#raster")

    def hit(x, y):
        box = r.bounding_box()
        r.click(position={"x": box["width"] * x, "y": box["height"] * y})

    hit(0.23, 0.35)
    hit(0.70, 0.72)
    expect(loc("#areaTitle")).to_have_text("Selected area")
    area = loc("#area").inner_text()
    assert "144.00" not in area
    loc("#draw").click()
    length = loc("#length").inner_text()
    hit(0.15, 0.70)
    hit(0.67, 0.45)
    assert loc("#length").inner_text() != length
    loc("#graph").press("End")
    expect(loc("#graph")).to_have_attribute("aria-valuenow", "100")
    hit(0.72, 0.62)
    expect(loc("#point")).to_be_visible()
    point = loc(".coords").first.inner_text()
    loc("#language").click()
    expect(loc("html")).to_have_attribute("lang", "ko")
    expect(loc("#area")).to_have_text(area)
    assert loc(".coords").first.inner_text() == point
    expect(loc("#threshold")).to_have_value("40")
    loc("#export").click()
    for fmt in ("json", "csv", "geojson"):
        with page.expect_download() as result:
            loc(f"[data-format={fmt}]").click()
        content = result.value.path().read_text()
        if fmt == "csv":
            rows = list(csv.DictReader(io.StringIO(content)))
            assert len(rows) > 3 and float(rows[0]["distance_m"]) == 0
        elif fmt == "json":
            stats = json.loads(content)
            assert (
                stats["slope_threshold_deg"] == 40 and 0 < stats["area_m2"] < 144000000
            )
        else:
            geo = json.loads(content)
            assert geo["metadata"] == stats
            assert (
                sum(f["properties"]["area_m2"] for f in geo["features"])
                == stats["area_m2"]
            )
    page.keyboard.press("Escape")
    loc("#clear").click()
    loc("#language").click()
    for place in ["jamsil", "cheongpyeong"]:
        loc("#changeSite").click()
        loc(f"[data-site={place}]").click()
        expect(loc("#loading")).to_be_hidden()
        expect(loc("#area")).to_have_text("144.00 km²")
        assert loc("#title").inner_text().lower() == place
    loc("#learn").click()
    expect(loc("#method")).to_contain_text("WorldCover")
    page.keyboard.press("Escape")
    page.goto(BASE + "atlas.html?lang=ko&scene=jamsil")
    expect(loc("#loading")).to_be_hidden()
    expect(loc("#title")).to_have_text("잠실")
    loc("#language").click()
    page.goto(BASE+"atlas.html")
    expect(loc("#loading")).to_be_hidden()
    expect(loc("html")).to_have_attribute("lang", "en")
    assert not issues, issues
    print(
        "PASS",
        width,
        height,
        locale,
        "3 sites, source-only GETs, section, AOI, 3 downloads, EN/KO",
    )
    page.close()


def check_relief(browser, webgl):
    page = browser.new_page(
        viewport={"width": 1024, "height": 768}, locale="en-AU", service_workers="block"
    )
    page.set_default_timeout(12000)
    issues = []

    def guard(rt):
        if rt.request.method == "GET" and rt.request.url.startswith(BASE):
            return rt.continue_()
        issues.append(rt.request.method)
        rt.abort()

    page.route("**/*", guard)
    page.on("pageerror", lambda e: issues.append(str(e)))
    page.on(
        "console", lambda e: issues.append(e.text[:110]) if e.type == "error" else None
    )
    page.goto(BASE + "atlas.html?view=3d&lang=en&scene=cheongpyeong")
    loc = page.locator
    expect(loc("#landform")).to_be_visible()
    expect(loc("#landformTitle")).to_contain_text("Cheongpyeong")
    # Opening the dialog and drawing the first GPU frame are separate milestones.
    page.wait_for_selector(
        '#landform[open][aria-busy="false"]', state="visible", timeout=30000
    )
    expect(loc("#meshProgress")).to_be_hidden()
    if webgl:
        expect(loc("#mesh")).to_be_visible()
        expect(loc("#no3d")).to_be_hidden()

        def frame():
            page.evaluate(
                "new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))"
            )
            return loc("#mesh").screenshot()

        loc("#mesh").focus()
        first = frame()
        assert len(first) > 45000, "The measured terrain mesh should fill the viewport"
        loc("#mesh").press("ArrowRight")
        moved = frame()
        assert moved != first
        loc("#gain").select_option("1")
        assert frame() != moved
        loc("#cut").press("End")
        expect(loc("#cut")).to_have_value("97")
        loc("[data-layer='2']").click()
        expect(loc("#split3")).to_be_hidden()
        loc("#magnify").click()
        loc("#turnBack").click()
    else:
        expect(loc("#no3d")).to_be_visible()
        expect(loc("#gain")).to_be_disabled()
    page.keyboard.press("Escape")
    expect(loc("#landform")).to_be_hidden()
    expect(loc("#title")).to_have_text("Cheongpyeong")
    expect(loc("#loading")).to_be_hidden()
    page.wait_for_function('!location.search.includes("view=3d")')
    # If the user closes a deep link before the data arrives, loading
    # must complete in 2D and leave the dialog closed.
    page.goto(BASE + "atlas.html?view=3d&lang=en&scene=paldang", wait_until="domcontentloaded")
    expect(loc("#landform")).to_be_visible()
    page.keyboard.press("Escape")
    expect(loc("#loading")).to_be_hidden()
    expect(loc("#landform")).to_be_hidden()
    expect(loc("#area")).to_contain_text("144.00")
    assert not issues, issues
    page.close()
    print(
        "PASS 3D relief" if webgl else "PASS 2D fallback",
        "deep link, controls and return to map",
    )


if __name__ == "__main__":
    with sync_playwright() as p:
        b = p.chromium.launch(channel="chromium", headless=True, chromium_sandbox=True)
        for args in [
            (1440, 900, "en-AU"),
            (390, 844, "ko-KR"),
            (320, 700, "en-GB"),
            (768, 920, "en-US"),
        ]:
            exercise(b, *args)
        b.close()

        for gl in (False, True):
            args = (
                ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
                if gl
                else ["--disable-webgl"]
            )
            b = p.chromium.launch(channel="chromium", headless=True, chromium_sandbox=True, args=args)
            check_relief(b, gl)
            b.close()
