"""Isolated Ridgeline ride, sensor and export checks using an actual local checkout."""

import csv
import io
import os
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

ROOT = os.environ.get("RIDE_URL", "http://127.0.0.1:8140/").rstrip("/") + "/"
if urlsplit(ROOT).hostname not in ("localhost", "127.0.0.1", "::1"):
    raise ValueError("Provide a local static server")


def exercise(browser, width, height, lang, touch, gl):
    page = browser.new_page(
        viewport={"width": width, "height": height},
        is_mobile=touch,
        has_touch=touch,
        locale="ko-KR" if lang == "en" else "en-AU",
        service_workers="block",
        accept_downloads=True,
    )
    page.set_default_timeout(40000)
    issues = []

    def isolate(rt):
        req = rt.request
        if req.method == "GET" and req.url.startswith(ROOT):
            return rt.continue_()
        issues.append([req.method, urlsplit(req.url).hostname])
        rt.abort()

    page.route("**/*", isolate)
    page.on(
        "console", lambda m: issues.append(m.text[:200]) if m.type == "error" else None
    )
    page.on("pageerror", lambda err: issues.append(str(err)[:180]))
    page.on("response", lambda r: issues.append(r.status) if r.status >= 400 else None)
    loc = page.locator

    def tap(selector):
        item = loc(selector)
        if touch:
            item.tap()
        else:
            item.click()

    def download(selector):
        with page.expect_download() as item:
            tap(selector)
        return item.value.path().read_text()

    def fits():
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        assert page.evaluate("""()=>Array.from(document.querySelectorAll('button,.controls,.runline,.dock')).every(n=>
        !n.offsetWidth||(n.scrollWidth<=n.clientWidth+2&&n.getBoundingClientRect().right<=innerWidth+1))""")

    try:
        page.goto(ROOT + f"?lang={lang}&course=washboard&paused=1")
        page.wait_for_selector(
            '#world[data-renderer="' + ("3d" if gl else "plan") + '"]'
        )
        expect(loc("html")).to_have_attribute("lang", lang)
        expect(loc("#world canvas")).to_have_count(1)
        expect(loc("#target")).to_have_value("24")
        fits()
        tap("#bump")
        page.wait_for_function(
            "parseInt(document.querySelector('#metres').innerText)>20"
        )
        tap("#play")
        tap("#lang")
        expect(loc("html")).to_have_attribute("lang", "ko" if lang == "en" else "en")
        tap("[data-damper=firm]")
        expect(loc("[data-damper=firm]")).to_have_attribute("aria-pressed", "true")
        tap("[data-line='-1']")
        expect(loc("[data-line='-1']")).to_have_attribute("aria-pressed", "true")
        tap("#metrics")
        data = download("#saveCsv")
        rows = list(csv.DictReader(io.StringIO(data)))
        assert len(rows) > 45
        assert 0.9 < float(rows[-1]["bump_station_m"]) < 20
        assert max(abs(float(r["trail_az_mps2"])) for r in rows) > 3.5
        assert any(r["trail_roll_deg"] != r["firm_roll_deg"] for r in rows)
        tap("#close")
        if gl:
            tap("[data-mode=side]")
            if not touch:
                # Pause must stop redundant scene draws without freezing
                # camera gestures. The selected station must stay constant.
                page.wait_for_load_state("networkidle")
                canvas = loc("#world canvas")
                before = canvas.screenshot()
                station = loc("#metres").inner_text()
                page.mouse.move(width * 0.51, height * 0.49)
                page.mouse.down()
                page.mouse.move(width * 0.69, height * 0.48, steps=6)
                page.mouse.up()
                page.evaluate(
                    "new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(ok)))"
                )
                expect(loc("#metres")).to_have_text(station)
                assert canvas.screenshot() != before
            tap("[data-mode=rig]")
            expect(loc("[data-mode=rig]")).to_have_attribute("aria-pressed", "true")
            tap("[data-mode=scan]")
            expect(loc("#scanStatus")).to_be_visible(timeout=30000)
            tap("#metrics")
            scan = download("#saveCloud").splitlines()
            assert scan[0] == "ply"
            count = int(
                next(s for s in scan if s.startswith("element vertex ")).split()[-1]
            )
            assert (
                40 < count <= 2912 and count == len(scan) - scan.index("end_header") - 1
            )
            tap("#close")
            tap("[data-mode=chase]")
        else:
            expect(loc("[data-mode=scan]")).to_be_disabled()
        tap("[data-line='0']")
        tap("#sweep")
        expect(loc("[data-retest]")).to_have_count(6)
        link = loc("#trialLink").evaluate("a=>a.href")
        assert (
            link.startswith(ROOT + "?")
            and "trial=" in link
            and "course=washboard" in link
        )
        sweep = list(csv.DictReader(io.StringIO(download("#saveSweep"))))
        assert [int(row["speed_kmh"]) for row in sweep] == [8, 16, 24, 32, 40, 48]
        assert all(
            row["course"] == "washboard" and row["line_m"] == "0" for row in sweep
        )
        peak = sweep[2]
        assert float(peak["firm_peak_mps2"]) > float(peak["trail_peak_mps2"])
        tap("[data-retest='24']")
        expect(loc("#rate")).to_be_visible(timeout=30000)
        page.wait_for_function(
            "parseInt(document.querySelector('#metres').textContent)>=20 && ['Resume','재생'].includes(document.querySelector('#play').getAttribute('aria-label'))"
        )
        tap("#metrics")
        for key in ["trail_peak_mps2", "firm_peak_mps2"]:
            assert f"{float(peak[key]):.2f} m/s²" in loc("#content").inner_text()
        tap("#close")
        tap("#course")
        tap("[data-track=ruts]")
        loc("#target").fill("36")
        expect(loc("#setting")).to_have_text("36 km/h")
        tap("#info")
        expect(loc("#content a[href*='atlas.html']")).to_be_visible()
        tap("#close")
        tap("#reset")
        fits()
        if not gl:
            page.goto(
                ROOT
                + f"?lang={lang}&course=washboard&speed=24&camera=rig&bump=1&paused=1"
            )
            page.wait_for_selector('#world[data-renderer="plan"]')
            expect(loc("#bump")).to_contain_text("15 m")
        if touch:
            page.set_viewport_size({"width": 320, "height": 568})
            page.goto(link)
            page.wait_for_selector(
                '#world[data-renderer="' + ("3d" if gl else "plan") + '"]'
            )
            expect(loc("#target")).to_have_value("24")
            expect(loc("#bump")).to_be_disabled()
            fits()
            if gl:
                expect(loc("[data-mode=rig]")).to_have_attribute("aria-pressed", "true")
                tap("[data-mode=scan]")
                expect(loc("#scanStatus")).to_be_visible(timeout=30000)
        if gl and not touch:
            page.set_viewport_size({"width": 390, "height": 844})
            page.wait_for_function("""()=>{
              const c=document.querySelector("#world canvas");
              return c.clientWidth===390 && c.width>=390 && Math.abs(c.width/c.height-c.clientWidth/c.clientHeight)<.005;
            }""")
        assert not issues, issues
        print(
            "PASS",
            width,
            height,
            "touch",
            touch,
            "WebGL",
            gl,
            "bump, six speeds, replay peaks, telemetry, language and sensor modes",
            flush=True,
        )
    finally:
        page.close()


if __name__ == "__main__":
    with sync_playwright() as p:
        for gl, sizes in [
            (False, [(1280, 800, "ko", False), (360, 740, "en", True)]),
            (True, [(1366, 768, "en", False), (390, 844, "ko", True)]),
        ]:
            args = (
                ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
                if gl
                else ["--disable-webgl"]
            )
            b = p.chromium.launch(channel="chromium", headless=True, chromium_sandbox=True, args=args)
            for size in sizes:
                exercise(b, *size, gl)
            b.close()
