"""Exercise real Leaflet and both languages. Only the app and pinned CDN files may load."""
import json
import os
import re

from playwright.sync_api import expect, sync_playwright

SITE = os.environ.get("DEMO_URL", "http://127.0.0.1:8140/").rstrip("/") + "/"


def run(browser, width, height, locale):
    page = browser.new_page(viewport={"width": width, "height": height}, locale=locale,
                            service_workers="block", accept_downloads=True)
    errors, writes = [], []
    page.on("pageerror", lambda e: errors.append(str(e)))

    def static_only(route):
        request = route.request
        if request.method != "GET":
            writes.append(request.method)
        url = request.url.split("?")[0]
        leaflet = "https://unpkg.com/leaflet@1.9.4/dist/leaflet."
        if request.method == "GET" and (url.startswith(SITE) or url in (leaflet+"js", leaflet+"css")):
            return route.continue_()
        route.abort()

    page.route("**/*", static_only)
    page.set_default_timeout(8000)
    response = page.goto(SITE+"workspace.html")
    assert response.status == 200
    expected = "ko" if locale.startswith("ko") else "en"
    expect(page.locator("html")).to_have_attribute("lang", expected)
    if expected == "ko":
        page.locator("#languageToggle").click()
    expect(page.locator("#quickDemo")).to_have_text("Try demo")
    expect(page.locator("#quickDemo")).to_be_in_viewport()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    page.locator("#quickDemo").click()
    polygons = page.locator("path.leaflet-interactive")
    count = polygons.count()
    assert count > 0
    expect(page.locator("#analysisStatus")).to_have_text("Synthetic demo")
    # Choose an actually visible part of a shape, even on narrow screens.
    point = polygons.evaluate_all("""shapes => {
      for (const p of shapes.slice().reverse()) {
        const r = p.getBoundingClientRect();
        for (let x of [r.x+r.width/2, r.x+r.width/3, r.x+2*r.width/3]) {
          for (let y of [r.y+r.height/2, r.y+r.height/3, r.y+2*r.height/3]) {
            if (document.elementFromPoint(x,y) === p) return [x,y];
          }
        }
      }
    }""")
    assert point, "Expected a selectable polygon"
    page.mouse.click(*point)
    expect(page.locator("#detailMenu")).to_be_visible()
    expect(page.locator("#featureDetail")).to_contain_text("Synthetic demo")
    english_details = page.locator("#featureDetail").inner_text()
    page.locator("#languageToggle").click()
    expect(page.locator("#featureDetail")).to_contain_text("합성 데모")
    expect(polygons).to_have_count(count)
    page.locator("#languageToggle").click()
    assert english_details == page.locator("#featureDetail").inner_text()
    page.keyboard.press("Escape")
    for menu in ("aoiMenu", "layerMenu", "samMenu", "detailMenu", "analysisMenu"):
        page.locator(f"[data-menu={menu}]").click()
        panel = page.locator("#" + menu)
        expect(panel).to_be_visible()
        assert not re.search("[가-힣]", panel.inner_text()), panel.inner_text()
        rect = panel.bounding_box()
        assert rect["x"] >= -1 and rect["x"]+rect["width"] <= width+1, rect
    for selector in ("#exportGeoJsonBtn", "#exportJsonBtn"):
        with page.expect_download() as event:
            page.locator(selector).click()
        obj = json.loads(event.value.path().read_text(encoding="utf-8"))
        geo = obj.get("geojson", obj)
        assert len(geo["features"]) == count
        assert geo["metadata"]["source"] == "synthetic_demo"
        assert all(f["properties"]["source"] == ["synthetic_demo"] for f in geo["features"])
        assert not re.search("[가-힣]", json.dumps(obj, ensure_ascii=False))
    page.keyboard.press("Escape")
    page.locator("#runAnalysisBtn").click()
    expect(page.locator("#toast")).to_contain_text("server address")
    page.goto(SITE+"workspace.html?lang=ko")
    expect(page.locator("#quickDemo")).to_have_text("데모 시작")
    page.locator("#quickDemo").click()
    expect(page.locator("#analysisStatus")).to_have_text("합성 데모")
    page.locator("#languageToggle").click()
    page.goto(SITE+"workspace.html")
    expect(page.locator("html")).to_have_attribute("lang", "en")
    assert not errors and not writes, (errors, writes)
    print(f"PASS {width}x{height} {locale}: {count} polygons, both languages and exports, no POST")
    page.close()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chromium", headless=True, chromium_sandbox=True)
        for viewport in [(1440, 900, "en-AU"), (390, 844, "ko-KR"), (768, 1024, "en-US"), (320, 700, "en-US")]:
            run(browser, *viewport)
        browser.close()
