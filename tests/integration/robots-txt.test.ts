import { expect, test } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, ready, start, startBun, stop } from "./support";

const pluginEntry = pathToFileURL(
  resolve("packages/plugin-robots-txt/dist/index.js"),
).href;
const rules = "User-agent: *\nDisallow: /";
const port = 32232;
const config = `
  import { createRobotsTxtPlugin } from ${JSON.stringify(pluginEntry)};
  const address = { host: "127.0.0.1", port: ${port} };
  export default {
    app: { scope: "test", name: "robots" },
    federation: false,
    basePath: "/app",
    dev: address,
    server: address,
    plugins: [createRobotsTxtPlugin()],
  };`;

async function expectRobotsTxt(
  server: ReturnType<typeof start>,
  expected: string,
) {
  try {
    await ready(port, server, "/app/");
    const response = await fetch(`http://127.0.0.1:${port}/app/robots.txt`);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(expected);
  } finally {
    await stop(server);
  }
}

test("preview and standalone serve robots.txt from a custom output directory", async () => {
  const project = await fixture(config);
  const output = ["--out-dir", "release"];

  try {
    const build = await start(project.root, ["build", ...output]).result();
    expect(build.code, build.err).toBe(0);
    expect(
      await readFile(join(project.root, "release/robots.txt"), "utf8"),
    ).toBe(rules);

    await expectRobotsTxt(start(project.root, ["preview", ...output]), rules);
    await expectRobotsTxt(
      startBun(project.root, ["release/server/index.js"], {}),
      rules,
    );
  } finally {
    await project.close();
  }
}, 30000);

test("dev serves the original public file while build replaces only its output copy", async () => {
  const project = await fixture(config);
  const source = join(project.root, "public/robots.txt");
  const original = "User-agent: *\nAllow: /";

  try {
    await mkdir(join(project.root, "public"));
    await writeFile(source, original);
    await expectRobotsTxt(start(project.root, ["dev"]), original);

    const build = await start(project.root, ["build"]).result();
    expect(build.code, build.err).toBe(0);
    expect(await readFile(join(project.root, "dist/robots.txt"), "utf8")).toBe(
      rules,
    );
    expect(await readFile(source, "utf8")).toBe(original);
  } finally {
    await project.close();
  }
}, 30000);
