import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { fixture, ready, start, stop } from "../integration/support";

for (const mode of ["dev", "preview"] as const) {
  test(`legacy deployment path precedes blocking scripts under CSP and a native base (${mode})`, async () => {
    const project = await fixture(
      `export default {
        app: { scope: "demo", name: "legacy" }, federation: false,
        dev: { host: "127.0.0.1", port: 32539 },
        server: { host: "127.0.0.1", port: 32539 },
        security: { csp: true },
        rsbuild: { configure(config) {
          config.server.base = "/shell/";
          config.html = { ...config.html, scriptLoading: "blocking" };
        } },
      };`,
      `document.documentElement.dataset.mainMfeAtEntry = window.__MAIN_MFE_BASE_PATH;`,
    );
    let running: ReturnType<typeof start> | undefined;
    let gateway: ReturnType<typeof Bun.serve> | undefined;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

    try {
      if (mode === "preview") {
        const build = await start(project.root, ["build"], {
          CHEF_APP_PREFIX: "/must-not-be-baked",
          CHEF_DEPLOYMENT_PREFIX: "/must-not-be-baked",
        }).result();
        expect(build.code, build.err).toBe(0);
      }
      browser = await chromium.launch();

      for (const [deployment, app] of [
        ["", ""],
        ["", "/gateway"],
        ["/team/feature-42", "/gateway"],
      ]) {
        running = start(project.root, [mode], {
          CHEF_DEPLOYMENT_PREFIX: deployment,
          CHEF_APP_PREFIX: app,
        });
        await ready(32539, running, "/shell/");
        const externalPrefix = `${deployment}${app}`;
        gateway = Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          fetch(request) {
            const url = new URL(request.url);
            if (!url.pathname.startsWith(`${externalPrefix}/shell/`)) {
              return new Response("Outside host", { status: 404 });
            }
            return fetch(
              `http://127.0.0.1:32539${url.pathname.slice(externalPrefix.length)}${url.search}`,
              {
                headers: request.headers,
                redirect: "manual",
                decompress: false,
              },
            );
          },
        });
        const page = await browser.newPage();
        try {
          await page.addInitScript(() => {
            document.addEventListener("securitypolicyviolation", () => {
              document.documentElement.dataset.cspViolation = "true";
            });
          });
          const response = await page.goto(
            `${gateway.url.origin}${externalPrefix}/shell/nested/route`,
          );
          expect(response?.headers()["content-security-policy"]).toContain(
            "script-src 'self'",
          );
          await page.waitForFunction(
            () => document.documentElement.dataset.mainMfeAtEntry !== undefined,
          );
          expect(
            await page.locator("html").getAttribute("data-main-mfe-at-entry"),
          ).toBe(deployment || "/");
          expect(
            await page.locator("html").getAttribute("data-csp-violation"),
          ).toBeNull();
        } finally {
          await page.close();
          gateway.stop(true);
          gateway = undefined;
          await stop(running);
          running = undefined;
        }
      }
    } finally {
      await browser?.close();
      gateway?.stop(true);
      if (running) {
        await stop(running);
      }
      await project.close();
    }
  }, 30000);
}
