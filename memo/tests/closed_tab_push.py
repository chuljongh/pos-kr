"""Run against the disposable localhost Worker described in the README."""
import datetime
import secrets
import tempfile
import time
from pathlib import Path
from uuid import uuid4

from playwright.sync_api import expect, sync_playwright

ORIGIN = "http://127.0.0.1:17871"


def check(profile):
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch_persistent_context(
            profile, channel="chrome", headless=True,
            permissions=["notifications"],
            ignore_default_args=["--disable-background-networking"],
        )
        try:
            page = browser.pages[0]
            page.goto(ORIGIN)
            page.locator("[name=password]").fill("local-final")
            page.locator("#signin button").click()
            expect(page.locator("#sync")).to_have_text("동기화 완료")
            page.locator("#settings").click()
            page.locator("#push").click()
            expect(page.locator("#dialog-status")).to_have_text(
                "이 기기 알림이 켜졌습니다", timeout=45_000
            )
            # Six seconds lets us close the memo page before the scheduled event.
            now = int(time.time() * 1000)
            due = now + 6000
            korea = datetime.timezone(datetime.timedelta(hours=9))
            date = datetime.datetime.fromtimestamp(due / 1000, korea).date()
            note = str(uuid4())
            def event(field, value):
                return dict(id=str(uuid4()), note=note, time=now, field=field, value=value)
            response = browser.request.post(
                ORIGIN + "/api/sync", headers={"Origin": ORIGIN},
                data={"cursor": 0, "ops": [
                    event("create", {"text": "Notification QA " + secrets.token_hex(3)}),
                    event("schedule", {"date": date.isoformat(), "kind": "다시 확인", "at": due}),
                ]},
            )
            assert response.ok, response.status
            browser.new_page()  # Keep the browser running on a blank tab.
            page.close()
            deadline = time.monotonic() + 90
            while time.monotonic() < deadline:
                for worker in browser.service_workers:
                    notifications = worker.evaluate(
                        """async tag => (await self.registration.getNotifications({tag}))
                           .map(n => [n.title, n.body, n.data.note])""", "memo-" + note,
                    )
                    if notifications == [["업무 메모", "확인할 메모가 있습니다.", note]]:
                        verify_relogin_and_logout(browser)
                        return
                time.sleep(1)
            raise AssertionError("Closed-tab push receipt timed out")
        finally:
            browser.close()


def verify_relogin_and_logout(browser):
    page = browser.new_page()
    page.goto(ORIGIN)
    expect(page.locator("#sync")).to_have_text("동기화 완료")
    browser.clear_cookies()
    page.locator("#reload").click()
    expect(page.locator("#login")).to_be_visible()
    page.locator("[name=password]").fill("local-final")
    with page.expect_response(lambda r: r.url == ORIGIN + "/api/push" and r.ok):
        page.locator("#signin button").click()
    page.locator("#settings").click()
    page.locator("#logout").click()
    expect(page.locator("#login")).to_be_visible()
    assert page.evaluate("navigator.serviceWorker.ready.then(r=>r.pushManager.getSubscription()).then(s=>s===null)")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="pos-memo-push-") as profile:
        check(profile)
    assert not Path(profile).exists()
    print("PASS: actual encrypted Web Push received with the memo tab closed")
