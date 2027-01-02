"""Friday's isolated, opt-in Playwright browser."""

import base64
import re
from contextlib import AsyncExitStack, suppress
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.parse import quote_plus, urljoin, urlsplit

from playwright.async_api import (
    BrowserContext,
    Error,
    Page,
    Route,
    WebSocketRoute,
    async_playwright,
)

from ori_api.friday_models import BrowserOperation, DownloadArtifact


class FridayBrowser:
    def __init__(self, origins: set[str], search_url: str, *, headless: bool = False) -> None:
        self.origins = origins
        self.search_url = search_url
        self.headless = headless
        self._stack = AsyncExitStack()
        self._context: BrowserContext | None = None
        self._page: Page | None = None
        self._links: list[dict[str, str]] = []
        self._link_page: tuple[Page, str] | None = None

    def _allowed(self, url: str) -> bool:
        try:
            parts = urlsplit(url)
            if parts.username or parts.password or "\\" in url or "%" in parts.netloc:
                return False
            port = parts.port
            origin = f"{parts.scheme}://{parts.hostname}"
            if port and (parts.scheme, port) not in {("https", 443), ("http", 80)}:
                origin += f":{port}"
            return origin in self.origins
        except ValueError:
            return False

    def _check_url(self, url: str) -> None:
        if not self._allowed(url):
            raise ValueError("This address is outside Friday's approved browser origins.")

    async def _network(self, route: Route) -> None:
        if route.request.method not in {"GET", "HEAD"} or not self._allowed(route.request.url):
            await route.abort("blockedbyclient")
            return
        response = await route.fetch(max_redirects=0, timeout=7000)
        if 300 <= response.status < 400:
            await response.dispose()
            await route.abort("blockedbyclient")
            return
        try:
            await route.fulfill(response=response)
        finally:
            await response.dispose()

    async def _block_websocket(self, websocket: WebSocketRoute) -> None:
        await websocket.close()

    async def _ensure_page(self) -> Page:
        if self._context is None:
            playwright = await self._stack.enter_async_context(async_playwright())
            edge = Path("C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe")
            browser = await playwright.chromium.launch(
                headless=self.headless, channel="msedge" if edge.is_file() else None
            )
            self._stack.push_async_callback(browser.close)
            self._context = await browser.new_context(
                service_workers="block", accept_downloads=False
            )
            self._context.set_default_timeout(4000)
            await self._context.route("**/*", self._network)
            await self._context.route_web_socket("**/*", self._block_websocket)
            self._page = await self._context.new_page()
        if self._page is None or self._page.is_closed():
            self._page = await self._context.new_page()
        return self._page

    async def close(self) -> None:
        if self._context is not None:
            with suppress(Error):
                await self._context.unroute_all(behavior="ignoreErrors")
        await self._stack.aclose()

    async def run(
        self, request: BrowserOperation, *, main_content: bool = False
    ) -> tuple[dict[str, Any], DownloadArtifact | None]:
        page = await self._ensure_page()
        action = request.action
        assert self._context is not None
        if action in {"open", "search", "open_result"}:
            url = request.url
            if action == "search":
                if "{query}" not in self.search_url or not request.text.strip():
                    raise ValueError("Configure an approved search URL and supply a query.")
                url = self.search_url.replace("{query}", quote_plus(request.text))
            if action == "open_result":
                if self._link_page != (page, page.url) or request.index > len(self._links):
                    raise ValueError("List the links on the current page before opening a result.")
                url = self._links[request.index - 1]["url"]
                page = await self._context.new_page()
                self._page = page
            self._check_url(url)
            response = await page.goto(url, wait_until="domcontentloaded", timeout=9000)
            if response is None or not response.ok:
                raise ValueError("The approved page did not load successfully.")
            self._check_url(page.url)
        elif action == "tabs":
            return {
                "tabs": [
                    {"index": index, "url": tab.url, "active": tab is page}
                    for index, tab in enumerate(self._context.pages, 1)
                ][:20]
            }, None
        elif action == "switch_tab":
            tabs = self._context.pages
            if request.index > len(tabs):
                raise ValueError("Choose a listed tab.")
            page = tabs[request.index - 1]
            self._check_url(page.url)
            self._page = page
            await page.bring_to_front()
        else:
            self._check_url(page.url)
            if action in {"back", "forward"}:
                navigate = page.go_back if action == "back" else page.go_forward
                response = await navigate(wait_until="domcontentloaded", timeout=9000)
                if response is None or not response.ok:
                    raise ValueError("There is no available approved page in that direction.")
                self._check_url(page.url)
            elif action == "read":
                body = await page.locator("main" if main_content else "body").first.inner_text()
                return {"url": page.url, "title": await page.title(), "text": body[:7000]}, None
            elif action == "links":
                matches = page.get_by_role("link")
                self._links = []
                for index in range(min(await matches.count(), 60)):
                    link = matches.nth(index)
                    destination = urljoin(page.url, await link.get_attribute("href") or "")
                    title = (await link.inner_text()).strip()[:140]
                    if title and self._allowed(destination):
                        self._links.append({"title": title, "url": destination})
                    if len(self._links) >= 20:
                        break
                self._link_page = (page, page.url)
                return {"url": page.url, "links": self._links}, None
            elif action == "click":
                button = page.get_by_role("button", name=request.text, exact=True)
                if await button.count() != 1 or await button.evaluate(
                    "(node) => Boolean(node.closest('form')) || node.type === 'submit'"
                ):
                    raise ValueError("Choose a unique button outside form submission.")
                await button.click()
                self._check_url(page.url)
            elif action == "fill":
                field = page.get_by_role("textbox", name=request.text, exact=True)
                if await field.count() != 1 or await field.evaluate(
                    "(node) => node.type === 'password' || "
                    "/password|one-time-code|cc-/i.test(node.autocomplete)"
                ):
                    raise ValueError("Choose a unique non-credential text field.")
                await field.fill(request.value)
                if await field.input_value() != request.value:
                    raise ValueError("The page did not retain the approved field value.")
                return {"url": page.url, "field": request.text, "value_verified": True}, None
            elif action == "scroll":
                await page.keyboard.press("PageUp" if request.text == "up" else "PageDown")
            elif action == "find":
                if not request.text:
                    raise ValueError("Enter text to find.")
                match = page.get_by_text(request.text, exact=False).first
                await match.scroll_into_view_if_needed()
                return {"url": page.url, "match": (await match.inner_text())[:350]}, None
            elif action == "download":
                return await self._download(request.url)
        return {"url": page.url, "title": await page.title()}, None

    async def _download(self, url: str) -> tuple[dict[str, Any], DownloadArtifact]:
        assert self._context is not None
        self._check_url(url)
        filename = PurePosixPath(urlsplit(url).path).name
        if not re.fullmatch(
            r"[\w.-]{1,100}\.(pdf|txt|md|csv|docx|xlsx|pptx|png|jpg)", filename, re.I
        ):
            raise ValueError("Choose a supported download file.")
        response = await self._context.request.get(url, max_redirects=0, timeout=8000)
        try:
            if not response.ok:
                raise ValueError("The approved download was unavailable.")
            data = await response.body()
            if not 0 < len(data) <= 2_000_000:
                raise ValueError("The file is empty or larger than the download limit.")
            return {"url": url, "name": filename, "bytes": len(data)}, DownloadArtifact(
                name=filename, data=base64.b64encode(data).decode("ascii")
            )
        finally:
            await response.dispose()
