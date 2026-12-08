import { test, expect } from "bun:test";
import { chromium } from "playwright";
import { resolve } from "node:path";
import { start, ready, stop } from "../integration/support";

for (const mode of ["dev", "preview"] as const) {
  test(`React host renders remote component with hooks (${mode})`, async () => {
    const host = resolve("examples/host"),
      remote = resolve("examples/remote");

    if (mode === "preview") {
      for (const root of [remote, host]) {
        const r = await start(root, ["build"]).result();

        expect(r.code).toBe(0);
      }
    }

    const processes = [start(remote, [mode]), start(host, [mode])] as const;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

    try {
      await ready(3001, processes[0], "/");
      await ready(3000, processes[1], "/");
      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      const requests: string[] = [];

      page.on("pageerror", (e) => errors.push(e.message));
      page.on("requestfailed", (r) => errors.push(r.url()));
      page.on("response", (r) => {
        requests.push(r.url());

        if (r.status() >= 400) {
          errors.push(`${r.status()} ${r.url()}`);
        }
      });
      await page.goto("http://127.0.0.1:3000/");
      await page
        .waitForSelector('[data-testid="remote-loaded"]', {
          timeout: 15000,
        })
        .catch((error) => {
          throw new Error(`${error}\n${errors.join("\n")}`);
        });
      expect(
        await page.locator('[data-testid="remote-loaded"]').textContent(),
      ).toBe("Привет из React remote");
      const remotePrefix =
        mode === "dev"
          ? "http://127.0.0.1:3000/__chef/apps/admin-remote/assets/"
          : "http://127.0.0.1:3001/";

      expect(requests).toContain(`${remotePrefix}mf-manifest.json`);
      expect(
        requests.some(
          (url) => url.startsWith(remotePrefix) && url.endsWith(".js"),
        ),
      ).toBe(true);
      await page.getByTestId("remote-counter").click();
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="remote-counter"]')
            ?.textContent === "Счётчик: 1",
      );
      expect(await page.getByTestId("remote-counter").textContent()).toBe(
        "Счётчик: 1",
      );
      expect(errors).toEqual([]);
    } finally {
      await browser?.close();

      for (const p of processes) {
        await stop(p);
      }
    }
  }, 60000);
}

for (const mode of ["dev", "preview"] as const) {
  test(`scoped remotes resolve from one origin with a custom entry (${mode})`, async () => {
    const { fixture } = await import("../integration/support");
    const projects = [];
    const processes: ReturnType<typeof start>[] = [];
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    let proxy: ReturnType<typeof Bun.serve> | undefined;

    try {
      projects.push(
        await fixture(
          `export default {
        app: { scope: "admin", name: "mfe" }, basePath: "/admin/mfe",
        dev: { host: "127.0.0.1", port: 31991 }, server: { host: "127.0.0.1", port: 31991 },
        federation: {
          devOrigin: "http://127.0.0.1:31992",
          remotes: ["@admin/widgets", { name: "@other/widgets", entry: "${mode === "dev" ? "http://127.0.0.1:31993" : ""}/custom/widgets/mf-manifest.json" }]
        },
      };`,
          `Promise.all([import("@admin/widgets/value"), import("@other/widgets/value")]).then(([a,b]) => {
        document.body.innerHTML = '<div data-testid="combined">' + a.value + ':' + b.value + '</div>';
      });`,
        ),
      );
      projects.push(
        await fixture(
          `export default {
        app: { scope: "admin", name: "widgets" }, basePath: "/admin-widgets",
        dev: { host: "127.0.0.1", port: 31992 }, server: { host: "127.0.0.1", port: 31992 },
        federation: { exposes: { "./value": "./src/index.ts" } },
      };`,
          'export const value = "admin";',
        ),
      );
      projects.push(
        await fixture(
          `export default {
        app: { scope: "other", name: "widgets" }, basePath: "/custom/widgets",
        dev: { host: "127.0.0.1", port: 31993 }, server: { host: "127.0.0.1", port: 31993 },
        federation: { exposes: { "./value": "./src/index.ts" } },
      };`,
          'export const value = "other";',
        ),
      );

      for (const [index, project] of projects.entries()) {
        if (mode === "preview") {
          const result = await start(project.root, ["build"]).result();

          expect(result.code, result.err).toBe(0);
        }

        const process = start(project.root, [mode]);

        processes.push(process);
        await ready(
          31991 + index,
          process,
          ["/admin/mfe/", "/admin-widgets/", "/custom/widgets/"][index],
        );
      }

      proxy = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,

        async fetch(request) {
          const url = new URL(request.url);
          const port = url.pathname.startsWith("/admin/mfe/")
            ? 31991
            : url.pathname.startsWith("/admin-widgets/")
              ? 31992
              : url.pathname.startsWith("/custom/widgets/")
                ? 31993
                : undefined;

          if (!port) {
            return new Response("Not found", { status: 404 });
          }

          const upstream = await fetch(
            `http://127.0.0.1:${port}${url.pathname}${url.search}`,
          );
          const headers = new Headers(upstream.headers);

          headers.delete("content-encoding");
          headers.delete("content-length");

          return new Response(await upstream.arrayBuffer(), {
            status: upstream.status,
            headers,
          });
        },
      });
      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      const requests: string[] = [];

      page.on("pageerror", (error) => errors.push(error.message));
      page.on("requestfailed", (request) => errors.push(request.url()));
      page.on("response", (response) => {
        requests.push(response.url());

        if (response.status() >= 400) {
          errors.push(`${response.status()} ${response.url()}`);
        }
      });
      const origin = `http://127.0.0.1:${proxy.port}`;

      await page.goto(`${origin}/admin/mfe/`);
      await page
        .waitForSelector('[data-testid="combined"]', { timeout: 15000 })
        .catch((error) => {
          throw new Error(`${error}\n${errors.join("\n")}`);
        });
      expect(await page.locator('[data-testid="combined"]').textContent()).toBe(
        "admin:other",
      );

      for (const path of mode === "dev"
        ? [
            "/admin/mfe/__chef/apps/admin-widgets/assets/",
            "/admin/mfe/__chef/apps/other-widgets/assets/",
          ]
        : ["/admin-widgets/", "/custom/widgets/"]) {
        expect(requests).toContain(`${origin}${path}mf-manifest.json`);
        expect(
          requests.some(
            (url) => url.startsWith(`${origin}${path}`) && url.endsWith(".js"),
          ),
        ).toBe(true);
      }

      expect(errors).toEqual([]);
    } finally {
      await browser?.close();
      proxy?.stop(true);

      for (const process of processes) {
        await stop(process);
      }

      for (const project of projects) {
        await project.close();
      }
    }
  }, 60000);
}
