import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, start, ready, stop } from "./support";
import { version } from "../../packages/cli/package.json";

test("build, dev and preview report effective routes with one versioned header", async () => {
  const project = await fixture(`export default {
    app: {scope: 'test', name: 'output'}, federation: false,
    basePath: '/shell', dev: { host: '127.0.0.1', port: 19541 }, server: {host: '127.0.0.1', port: 19541},
    backends: [{from: '/api', to: 'http://user:password@backend.example.com/v1?token=fixture-private-token'}]
  };`);
  try {
    const build = await start(project.root, [
      "build",
      "--target",
      "kubernetes",
    ]).result();
    expect(build.code).toBe(0);
    expect(build.out.match(/Micro Chef · v/g)).toHaveLength(1);
    expect(build.out).toContain(`Micro Chef · v${version}`);
    expect(build.out).toContain("kubernetes");
    expect(build.out).toContain("при запуске сборки");
    expect(build.out).toContain("Клиент и сервер собраны");
    expect(build.out).not.toContain("password");
    expect(build.out).not.toContain("fixture-private-token");

    const dev = start(project.root, ["dev"]);
    let devOutput = "";
    try {
      await ready(19541, dev, "/shell");
    } finally {
      devOutput = (await stop(dev)).out;
    }
    expect(devOutput.match(/Micro Chef · v/g)).toHaveLength(1);
    expect(devOutput).toContain("DEV");
    expect(devOutput).toContain("/api/*");
    expect(devOutput).toContain("backend.example.com/v1");
    expect(devOutput).not.toContain("password");

    await writeFile(
      join(project.root, "chef.config.ts"),
      `export default {
      app: {scope: 'test', name: 'output'}, federation: false,
      backends: [{from: '/changed', to: 'http://changed.example.com'}]
    };`,
    );
    const preview = start(project.root, ["preview", "--port", "19542"]);
    let previewOutput = "";
    try {
      await ready(19542, preview, "/shell");
    } finally {
      previewOutput = (await stop(preview)).out;
    }
    expect(previewOutput.match(/Micro Chef · v/g)).toHaveLength(1);
    expect(previewOutput).toContain("PREVIEW");
    expect(previewOutput).toContain("http://127.0.0.1:19542/shell");
    expect(previewOutput).toContain("backend.example.com/v1");
    expect(previewOutput).not.toContain("changed.example.com");
    expect(previewOutput).not.toContain("password");
    expect(previewOutput).not.toContain("\u001b");
  } finally {
    await project.close();
  }
}, 60000);

for (const level of ["silent", "warn", "error"]) {
  test(`${level} suppresses command summaries in build, dev and saved preview`, async () => {
    const project = await fixture(`export default {
      app: {scope: 'test', name: 'quiet'}, federation: false,
      dev: { host:'127.0.0.1', port:19543 }, server: {host:'127.0.0.1', port:19543},
      rsbuild: {configure(config) {config.logLevel = '${level}';}}
    };`);
    try {
      const built = await start(project.root, ["build"]).result();
      expect(built.code).toBe(0);
      expect(built.out).toBe("");
      for (const command of ["dev", "preview"]) {
        const running = start(project.root, [command]);
        let output = "";
        try {
          await ready(19543, running);
        } finally {
          output = (await stop(running)).out;
        }
        expect(output).toBe("");
      }
    } finally {
      await project.close();
    }
  }, 60000);
}
