import { expect, test } from "bun:test";
import { chromium } from "playwright";
import { join, resolve } from "node:path";
import { readFile, rm, writeFile } from "node:fs/promises";
import { fixture, ready, start, stop } from "../integration/support";

const runtime = JSON.stringify(resolve("packages/runtime/dist/index.js"));

function trackProcess(
  p: ReturnType<typeof Bun.spawn<"ignore", "pipe", "pipe">>,
) {
  const out = new Response(p.stdout).text();
  const err = new Response(p.stderr).text();

  return {
    p,
    async result() {
      return { code: await p.exited, out: await out, err: await err };
    },
  };
}

for (const mode of ["preview", "standalone", "dev", "preview-proxy"] as const) {
  test(`nested remotes without HTML use the page deployment (${mode})`, async () => {
    const projects: Awaited<ReturnType<typeof fixture>>[] = [];
    const processes: ReturnType<typeof start>[] = [];
    const backendRequests: string[] = [];
    const backend = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch(request) {
        const path = new URL(request.url).pathname;
        backendRequests.push(path);
        return Response.json({ path });
      },
    });
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
    let gateway: ReturnType<typeof Bun.serve> | undefined;

    try {
      projects.push(
        await fixture(
          `export default {
        app: { scope: "demo", name: "host" },
        dev: { host: "127.0.0.1", port: 32401 }, server: { host: "127.0.0.1", port: 32401 },
        runtimeConfig: { label: "CHEF_BROWSER_RUNTIME_LABEL" },
        security: { csp: true },
        federation: { devOrigin: "http://127.0.0.1:32402", remotes: [{name:"@demo/layout",entry:"/demo-layout/mf-manifest.json",serverProxy:{}}] }
      };`,
          `import { appUrl, deploymentPath, getRuntimeConfig } from ${runtime};
        import "./style.css";
        const hostPath = deploymentPath("/host");
        import("@demo/layout/load").then(async ({ load }) => {
          const result = await load();
          const config = getRuntimeConfig();
          document.body.innerHTML = '<div id="result">' + hostPath + ':' + config.label + ':' + result + '</div>';
        });`,
        ),
      );
      await writeFile(
        join(projects[0].root, "src/style.css"),
        "body { color: rgb(1, 2, 3); }",
      );
      projects.push(
        await fixture(
          `export default {
        app: { scope: "demo", name: "layout" }, basePath: "/demo-layout",
        dev: { host: "127.0.0.1", port: 32402 }, server: { host: "127.0.0.1", port: 32402 },
        runtimeConfig: { label: "CHEF_BROWSER_RUNTIME_LABEL" },
        backends: [{ from: "/demo-layout/api", to: "http://127.0.0.1:${backend.port}/layout" }],
        federation: { devOrigin: "http://127.0.0.1:32403", exposes: { "./load": "./src/index.ts" }, remotes: [{name:"@demo/profile",entry:"/demo-profile/mf-manifest.json",serverProxy:{}}] }
      };`,
          `import { appUrl, deploymentPath, getRuntimeConfig } from ${runtime};
        export async function load() {
          const response = await fetch(appUrl("/api/menu?limit=1"));
          const menu = await response.json();
          const { load } = await import("@demo/profile/load");
          const config = getRuntimeConfig();
          return config.label + ':' + menu.path + ':' + await load();
        }`,
        ),
      );
      projects.push(
        await fixture(
          `export default {
        app: { scope: "demo", name: "profile" }, basePath: "/demo-profile",
        dev: { host: "127.0.0.1", port: 32403 }, server: { host: "127.0.0.1", port: 32403 },
        runtimeConfig: { label: "CHEF_BROWSER_RUNTIME_LABEL" },
        backends: [{ from: "/demo-profile/api", to: "http://127.0.0.1:${backend.port}/profile" }],
        federation: { exposes: { "./load": "./src/index.ts" } }
      };`,
          `import { appUrl, deploymentPath, getRuntimeConfig } from ${runtime};
        export async function load() {
          const response = await fetch(appUrl("/api/user"));
          const user = await response.json();
          const { suffix } = await import("./lazy");
          const config = getRuntimeConfig();
          return config.label + ':' + user.path + ':' + suffix;
        }`,
        ),
      );
      await writeFile(
        join(projects[2].root, "src/lazy.ts"),
        'export const suffix = "lazy";',
      );

      const artifacts: string[] = [];
      if (mode !== "dev") {
        for (const project of projects) {
          const build = await start(
            project.root,
            mode === "preview-proxy" ? ["build", "--proxy-remotes"] : ["build"],
            {
              CHEF_DEPLOYMENT_PREFIX: "/must-not-be-baked",
            },
          ).result();
          expect(build.code, build.err).toBe(0);
          artifacts.push(
            await readFile(join(project.root, "dist/index.html"), "utf8"),
          );
        }
        for (const project of projects.slice(1)) {
          await rm(join(project.root, "dist/index.html"));
        }
      }

      browser = await chromium.launch();
      for (const prefix of mode !== "dev"
        ? ["", "/feature-42", "/team/feature-43"]
        : ["/feature-42"]) {
        for (const [index, project] of projects.entries()) {
          const environment = {
            ...process.env,
            CHEF_DEPLOYMENT_PREFIX: prefix,
            CHEF_BROWSER_RUNTIME_LABEL: `${prefix}:${index}`,
          };
          const running =
            mode === "standalone"
              ? trackProcess(
                  Bun.spawn(
                    [
                      process.execPath,
                      "--no-env-file",
                      join(project.root, "dist/server/index.js"),
                    ],
                    {
                      cwd: project.root,
                      env: environment,
                      stdout: "pipe",
                      stderr: "pipe",
                    },
                  ),
                )
              : start(
                  project.root,
                  [mode === "preview-proxy" ? "preview" : mode],
                  {
                    CHEF_DEPLOYMENT_PREFIX: prefix,
                    CHEF_BROWSER_RUNTIME_LABEL: `${prefix}:${index}`,
                  },
                );
          processes.push(running);
          await ready(
            32401 + index,
            running,
            index === 0
              ? "/"
              : `/demo-${index === 1 ? "layout" : "profile"}/mf-manifest.json`,
          );
        }
        const requests: string[] = [];
        gateway = Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          async fetch(request) {
            const url = new URL(request.url);
            requests.push(url.pathname + url.search);
            if (prefix && !url.pathname.startsWith(`${prefix}/`)) {
              return new Response("Outside deployment", { status: 404 });
            }
            const path = url.pathname.slice(prefix.length);
            let port = 32401;
            if (
              path.startsWith("/demo-layout/") ||
              path.startsWith("/__chef/remotes/demo-profile/")
            ) {
              port = 32402;
            } else if (path.startsWith("/demo-profile/")) {
              port = 32403;
            }
            return fetch(
              new Request(
                `http://127.0.0.1:${port}${path}${url.search}`,
                request,
              ),
              { redirect: "manual", decompress: false },
            );
          },
        });
        const page = await browser.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        page.on("requestfailed", (request) => errors.push(request.url()));
        page.on("response", (response) => {
          if (response.status() >= 400) {
            errors.push(`${response.status()} ${response.url()}`);
          }
        });
        try {
          if (prefix === "") {
            await page.route("**/deep/route", async (route) => {
              const response = await route.fetch();
              const html = (await response.text()).replace(
                /<meta[^>]*name="chef-deployment-prefix"[^>]*>/,
                "",
              );
              await route.fulfill({ response, body: html });
            });
          }
          await page.goto(
            `http://127.0.0.1:${gateway.port}${prefix}/deep/route`,
          );
          await page
            .waitForSelector("#result", { timeout: 15000 })
            .catch((error) => {
              throw new Error(
                `${error}\n${errors.join("\n")}\n${requests.join("\n")}`,
              );
            });
          expect(await page.locator("#result").textContent()).toBe(
            `${prefix}/host:${prefix}:0:${prefix}:1:/layout/menu:${prefix}:2:/profile/user:lazy`,
          );
          expect(
            await page
              .locator("body")
              .evaluate((body) => getComputedStyle(body).color),
          ).toBe("rgb(1, 2, 3)");
          if (mode !== "dev" && mode !== "preview-proxy") {
            expect(requests).toContain(
              `${prefix}/demo-layout/api/menu?limit=1`,
            );
            expect(requests).toContain(`${prefix}/demo-profile/api/user`);
          }
          expect(
            requests.filter((path) => path.endsWith("mf-manifest.json")).length,
          ).toBeGreaterThanOrEqual(2);
          expect(
            requests.some(
              (path) =>
                path.includes("/demo-layout/index.html") ||
                path.includes("/demo-profile/index.html"),
            ),
          ).toBe(false);
          expect(
            requests.filter((path) => path.endsWith("chef-runtime.json")),
          ).toHaveLength(0);
          expect(errors).toEqual([]);
        } finally {
          await page.close();
          gateway.stop(true);
          gateway = undefined;
          for (const process of processes.splice(0)) {
            await stop(process);
          }
        }
      }
      if (mode !== "dev") {
        expect(
          await readFile(join(projects[0].root, "dist/index.html"), "utf8"),
        ).toBe(artifacts[0]);
      }
      expect(backendRequests).toContain("/layout/menu");
      expect(backendRequests).toContain("/profile/user");
    } finally {
      await browser?.close();
      gateway?.stop(true);
      backend.stop(true);
      for (const process of processes) {
        await stop(process);
      }
      for (const project of projects) {
        await project.close();
      }
    }
  }, 120000);
}

test("deploymentPath defaults to root and preserves the page context for its lifetime", async () => {
  const secondRuntime = JSON.stringify(
    `${resolve("packages/runtime/dist/index.js")}?second-copy`,
  );
  const project = await fixture(
    'export default { app: { scope: "demo", name: "paths" }, federation: false, dev: { host: "127.0.0.1", port: 32404 }, server: { host: "127.0.0.1", port: 32404 } };',
    `import { deploymentPath } from ${runtime};
     import { deploymentPath as lateDeploymentPath } from ${secondRuntime};
     Object.assign(window, { chefDeploymentPath: deploymentPath, chefLateDeploymentPath: lateDeploymentPath });
     document.body.textContent = "ready";`,
  );
  let running: ReturnType<typeof start> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

  try {
    const build = await start(project.root, ["build"]).result();
    expect(build.code, build.err).toBe(0);
    running = start(project.root, ["preview"], { CHEF_DEPLOYMENT_PREFIX: "" });
    await ready(32404, running);
    browser = await chromium.launch();
    for (const [meta, expectedPrefix] of [
      ["", ""],
      ['<meta name="chef-deployment-prefix">', ""],
      ['<meta name="chef-deployment-prefix" content="">', ""],
      ['<meta name="chef-deployment-prefix" content="/">', ""],
      [
        '<meta name="chef-deployment-prefix" content="/feature-42">',
        "/feature-42",
      ],
      ['<meta name="chef-deployment-prefix" content="/../other">', null],
    ] as const) {
      const page = await browser.newPage();
      try {
        await page.route("http://127.0.0.1:32404/", async (route) => {
          const response = await route.fetch();
          const html = (await response.text()).replace(
            /<meta[^>]*name="chef-deployment-prefix"[^>]*>/,
            meta,
          );
          await route.fulfill({ response, body: html });
        });
        await page.goto("http://127.0.0.1:32404/");
        await page.waitForFunction(
          "typeof window.chefDeploymentPath === 'function'",
        );
        if (expectedPrefix === null) {
          await expect(
            page.evaluate("window.chefDeploymentPath('/api/user')"),
          ).rejects.toThrow();
          continue;
        }

        expect(await page.evaluate("window.chefDeploymentPath('/')")).toBe(
          `${expectedPrefix}/`,
        );
        expect(
          await page.evaluate(
            "window.chefDeploymentPath('/api/user?q=%2F#item')",
          ),
        ).toBe(`${expectedPrefix}/api/user?q=%2F#item`);
        await page.evaluate(() => {
          document
            .querySelector('meta[name="chef-deployment-prefix"]')
            ?.remove();
          const meta = document.createElement("meta");
          meta.name = "chef-deployment-prefix";
          meta.content = "/other";
          document.head.append(meta);
        });
        expect(
          await page.evaluate("window.chefDeploymentPath('/api/user')"),
        ).toBe(`${expectedPrefix}/api/user`);
        expect(
          await page.evaluate("window.chefLateDeploymentPath('/api/user')"),
        ).toBe(`${expectedPrefix}/api/user`);
      } finally {
        await page.close();
      }
    }
  } finally {
    await browser?.close();
    if (running) {
      await stop(running);
    }
    await project.close();
  }
});
