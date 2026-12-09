import { expect, test } from "bun:test";
import { symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import { fixture, ready, start, stop } from "../integration/support";

for (const remoteOnly of [false, true]) {
  test(`dev host keeps React Fast Refresh when consuming a production remote (remote-only shared=${remoteOnly})`, async () => {
    const shared = {
      react: { singleton: true, requiredVersion: "^19.3.1" },
      "react-dom": { singleton: true, requiredVersion: "^19.3.1" },
      "react-dom/client": { singleton: true, requiredVersion: "^19.3.1" },
    };
    const remote = await fixture(
      `export default ${JSON.stringify({
        app: { scope: "test", name: "remote" },
        server: { host: "127.0.0.1", port: 32642 },
        federation: {
          shared: {
            ...shared,
            ...(remoteOnly
              ? {
                  "@fixture/remote-only": {
                    import: "./src/library.ts",
                    version: "1.0.0",
                  },
                }
              : {}),
          },
          exposes: { "./Counter": "./src/Counter.tsx" },
        },
      })};`,
    );
    const host = await fixture(
      `export default ${JSON.stringify({
        app: { scope: "test", name: "host" },
        dev: { host: "127.0.0.1", port: 32641 },
        federation: {
          shared: {
            ...shared,
            ...(remoteOnly
              ? {
                  "@fixture/remote-only": {
                    import: false,
                    requiredVersion: "1.0.0",
                  },
                }
              : {}),
          },
          remotes: [
            {
              name: "@test/remote",
              entry: "http://127.0.0.1:32642/mf-manifest.json",
            },
          ],
        },
      })};`,
      'import("./bootstrap");',
    );
    const createCounterSource = (name: string, label: string) => `
    import { createElement, useState } from "react";
    export default function Counter() {
      const [count, setCount] = useState(0);
      return createElement("button", { "data-testid": "${name}", onClick: () => setCount(count + 1) }, "${label}: " + count);
    }
  `;
    const processes: ReturnType<typeof start>[] = [];
    let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

    try {
      for (const project of [host, remote]) {
        await writeFile(
          join(project.root, "package.json"),
          JSON.stringify({
            private: true,
            dependencies: { react: "19.3.1", "react-dom": "19.3.1" },
          }),
        );
        await symlink(
          resolve("examples/remote/node_modules"),
          join(project.root, "node_modules"),
          process.platform === "win32" ? "junction" : "dir",
        );
      }
      await writeFile(
        join(remote.root, "src/Counter.tsx"),
        `${createCounterSource("remote", "Remote")}\nexport { useState as remoteUseState } from "react";`,
      );
      await writeFile(
        join(remote.root, "src/library.ts"),
        'export const label = "remote-only";',
      );
      const component = join(host.root, "src/Counter.tsx");
      await writeFile(component, createCounterSource("host", "Before"));
      await writeFile(
        join(host.root, "src/bootstrap.tsx"),
        `import { createElement, useState } from "react";
       import { createRoot } from "react-dom/client";
       import Counter from "./Counter";
       import RemoteCounter, { remoteUseState } from "@test/remote/Counter";
       ${remoteOnly ? 'import { label } from "@fixture/remote-only"; document.documentElement.dataset.remoteOnly = label;' : ""}
       document.documentElement.dataset.sharedReact = String(useState === remoteUseState);
       createRoot(document.getElementById("root")).render(createElement("main", null,
         createElement(Counter), createElement(RemoteCounter)));
      `,
      );
      const build = await start(remote.root, ["build"]).result();
      expect(build.code, build.out + build.err).toBe(0);
      const remoteProcess = start(remote.root, ["preview"]);
      processes.push(remoteProcess);
      await ready(32642, remoteProcess, "/");
      const hostProcess = start(host.root, ["dev"]);
      processes.push(hostProcess);
      await ready(32641, hostProcess, "/");

      browser = await chromium.launch();
      const page = await browser.newPage();
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("http://127.0.0.1:32641/");
      await page
        .getByTestId("host")
        .waitFor({ timeout: 10000 })
        .catch((error) => {
          throw new Error(`${error}\n${errors.join("\n")}`);
        });
      await page.getByTestId("host").click();
      await page.getByTestId("remote").click();
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="host"]')?.textContent ===
            "Before: 1" &&
          document.querySelector('[data-testid="remote"]')?.textContent ===
            "Remote: 1",
      );
      expect(
        await page.evaluate(() => document.documentElement.dataset.sharedReact),
      ).toBe("true");
      if (remoteOnly) {
        expect(
          await page.evaluate(
            () => document.documentElement.dataset.remoteOnly,
          ),
        ).toBe("remote-only");
      }
      await page.evaluate(() => {
        document.documentElement.dataset.persistent = "same-document";
      });
      await writeFile(component, createCounterSource("host", "After"));
      await page.waitForFunction(
        () =>
          document.querySelector('[data-testid="host"]')?.textContent ===
          "After: 1",
        undefined,
        { timeout: 10000 },
      );
      expect(await page.getByTestId("remote").textContent()).toBe("Remote: 1");
      expect(
        await page.evaluate(() => document.documentElement.dataset.persistent),
      ).toBe("same-document");
      expect(errors).toEqual([]);
    } finally {
      await browser?.close();
      for (const process of processes.reverse()) {
        await stop(process);
      }
      await host.close();
      await remote.close();
    }
  }, 60000);
}
