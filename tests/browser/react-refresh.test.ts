import { test, expect } from "bun:test";
import { chromium } from "playwright";
import { cp, readFile, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fixture, ready, start, stop } from "../integration/support";

test("React Fast Refresh preserves state through Elysia", async () => {
  const example = resolve("examples/remote");
  const config = (
    await readFile(join(example, "arch.config.ts"), "utf8")
  ).replace("port: 3001", "port: 31994");
  const project = await fixture(config);
  let serverProcess: ReturnType<typeof start> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await cp(join(example, "src"), join(project.root, "src"), {
      recursive: true,
    });
    await cp(join(example, "package.json"), join(project.root, "package.json"));
    await symlink(
      join(example, "node_modules"),
      join(project.root, "node_modules"),
      process.platform === "win32" ? "junction" : "dir",
    );
    serverProcess = start(project.root, ["dev"]);
    await ready(31994, serverProcess, "/admin/remote/");
    browser = await chromium.launch();
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("http://127.0.0.1:31994/admin/remote/");
    await page.getByTestId("remote-counter").click();
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="remote-counter"]')
          ?.textContent === "Счётчик: 1",
    );
    await page.evaluate(() => {
      document.documentElement.dataset.persistent = "same-document";
    });
    const sourcePath = join(project.root, "src/Counter.tsx");
    const source = await readFile(sourcePath, "utf8");
    await writeFile(
      sourcePath,
      source.replace("Привет из React remote", "React обновлён"),
    );
    await page.waitForFunction(
      () =>
        document.querySelector('[data-testid="remote-loaded"]')?.textContent ===
        "React обновлён",
      null,
      { timeout: 15000 },
    );
    expect(await page.getByTestId("remote-counter").textContent()).toBe(
      "Счётчик: 1",
    );
    expect(
      await page.evaluate(() => document.documentElement.dataset.persistent),
    ).toBe("same-document");
    expect(errors).toEqual([]);
  } finally {
    await browser?.close();
    if (serverProcess) {
      await stop(serverProcess);
    }
    await project.close();
  }
}, 30000);
