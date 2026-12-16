import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "../integration/support";

for (const command of ["dev", "preview"]) {
  test(`${command} proxies named, custom and absolute remotes including CSS and dynamic chunks without CORS`, async () => {
    const projects: Awaited<ReturnType<typeof fixture>>[] = [];
    const processes: ReturnType<typeof start>[] = [];
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    const upstreamRequests: string[] = [];
    const gateway = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const url = new URL(request.url);
        upstreamRequests.push(url.pathname + url.search);
        if (url.pathname === "/test-catalog/preferences/current") {
          return Response.json({ theme: "light" });
        }
        const custom = url.pathname.startsWith("/custom/reports/");
        const path = custom
          ? url.pathname.slice("/custom/reports".length)
          : url.pathname;
        const upstream = await fetch(
          `http://127.0.0.1:${custom ? 31962 : 31961}${path}${url.search}`,
        );
        const headers = new Headers(upstream.headers);
        headers.delete("content-encoding");
        headers.delete("content-length");
        return new Response(upstream.body, {
          status: upstream.status,
          headers,
        });
      },
    });

    try {
      for (const [index, name] of ["catalog", "reports", "local"].entries()) {
        const basePath = index === 0 ? "/test-catalog" : "";
        const project = await fixture(
          `export default {
        app: { scope: "test", name: "${name}" }, basePath: "${basePath}",
        dev: { host: "127.0.0.1", port: ${31961 + index} }, server: { host: "127.0.0.1", port: ${31961 + index} },
        federation: { exposes: { "./value": "./src/index.ts" } }
      }`,
          `import "./style.css"; export async function value() { const { suffix } = await import("./lazy"); return "${name}" + suffix; }`,
        );
        projects.push(project);
        if (name === "catalog") {
          await Bun.write(
            join(project.root, "public/static-assets/sdk.js"),
            'document.body.dataset.sdk = "loaded";',
          );
        }
        await writeFile(
          join(project.root, "src/style.css"),
          `#${name} { color: rgb(12, 34, 56); }`,
        );
        await writeFile(
          join(project.root, "src/lazy.ts"),
          'export const suffix = "-dynamic";',
        );
        await writeFile(
          join(project.root, ".env"),
          "CHEF_TYPES_DISABLED=true\n",
        );
        if (command === "preview") {
          const built = await start(project.root, ["build"]).result();
          expect(built.code, built.err).toBe(0);
        }
        const process = start(project.root, [command]);
        processes.push(process);
        await ready(31961 + index, process, `${basePath}/mf-manifest.json`);
        const response = await fetch(
          `http://127.0.0.1:${31961 + index}${basePath}/mf-manifest.json`,
          { headers: { origin: "http://127.0.0.1:31960" } },
        );
        expect(response.headers.has("access-control-allow-origin")).toBe(false);
      }

      const host = await fixture(
        `export default {
      app: { scope: "test", name: "host" }, basePath: "/app",
      dev: { host: "127.0.0.1", port: 31960 }, server: { host: "127.0.0.1", port: 31960 },
      federation: {
        devOrigin: "http://127.0.0.1:${gateway.port}",
        remotes: ["@test/catalog", { name: "@test/reports", entry: "/custom/reports/mf-manifest.json?v=2" }, { name: "@test/local", entry: "http://127.0.0.1:31963/mf-manifest.json" }]
      }
    }`,
        `Promise.all([import("@test/catalog/value"), import("@test/reports/value"), import("@test/local/value")]).then(async (modules) => {
      const values = await Promise.all(modules.map((module) => module.value()));
      document.body.innerHTML = values.map((value) => '<p id="' + value.split('-')[0] + '">' + value + '</p>').join('');
    });`,
      );
      projects.push(host);
      await writeFile(join(host.root, ".env"), "CHEF_TYPES_DISABLED=true\n");
      if (command === "preview") {
        const built = await start(host.root, [
          "build",
          "--proxy-remotes",
        ]).result();
        expect(built.code, built.err).toBe(0);
      }
      const process = start(host.root, [command]);
      processes.push(process);
      await ready(31960, process, "/app/");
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
      await page.goto("http://127.0.0.1:31960/app/deep/route");
      await page
        .waitForSelector("#local", { timeout: 15000 })
        .catch(async (error) => {
          throw new Error(
            `${error}\n${errors.join("\n")}\n${requests.join("\n")}\n${await page.content()}`,
          );
        });
      for (const name of ["catalog", "reports", "local"]) {
        expect(await page.locator(`#${name}`).textContent()).toBe(
          `${name}-dynamic`,
        );
        expect(
          await page
            .locator(`#${name}`)
            .evaluate((element) => getComputedStyle(element).color),
        ).toBe("rgb(12, 34, 56)");
        expect(
          requests.some((url) =>
            url.includes(
              command === "dev"
                ? `/__chef/apps/test-${name}/assets/mf-manifest.json`
                : `/__chef/remotes/test-${name}/mf-manifest.json`,
            ),
          ),
        ).toBe(true);
      }
      await page.addScriptTag({ url: "/test-catalog/static-assets/sdk.js" });
      expect(await page.locator("body").getAttribute("data-sdk")).toBe(
        "loaded",
      );
      expect(
        await page.evaluate(async () => {
          const response = await fetch("/test-catalog/preferences/current");
          return response.json();
        }),
      ).toEqual({ theme: "light" });
      expect(
        requests.every(
          (url) => new URL(url).origin === "http://127.0.0.1:31960",
        ),
      ).toBe(true);
      expect(upstreamRequests).toContain(
        "/custom/reports/mf-manifest.json?v=2",
      );
      expect(upstreamRequests.some((url) => url.includes("/test/local/"))).toBe(
        false,
      );
      expect(errors).toEqual([]);
    } finally {
      await browser?.close();
      gateway.stop(true);
      for (const process of processes.reverse()) {
        await stop(process);
      }
      for (const project of projects) {
        await project.close();
      }
    }
  }, 60000);
}
