import { expect, test } from "bun:test";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { fixture, start } from "./support";

const config = `export default {
  app: { scope: "test", name: "analysis" },
  federation: { exposes: { "./value": "./src/index.ts" } },
};`;

test("Rsdoctor is opt-in and writes an offline report outside build output", async () => {
  const project = await fixture(config);
  const reportPath = join(project.root, ".rsdoctor/rsdoctor-report.html");

  try {
    for (const flags of [[], ["--rsdoctor", "false"]]) {
      const regular = await start(project.root, ["build", ...flags]).result();

      expect(regular.code).toBe(0);
      expect(await Bun.file(reportPath).exists()).toBe(false);
    }

    const analyzed = await start(project.root, [
      "build",
      "--rsdoctor",
      "--out-dir",
      "production assets",
    ]).result();

    expect(analyzed, analyzed.err).toMatchObject({ code: 0 });
    expect(await readFile(reportPath, "utf8")).toContain(
      "<title>Rsdoctor</title>",
    );
    expect(analyzed.out).toContain(reportPath);
    expect(
      await Bun.file(
        join(project.root, "production assets/mf-manifest.json"),
      ).exists(),
    ).toBe(true);
    expect(
      await Bun.file(
        join(project.root, "production assets/server/index.js"),
      ).exists(),
    ).toBe(true);
    expect(
      await Bun.file(
        join(project.root, "production assets/rsdoctor-report.html"),
      ).exists(),
    ).toBe(false);
  } finally {
    await project.close();
  }
}, 60000);

test("Rsdoctor appears in build help and is rejected by dev and preview", async () => {
  const project = await fixture(config);

  try {
    const help = await start(project.root, ["build", "--help"]).result();

    expect(help.code).toBe(0);
    expect(help.out).toContain("--rsdoctor");
    expect(
      await Bun.file(
        join(project.root, ".rsdoctor/rsdoctor-report.html"),
      ).exists(),
    ).toBe(false);

    for (const command of ["dev", "preview"]) {
      const result = await start(project.root, [
        command,
        "--rsdoctor",
      ]).result();

      expect(result.code).toBe(2);
      expect(result.err).toContain("rsdoctor");
    }
  } finally {
    await project.close();
  }
});
