import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const outputDirectory = fileURLToPath(new URL("../dist", import.meta.url));
const contentDirectory = fileURLToPath(
  new URL("../src/content/docs", import.meta.url),
);
const artifactsDirectory = fileURLToPath(
  new URL("../../.artifacts/documentation/", import.meta.url),
);
const pages = new Map<string, { ids: Set<string>; links: string[] }>();
const browserErrors: string[] = [];
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const pathname = decodeURIComponent(new URL(request.url).pathname);
    const filename = pathname.endsWith("/")
      ? `${pathname}index.html`
      : pathname;
    const path = resolve(outputDirectory, `.${filename}`);

    if (!path.startsWith(`${outputDirectory}${sep}`)) {
      return new Response("Forbidden", { status: 403 });
    }

    const file = Bun.file(path);
    return (await file.exists())
      ? new Response(file)
      : new Response("Not found", { status: 404 });
  },
});

try {
  const browser = await chromium.launch();

  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    page.on("pageerror", (error) => browserErrors.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400) {
        browserErrors.push(`${response.status()} ${response.url()}`);
      }
    });

    for await (const filename of new Bun.Glob("**/index.html").scan(
      outputDirectory,
    )) {
      const pathname = `/${filename.replaceAll("\\", "/").replace(/index\.html$/, "")}`;
      const response = await page.goto(new URL(pathname, server.url).href);
      assert.equal(response?.status(), 200, pathname);
      assert.equal(await page.locator("h1").count(), 1, pathname);
      assert.equal(
        await page.locator("html").getAttribute("lang"),
        "ru",
        pathname,
      );

      const content = await page.evaluate(() => ({
        ids: [...document.querySelectorAll("[id]")].map(
          (element) => element.id,
        ),
        links: [...document.querySelectorAll<HTMLAnchorElement>("a[href]")].map(
          (anchor) => anchor.href,
        ),
      }));
      pages.set(pathname, { ids: new Set(content.ids), links: content.links });
    }

    let sourcePageCount = 0;

    for await (const filename of new Bun.Glob("**/*.md").scan(
      contentDirectory,
    )) {
      if (filename !== "404.md") {
        sourcePageCount += 1;
      }
    }

    assert(sourcePageCount > 0, "Не найдены исходные страницы документации");
    assert.equal(
      pages.size,
      sourcePageCount,
      "Каждая Markdown-страница должна попасть в сборку",
    );

    for (const [pathname, content] of pages) {
      for (const href of content.links) {
        const target = new URL(href);

        if (target.origin !== server.url.origin) {
          continue;
        }

        const targetPage = pages.get(decodeURIComponent(target.pathname));
        assert(targetPage, `Нет страницы: ${pathname} → ${target.pathname}`);

        if (target.hash) {
          assert(
            targetPage.ids.has(decodeURIComponent(target.hash.slice(1))),
            `Нет якоря: ${pathname} → ${target.pathname}${target.hash}`,
          );
        }
      }
    }

    await page.goto(server.url.href);
    await page.locator("button[data-open-modal]").click();
    await page.locator("#starlight__search input").fill("runtimeConfig");
    const searchResult = page.locator(".pagefind-ui__result-link").first();
    await searchResult.waitFor({ state: "visible" });
    assert(
      await searchResult.getAttribute("href"),
      "Поиск должен возвращать ссылки",
    );
    await page.locator("#starlight__search input").fill("Жизненный цикл");
    await page
      .locator(".pagefind-ui__result-link")
      .filter({ hasText: "Жизненный цикл команды" })
      .first()
      .waitFor({ state: "visible" });
    await page.keyboard.press("Escape");

    await mkdir(artifactsDirectory, { recursive: true });
    await page.screenshot({
      path: resolve(artifactsDirectory, "desktop.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(new URL("/reference/configuration/", server.url).href);
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      "Страница не должна иметь горизонтальный overflow на мобильном экране",
    );
    await page.locator('button[popovertarget="starlight__sidebar"]').click();
    await page
      .locator("#starlight__sidebar:popover-open")
      .waitFor({ state: "visible" });
    await page
      .locator('#starlight__sidebar a[href="/concepts/lifecycle/"]')
      .click();
    await page.waitForURL("**/concepts/lifecycle/");
    await page.screenshot({
      path: resolve(artifactsDirectory, "mobile.png"),
      fullPage: true,
    });
    assert.deepEqual(
      browserErrors,
      [],
      "Ошибки JavaScript или загрузки ресурсов сайта",
    );
  } finally {
    await browser.close();
  }
} finally {
  await server.stop(true);
}
