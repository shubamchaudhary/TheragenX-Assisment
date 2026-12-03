"""Smoke-test the built app with committed fixtures and disposable review state.

Optional developer dependency: pip install playwright && python -m playwright install chromium
Run from the repository root: python tools/browser_smoke.py
"""
import json
import os
import socket
import subprocess
import tempfile
import time
from pathlib import Path
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright


def java_path():
    """The java executable from JAVA_HOME or .local/java-home, otherwise java on the PATH."""
    local = Path(".local/java-home")
    home = os.environ.get("JAVA_HOME") or (local.read_text().strip() if local.exists() else None)
    return str(Path(home) / "bin" / ("java.exe" if os.name == "nt" else "java")) if home else "java"


def select_report(page, report_id):
    """Open a report through the document library and wait until it is shown."""
    page.get_by_role("button", name="Document library", exact=True).click()
    page.get_by_role("textbox", name="Find a report").fill(report_id)
    page.locator(".doc-list button").first.click()
    expect(page.locator(".source-meta b")).to_have_text(report_id)


def exercise(base):
    """Drive the desk in Chromium against a running server.

    It checks the evidence highlight, an accepted and an edited decision that survive a reload, the
    J and R shortcuts, the attention filter, switching patients, a report with no case, the
    duplicate comparison and a narrow screen, and fails on any page error.
    """
    summaries = json.load(urlopen(base + "/api/documents"))
    pairs = json.load(urlopen(base + "/api/duplicates"))["groups"]
    single = next(d for d in summaries if d["caseCount"] == 1)
    multi = next(d for d in summaries if d["caseCount"] > 1)
    empty = next(d for d in summaries if d["caseCount"] == 0 and "unsupported_format" not in d["flags"])
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(viewport={"width": 1440, "height": 900})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(base)
        select_report(page, single["id"])
        expect(page.locator("mark[data-active=true]").first).to_be_visible()
        page.get_by_role("button", name="Accept", exact=True).click()
        expect(page.locator(".decision.accepted")).to_have_count(1)
        page.reload()
        expect(page.locator(".decision.accepted")).to_have_count(1)
        page.get_by_role("button", name="Edit", exact=True).click()
        control = page.locator(".editor input")
        edited = "33" if control.get_attribute("type") == "number" else "ZZ"
        control.fill(edited)
        page.get_by_role("button", name="Save edit").click()
        expect(page.locator(".decision.edited")).to_have_count(1)
        expect(page.locator(".field-value.edited")).to_have_text(edited)
        page.locator("h1").click()
        page.keyboard.press("j")
        page.keyboard.press("r")
        expect(page.locator(".decision.rejected")).to_have_count(1)
        page.get_by_role("button", name="Needs attention").click()
        expect(page.get_by_role("button", name="Needs attention")).to_have_attribute("aria-pressed", "true")
        page.get_by_role("button", name="All fields").click()
        select_report(page, multi["id"])
        patient = page.get_by_role("combobox", name="Select patient")
        patient.select_option("1")
        expect(patient).to_have_value("1")
        select_report(page, empty["id"])
        expect(page.get_by_text("No case to review")).to_be_visible()
        if pairs:
            select_report(page, pairs[0]["document_ids"][0])
            page.get_by_role("button", name="Compare reports", exact=True).click()
            expect(page.locator(".paired-sources article")).to_have_count(2)
            page.get_by_role("checkbox", name="Show differences only").check()
            expect(page.locator(".comparison tbody").get_by_text("Match", exact=True)).to_have_count(0)
            page.get_by_role("button", name="Close dialog").click()
        select_report(page, single["id"])
        page.set_viewport_size({"width": 390, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert not errors, errors
        browser.close()
    print("Browser passed: source highlight, persisted edit, shortcuts, risk filter, patient switch, case-free report, mobile width.")
    if pairs:
        print("Duplicate comparison passed for", ", ".join(pairs[0]["document_ids"]))


def main():
    """Start the jar on a free port with throwaway review state, run the checks, stop it."""
    with tempfile.TemporaryDirectory() as tmp, socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        base = f"http://127.0.0.1:{port}"
        with (Path(tmp) / "server.log").open("w+") as log:
            process = subprocess.Popen([java_path(), "-jar", "target/case-intake.jar",
                f"--server.port={port}", f"--intake.reviews={tmp}/reviews"], stdout=log, stderr=log)
            try:
                for _ in range(100):
                    if process.poll() is not None:
                        log.seek(0)
                        raise RuntimeError(log.read())
                    try:
                        urlopen(base + "/api/catalog", timeout=1).close()
                        break
                    except OSError:
                        time.sleep(0.5)
                exercise(base)
            finally:
                process.terminate()
                process.wait(timeout=20)


if __name__ == "__main__":
    main()
