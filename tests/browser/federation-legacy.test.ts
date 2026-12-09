import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { fixture, ready, start, stop } from "../integration/support";

const rsbuildUrl = new URL(
  "../../packages/plugin-rsbuild/node_modules/@rsbuild/core/dist/index.js",
  import.meta.url,
).href;
const federationUrl = new URL(
  "../../packages/plugin-module-federation/node_modules/@module-federation/rsbuild-plugin/dist/index.js",
  import.meta.url,
).href;

test("legacy host and remote import a Chef layout in both directions without rebuilding legacy artifacts", async () => {
  const shell = await fixture(
    "export default {};",
    `async function run() {
      const loadLayout = async () => (await import('@demo/layout/app')).render();
      const loadWidgets = async () => (await import('@demo/widgets/app')).render();
      const first = location.search ? await loadWidgets() : await loadLayout();
      const second = location.search ? await loadLayout() : await loadWidgets();
      document.body.textContent = [first, second, await loadLayout()].join('|');
      document.body.id = 'result';
    }
    run().catch(error => { document.body.textContent = error.message; document.body.id = 'error'; });`,
  );
  const widgets = await fixture(
    "export default {};",
    `globalThis.widgetEvaluations = (globalThis.widgetEvaluations || 0) + 1;
    export async function render() {
      const { label } = await import('@demo/layout/label');
      return 'widgets:' + label;
    }`,
  );
  const layout = await fixture(
    `export default {
      app: { scope: 'demo', name: 'layout' }, basePath: '/demo-layout',
      dev: { host: '127.0.0.1', port: 32531 },
      federation: { exposes: { './app': './src/index.ts', './label': './src/label.ts' },
        devOrigin: process.env.LEGACY_REMOTE_ORIGIN,
        remotes: ['@demo/widgets'] }
    };`,
    `export async function render() {
      const { render } = await import('@demo/widgets/app');
      return 'layout:' + await render();
    }`,
  );
  await writeFile(
    join(layout.root, "src/label.ts"),
    'export const label = "ready";',
  );

  const projects = new Map([
    ["demo-shell", shell],
    ["demo-widgets", widgets],
    ["demo-layout", layout],
  ]);
  let development: ReturnType<typeof start> | undefined;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const [, mount, ...segments] = new URL(request.url).pathname.split("/");
      const project = projects.get(mount);
      if (!project) {
        return new Response("Not found", { status: 404 });
      }
      if (mount === "demo-layout" && development) {
        const url = new URL(request.url);
        return fetch(`http://127.0.0.1:32531${url.pathname}${url.search}`, {
          decompress: false,
        });
      }
      return new Response(
        Bun.file(
          join(project.root, "dist", segments.join("/") || "index.html"),
        ),
      );
    },
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

  try {
    const { createRsbuild } = await import(rsbuildUrl);
    const { pluginModuleFederation } = await import(federationUrl);
    // These builds use native MF with the old identities, without Chef plugins.
    for (const [name, project] of [
      ["shell", shell],
      ["widgets", widgets],
    ] as const) {
      const rsbuild = await createRsbuild({
        cwd: project.root,
        config: {
          mode: "production",
          server: { cors: { origin: [] } },
          logLevel: "error",
          source: { entry: { index: "./src/index.ts" } },
          output: { assetPrefix: name === "shell" ? "/demo-shell/" : "auto" },
          plugins: [
            pluginModuleFederation({
              name: `demo_${name}`,
              manifest: true,
              dts: false,
              dev: false,
              shareStrategy: "loaded-first",
              exposes: name === "widgets" ? { "./app": "./src/index.ts" } : {},
              remotes: {
                "@demo/layout": `demo_layout@${server.url.origin}/demo-layout/mf-manifest.json`,
                ...(name === "shell"
                  ? {
                      "@demo/widgets": `demo_widgets@${server.url.origin}/demo-widgets/mf-manifest.json`,
                    }
                  : {}),
              },
            }),
          ],
        },
      });
      await rsbuild.build();
    }

    const build = await start(layout.root, ["build"], {
      CHEF_TYPES_DISABLED: "1",
    }).result();
    expect(build.code, build.err).toBe(0);
    browser = await chromium.launch();
    for (const mode of ["build", "dev"]) {
      if (mode === "dev") {
        development = start(layout.root, ["dev"], {
          CHEF_TYPES_DISABLED: "1",
          LEGACY_REMOTE_ORIGIN: server.url.origin,
        });
        await ready(32531, development, "/demo-layout/mf-manifest.json");
      }
      for (const query of ["", "?widgets-first"]) {
        const page = await browser.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("requestfailed", (request) =>
          errors.push(`${request.url()}: ${request.failure()?.errorText}`),
        );
        page.on("response", (response) => {
          if (response.status() >= 400) {
            errors.push(`${response.status()} ${response.url()}`);
          }
        });
        try {
          await page.goto(`${server.url.origin}/demo-shell/${query}`);
          await page.waitForSelector("#result, #error");
          expect(
            await page.locator("body").textContent(),
            `${mode} ${query}: ${errors.join("\n")}`,
          ).toBe(
            query
              ? "widgets:ready|layout:widgets:ready|layout:widgets:ready"
              : "layout:widgets:ready|widgets:ready|layout:widgets:ready",
          );
          expect(await page.evaluate("globalThis.widgetEvaluations")).toBe(1);
          expect(errors).toEqual([]);
        } finally {
          await page.close();
        }
      }
    }
  } finally {
    await browser?.close();
    if (development) {
      await stop(development);
    }
    server.stop(true);
    for (const project of projects.values()) {
      await project.close();
    }
  }
}, 60000);
