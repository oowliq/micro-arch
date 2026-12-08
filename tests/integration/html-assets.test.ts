import { test, expect } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, start } from "./support";

test("HTML assets honor native base and explicit CDN or HTML overrides", async () => {
  for (const [configure, expected, base] of [
    ['config.server.base = "/native";', "/native/static/js/", "/native"],
    [
      'config.output.assetPrefix = "https://cdn.example.test/assets/";',
      "https://cdn.example.test/assets/static/js/",
      "",
    ],
    [
      'config.tools.htmlPlugin = (options) => { options.publicPath = "/html-assets/"; };',
      "/html-assets/static/js/",
      "",
    ],
  ]) {
    const project = await fixture(
      `export default {app:{scope:"test",name:"assets"},federation:false,rsbuild:{configure(config){${configure}}}};`,
    );

    try {
      const result = await start(project.root, ["build"]).result();

      expect(result.code, result.err).toBe(0);
      const html = await readFile(
        join(project.root, "dist/index.html"),
        "utf8",
      );

      expect(html).toContain(`src="${expected}`);
      expect(html).toContain(`src="${base}/__chef/main-mfe-base-path.js"`);
      expect(html).toContain(`data-chef-main-mfe-base-path="${base || "/"}"`);
      expect(
        await readFile(
          join(project.root, "dist/__chef/main-mfe-base-path.js"),
          "utf8",
        ),
      ).toContain("window.__MAIN_MFE_BASE_PATH");
    } finally {
      await project.close();
    }
  }
}, 15000);
