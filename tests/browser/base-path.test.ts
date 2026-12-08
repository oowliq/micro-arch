import { test, expect } from "bun:test";
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "../integration/support";

for (const mode of ["dev", "preview"] as const) {
  for (const basePath of ["", "/demo/shell"]) {
    test(`assets load on slashless and nested routes: ${basePath || "root"} (${mode})`, async () => {
      const project = await fixture(
        `export default {app:{scope:"test",name:"base"},${basePath ? `basePath:${JSON.stringify(basePath)},` : ""}federation:false,dev: { host:"127.0.0.1",port:31995 }, server:{host:"127.0.0.1",port:31995}};`,
        `import "./style.css"; import("./message").then(({message}) => {document.body.innerHTML = '<p id="loaded">' + message + '</p>';});`,
      );
      let server: ReturnType<typeof start> | undefined;
      let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

      try {
        await writeFile(
          join(project.root, "src/message.ts"),
          'export const message = "loaded async chunk";',
        );
        await writeFile(
          join(project.root, "src/style.css"),
          "#loaded { color: rgb(12, 34, 56); }",
        );

        if (mode === "preview") {
          const result = await start(project.root, ["build"]).result();

          expect(result.code, result.err).toBe(0);
        }

        server = start(project.root, [mode]);
        await ready(31995, server, `${basePath}/`);
        browser = await chromium.launch();
        const page = await browser.newPage();
        const errors: string[] = [];

        page.on("pageerror", (error) => errors.push(error.message));
        page.on("requestfailed", (request) => errors.push(request.url()));
        page.on("response", (response) => {
          if (response.status() >= 400) {
            errors.push(`${response.status()} ${response.url()}`);
          }
        });

        for (const route of [
          basePath || "/",
          `${basePath}/demo/shell`,
          `${basePath}/orders/42`,
          `${basePath}/orders/42/`,
        ]) {
          const url = `http://127.0.0.1:31995${route}`;

          await page.goto(url);
          await page.waitForSelector("#loaded", { timeout: 5000 });
          expect(page.url()).toBe(url);
          expect(await page.locator("#loaded").textContent()).toBe(
            "loaded async chunk",
          );
          expect(
            await page
              .locator("#loaded")
              .evaluate((element) => getComputedStyle(element).color),
          ).toBe("rgb(12, 34, 56)");
        }

        expect(errors).toEqual([]);

        if (mode === "preview") {
          expect(
            (await fetch(`http://127.0.0.1:31995${basePath}/missing.js`))
              .status,
          ).toBe(404);
        }

        if (basePath) {
          expect(
            (
              await fetch(`http://127.0.0.1:31995${basePath}-other/`, {
                headers: { accept: "text/html" },
              })
            ).status,
          ).toBe(404);
        }
      } finally {
        await browser?.close();

        if (server) {
          await stop(server);
        }

        await project.close();
      }
    }, 30000);
  }
}
