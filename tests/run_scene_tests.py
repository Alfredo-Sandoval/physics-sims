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


def check_flight(page: Page) -> None:
    """Fly a recorded path in the main scene, share it, and return to the earlier view."""
    start = page.evaluate(FLIGHT_STATE)
    page.click("#explore")
    page.select_option("#experiment", "Apollo 11")
    assert not page.locator("#visit").is_visible(), "Apollo 11 has no measured path to fly"
    page.select_option("#experiment", "Voyager 2")
    page.click("#visit")
    page.wait_for_selector("#flightCard", state="visible")
    assert not page.locator("#explorer").is_visible()
    page.wait_for_function("document.querySelector('#flightDate').textContent > '1977-10'")
    page.keyboard.press("Space")
    page.click("#flightStops button:has-text('Neptune')")
    page.wait_for_function("document.querySelector('#flightDate').textContent === '1989-08-25'")
    flying = page.evaluate(FLIGHT_STATE)
    assert flying["followed"] == "Voyager 2" and flying["speed"] == 0, flying
    assert flying["toNeptune"] < 10, flying

    page.click("#toolToggle")
    page.click("#shareView")
    page.goto(page.locator("#viewLink").input_value())
    page.wait_for_selector("#flightCard", state="visible")
    shared = page.evaluate(FLIGHT_STATE)
    assert shared["followed"] == "Voyager 2" and abs(shared["days"] - flying["days"]) < 1e-6, shared
    page.press("#flightProgress", "End")
    assert page.inner_text("#flightDate") == "1990-01-01"

    page.click("#flightClose")
    page.wait_for_selector("#flightCard", state="hidden")
    closed = page.evaluate(FLIGHT_STATE)
    assert closed["craft"] is False and closed["followed"] is None, closed
    assert abs(closed["days"] - start["days"]) < 60, (start, closed)

    page.click("#explore")
    page.select_option("#experiment", "New Horizons")
    page.click("#visit")
    page.click("#flightStops button:has-text('Pluto')")
    page.wait_for_function("document.querySelector('#flightDate').textContent === '2015-07-14'")
    flyby = page.evaluate(FLIGHT_STATE)
    assert flyby["followed"] == "New Horizons" and flyby["toPluto"] < 2, flyby
    page.click("#flightClose")
    page.wait_for_selector("#flightCard", state="hidden")


def check_labels_pass_input(page: Page) -> None:
    """Scrolling, dragging and tapping on a name label must all reach the scene."""
    camera = """async () => {
      const { getState } = await import("/Solar-System/src/core/state.js");
      const { camera, controls, selectedObject } = getState();
      return { distance: camera.position.distanceTo(controls.target), angle: controls.getAzimuthalAngle(),
        selected: selectedObject?.userData.name ?? null };
    }"""

    def over_label(name: str) -> None:
        box = page.locator(f".planet-label[data-planet={name}]").bounding_box()
        assert box, name
        page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)

    page.click("#togglePlaybackBtn")
    before = page.evaluate(camera)
    over_label("Mars")
    page.mouse.wheel(0, 200)
    page.wait_for_timeout(300)
    zoomed = page.evaluate(camera)
    assert zoomed["distance"] > before["distance"] * 1.05, (before, zoomed)
    over_label("Mars")
    page.mouse.down()
    page.mouse.move(320, 240, steps=4)
    page.mouse.up()
    page.wait_for_timeout(300)
    turned = page.evaluate(camera)
    assert abs(turned["angle"] - zoomed["angle"]) > 0.05 and turned["selected"] is None, (zoomed, turned)
    over_label("Mars")
    page.mouse.down()
    page.mouse.up()
    assert page.evaluate(camera)["selected"] == "Mars"
    page.keyboard.press("Escape")
    page.click("#togglePlaybackBtn")


FLIGHT_STATE = """async () => {
  const { getState } = await import("/Solar-System/src/core/state.js");
  const s = getState(), craft = s.flightPath?.craft;
  const to = name => craft?.position.distanceTo(s.planets.find(planet => planet.userData.name === name).position);
  return { days: s.simulatedDays, speed: s.simulationSpeed, followed: s.followTarget?.userData.name ?? null,
    craft: Boolean(s.scene.getObjectByName("FlightPath")), toNeptune: to("Neptune"), toPluto: to("Pluto") };
}"""


def check_film_look(page: Page) -> None:
    """The Film view keeps a bright disk without clipping it, and a dark sky.

    Checked without the letterbox, where the disk fills more of the frame and
    lens flare is most likely to wash it out.
    """
    page.keyboard.press("c")
    # Read in the frame that draws, before the browser discards the WebGL buffer.
    look = page.evaluate("""() => new Promise(resolve => {
      dispatchEvent(new Event("resize"));
      requestAnimationFrame(() => {
        const source = document.querySelector("#viewport canvas");
        const { width, height } = source;
        const copy = Object.assign(document.createElement("canvas"), { width, height });
        const context = copy.getContext("2d");
        context.drawImage(source, 0, 0);
        const data = context.getImageData(0, 0, width, height).data;
        const luma = (x, y) => {
          const i = 4*(Math.round(y)*width + Math.round(x));
          return (data[i] + data[i+1] + data[i+2])/3;
        };
        let clipped = 0;
        for (let i = 0; i < data.length; i += 4) clipped += Math.min(data[i],data[i+1],data[i+2]) >= 250;
        const column = Array.from({ length:height }, (_,i) => luma(width/2,i));
        resolve({ clipped:clipped/(width*height), disk:Math.max(...column),
          shadow:luma(width/2,0.4*height), sky:luma(0.04*width,0.15*height) });
      });
    })""")
    page.keyboard.press("c")
    assert look["clipped"] < 0.005 and look["disk"] > 200, look
    assert look["sky"] < 40 and look["shadow"] < 140, look


def check_shots(page: Page) -> None:
    page.keyboard.press("2")
    assert page.locator("#flight").input_value() == "drift"
    assert page.locator("#roll").input_value() == "24"
    # The hole sits 24% of the width right and 8% of the 2.39:1 frame up.
    size = page.viewport_size
    assert size
    x, y = size["width"] * 0.74, size["height"] / 2 - 0.08 * size["width"] / 2.39
    page.mouse.click(x, y)
    assert "Captured" in page.inner_text("#probe")
    page.keyboard.down("Shift")
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - size["width"] * 0.24, y, steps=3)
    page.mouse.up()
    page.keyboard.up("Shift")
    page.mouse.click(size["width"] / 2, y)
    assert "Captured" in page.inner_text("#probe")
    page.keyboard.press("1")
    assert page.locator("#roll").input_value() == "0"
    assert page.locator("#flight").input_value() == "free"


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
        check_film_look(page)
        check_shots(page)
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
        if scene == "Solar-System":
            check_labels_pass_input(page)
            check_flight(page)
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
