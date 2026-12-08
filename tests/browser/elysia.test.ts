import { test, expect } from "bun:test";
import { chromium } from "playwright";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { fixture, start, ready, stop } from "../integration/support";

test("Elysia forwards Rsbuild HMR without reloading the document", async () => {
  const source = (message: string) =>
    `document.body.textContent = ${JSON.stringify(message)}; if (import.meta.webpackHot) { import.meta.webpackHot.accept(); }`;
  const project = await fixture(
    `export default {app:{scope:'test',name:'hmr'},dev: { host:'127.0.0.1',port:31966 }, server:{host:'127.0.0.1',port:31966},federation:false};`,
    source("before"),
  );
  const process = start(project.root, ["dev"]);
  const browser = await chromium.launch();

  try {
    await ready(31966, process, "/");
    const page = await browser.newPage();
    const socket = page.waitForEvent("websocket");

    await page.goto("http://127.0.0.1:31966/");
    const websocket = await socket;

    expect(websocket.url()).toContain(":31966/");
    await page.waitForFunction(() => document.body.textContent === "before");
    await page.evaluate(() => {
      document.documentElement.dataset.persistent = "same-document";
    });
    await writeFile(join(project.root, "src/index.ts"), source("after"));
    await page.waitForFunction(
      () => document.body.textContent === "after",
      null,
      { timeout: 15000 },
    );
    expect(
      await page.evaluate(() => document.documentElement.dataset.persistent),
    ).toBe("same-document");
  } finally {
    await browser.close();
    await stop(process);
    await project.close();
  }
}, 30000);
