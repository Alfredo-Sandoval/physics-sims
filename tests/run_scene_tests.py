"""Exercise the three static scenes and their shared tools in software WebGL."""

import functools
from pathlib import Path
import threading

from playwright.sync_api import Browser, Page, sync_playwright

from run_browser_tests import CHROMIUM_ARGS, ROOT, QuietHandler, TestServer


def check_measurements(page: Page) -> None:
    page.select_option("#experiment", "Measure diameters")
    page.select_option("#measureTo", "Moon")
    assert "0.2724×" in page.inner_text("#plotReadout")
    assert "3,474.8 km" in page.inner_text("#plotNote")
    page.select_option("#experiment", "Mean orbital speeds")
    page.select_option("#measureFrom", "Mercury")
    assert "Mercury travels 3.66× as fast as Jupiter" in page.inner_text("#plotReadout")
    page.select_option("#experiment", "Distance between worlds")
    initial = page.inner_text("#plotReadout")
    assert " AU " in initial
    page.press("#sample", "End")
    assert page.inner_text("#plotReadout") != initial
    page.select_option("#experiment", "Earth’s tilt and seasons")
    assert "23.4° north" in page.inner_text("#plotReadout")
    page.press("#sample", "Home")
    assert "the equator" in page.inner_text("#plotReadout")
    page.select_option("#experiment", "Lunar eclipse · full Moon")
    moon = "document.querySelector('#plot circle:last-of-type').getAttribute('cy')"
    assert page.evaluate(moon) == "108"
    page.press("#sample", "End")
    assert page.evaluate(moon) != "108"


def configure_scene(page: Page, scene: str) -> None:
    if scene == "Solar-System":
        page.click("#explore")
        check_measurements(page)
        page.select_option("#experiment", "Cassini")
        page.press("#sample", "End")
        assert "2004-06-29" in page.inner_text("#plotReadout")
        page.select_option("#experiment", "Solar eclipse · new Moon")
        page.click("#visit")
        page.wait_for_function("document.querySelector('#datePicker').value === '2026-08-12'")
        page.keyboard.press("6")
        page.keyboard.press("m")
        page.keyboard.press("o")
        page.wait_for_function("document.querySelector('#info-title').textContent === 'Saturn'")
    elif scene == "general-relativity":
        page.select_option("#scenario", "Precession")
        assert page.locator("#mode").input_value() == "1PN"
        page.click("#playPauseButton")
        page.wait_for_function("document.querySelector('#elapsed').textContent !== '0.0 t'")
        page.click("#playPauseButton")
    else:
        count = page.evaluate("async () => (await import('/tests/kerr-browser.mjs')).checkBoundaries()")
        assert count == 24
        page.click("#hudToggle")
        page.wait_for_selector("#hud", state="visible")
        page.press("#realism", "End")
        assert page.locator("#realism").input_value() == "1"
        page.click("#compare")
        page.press("#spin", "End")
        assert page.locator("#spin").input_value() == "0.998"
        page.keyboard.press("Escape")
        page.wait_for_selector("#hud", state="hidden")
        page.mouse.click(160, 240)
        assert "Captured" in page.inner_text("#probe")
        page.keyboard.press("Escape")


def check_restore(page: Page) -> None:
    page.click("#toolToggle")
    page.click("#shareView")
    url = page.locator("#viewLink").input_value()
    assert "?view=" in url
    page.goto(url)
    page.wait_for_selector("#toolToggle")
    assert not page.locator("#toolPanel").is_visible()
    page.click("#toolToggle")
    page.click("#shareView")
    # OrbitControls projects a restored eye onto spherical coordinates again.
    assert page.evaluate("""() => {
      const view = url => JSON.parse(new URL(url).searchParams.get("view"));
      const before = view(location.href), after = view(document.getElementById("viewLink").value);
      return Object.keys(before).every(key => {
        const a = before[key], b = after[key];
        if (key === "layers") return a.moonLabels && !a.orbits && JSON.stringify(a) === JSON.stringify(b);
        return Array.isArray(a) ? a.every((v,i) => Math.abs(v-b[i]) < 1e-7) : a === b;
      });
    }""")


def check_capture(page: Page, destination: Path | None, scene: str) -> None:
    with page.expect_download() as image:
        page.click("#savePicture")
    assert image.value.path().stat().st_size > 4096
    if destination:
        image.value.save_as(destination / f"{scene}.png")
    page.click("#presentView")
    assert not page.locator("#toolToggle").is_visible()
    page.keyboard.press("Escape")
    page.click("#toolToggle")
    page.click("#saveVideo")
    page.wait_for_timeout(1800)
    with page.expect_download() as video:
        page.click("#saveVideo")
    assert video.value.path().stat().st_size > 1000
    if destination:
        video.value.save_as(destination / f"{scene}.webm")


def check_scene(browser: Browser, origin: str, scene: str, destination: Path | None = None) -> None:
    errors: list[str] = []
    page = browser.new_page(viewport={"width": 640, "height": 480}, reduced_motion="reduce")
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("request", lambda request: errors.append(request.url)
            if not request.url.startswith((origin, "data:", "blob:")) else None)
    try:
        page.goto(origin + scene + "/")
        page.wait_for_selector("#toolToggle")
        configure_scene(page, scene)
        check_restore(page)
        check_capture(page, destination, scene)
        page.click("#simTools a")
        page.wait_for_function("document.readyState === 'complete' && location.pathname === '/'")
        assert page.evaluate("Array.from(document.images).every(img => img.naturalWidth > 0)")
        assert page.url == origin
        assert not errors, errors
        print(f"{scene} passed local loading, controls, view link, PNG, presentation, video and launcher")
    finally:
        page.close()


def main() -> None:
    handler = functools.partial(QuietHandler, directory=str(ROOT))
    with TestServer(("127.0.0.1", 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        origin = f"http://127.0.0.1:{server.server_address[1]}/"
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(args=CHROMIUM_ARGS)
                for scene in ("Solar-System", "general-relativity", "gargantua"):
                    check_scene(browser, origin, scene)
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    main()
