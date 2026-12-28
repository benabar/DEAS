"""Exercise the local fixture in an installed Chromium via Playwright."""

import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def verify(url, chromium, screenshot):
    origin = urlsplit(url).netloc
    assert urlsplit(url).hostname in ("127.0.0.1", "localhost"), "Use a local fixture server."
    errors = []
    calls = []

    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=chromium)
        page = browser.new_page(viewport={"width": 1440, "height": 1120})
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("request", lambda request: calls.append(request.url))
        page.on("response", lambda response: errors.append(f"{response.status}: {response.url}") if response.status >= 400 else None)
        page.goto(url, wait_until="networkidle")
        expect(page.get_by_role("heading", name="Au café")).to_be_visible()
        expect(page.locator("#references li")).to_have_count(9)
        if screenshot:
            screenshot.parent.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=screenshot, full_page=True)

        page.get_by_text("Simulation cases", exact=True).click()
        page.get_by_role("button", name="Swap voice").click()
        expect(page.get_by_role("status")).to_contain_text("belongs to theo")
        page.get_by_role("button", name="Reverse speaking order").click()
        expect(page.locator("#prompt")).to_contain_text("<Audio 1> lends its timbre to <Subject 1> (S1)")
        page.get_by_role("button", name="Approve inputs").click()
        page.get_by_role("button", name="Capture mock request").click()
        captured = json.loads(page.locator("#captured").inner_text())
        assert captured["positivePrompt"] == page.locator("#prompt").inner_text()

        page.get_by_role("button", name="Camera proposal").click()
        expect(page.get_by_role("button", name="Capture mock request")).to_be_disabled()
        camera = page.get_by_role("textbox", name="Shot 1 camera")
        expect(camera).to_have_value("The camera holds a static medium shot")
        camera.fill("Pan to <Picture 5>")
        camera.press("Tab")
        expect(page.get_by_role("status")).to_contain_text("technical markers")
        expect(camera).to_have_value("The camera holds a static medium shot")
        page.get_by_role("checkbox", name="Lock shot 1 camera").check()
        page.get_by_role("button", name="Approve inputs").click()
        page.get_by_role("button", name="Save project").click()

        page.reload(wait_until="networkidle")
        page.get_by_role("button", name="Reopen saved project").click()
        expect(camera).to_have_value("The camera holds a static medium shot")
        expect(camera).to_have_attribute("readonly", "")
        expect(page.get_by_role("button", name="Inputs approved")).to_be_visible()
        page.get_by_role("button", name="Sur le quai").click()
        expect(page.locator("#prompt")).not_to_contain_text("Inès")
        absent = page.get_by_role("button", name="Absent character")
        if not absent.is_visible():
            page.get_by_text("Simulation cases", exact=True).click()
        absent.click()
        expect(page.get_by_role("status")).to_contain_text("ines is absent")
        page.set_viewport_size({"width": 375, "height": 760})
        assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
        assert all(urlsplit(value).netloc == origin or value.startswith("data:") for value in calls), calls
        assert not errors, errors
        browser.close()

    print("PASS: tiles, edits, mock approval, save and reopen, narrow viewport and local-only requests.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True, help="Local URL for the fixture's index.html.")
    parser.add_argument("--chromium", help="Path to installed Chromium.")
    parser.add_argument("--screenshot", type=Path)
    args = parser.parse_args()
    verify(args.url, args.chromium, args.screenshot)
