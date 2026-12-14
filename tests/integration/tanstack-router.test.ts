import { expect, test } from "bun:test";
import { mkdir, readFile, readdir, symlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, ready, start, stop } from "./support";

const pluginEntry = pathToFileURL(
  resolve("packages/plugin-tanstack-router/dist/index.js"),
).href;
const dependencies = {
  "@tanstack/react-router": resolve(
    "packages/plugin-tanstack-router/node_modules/@tanstack/react-router",
  ),
  react: resolve("examples/host/node_modules/react"),
  "react-dom": resolve("examples/host/node_modules/react-dom"),
};

async function routerFixture(options = "{}") {
  const project = await fixture(
    `
    import { createTanStackRouterPlugin } from ${JSON.stringify(pluginEntry)};
    export default {
      app: { scope: "test", name: "router" },
      federation: false,
      dev: { host: "127.0.0.1", port: 32179 },
      plugins: [createTanStackRouterPlugin(${options})],
    };
  `,
    `
    import { createRouter } from '@tanstack/react-router';
    import { routeTree } from './routeTree.gen';
    const router = createRouter({ routeTree });
    document.body.textContent = router.routeTree.id;
  `,
  );
  await mkdir(join(project.root, "node_modules/@tanstack"), {
    recursive: true,
  });
  for (const [name, directory] of Object.entries(dependencies)) {
    await symlink(
      directory,
      join(project.root, "node_modules", name),
      process.platform === "win32" ? "junction" : "dir",
    );
  }
  await writeFile(
    join(project.root, "package.json"),
    JSON.stringify({
      dependencies: { "@tanstack/react-router": "1.171.0" },
    }),
  );
  await mkdir(join(project.root, "src/pages"));
  await writeFile(
    join(project.root, "tsr.config.json"),
    JSON.stringify({
      routesDirectory: "./src/pages",
      generatedRouteTree: "./src/unused.gen.ts",
    }),
  );
  await writeFile(
    join(project.root, "src/pages/__root.tsx"),
    `
    import { createRootRoute, Outlet } from '@tanstack/react-router';
    export const Route = createRootRoute({ component: () => <Outlet /> });
  `,
  );
  await writeFile(
    join(project.root, "src/pages/index.tsx"),
    `
    import { createFileRoute } from '@tanstack/react-router';
    export const Route = createFileRoute('/')({ component: () => <p>router-page-content</p> });
  `,
  );
  return project;
}

test("build generates routes from project config outside cwd and splits route components", async () => {
  const project = await routerFixture(
    '{ generatedRouteTree: "./src/routeTree.gen.ts" }',
  );
  try {
    const build = await start(process.cwd(), [
      "build",
      "--root",
      project.root,
    ]).result();
    expect(build.code, build.err + build.out).toBe(0);
    const tree = await readFile(
      join(project.root, "src/routeTree.gen.ts"),
      "utf8",
    );
    expect(tree).toContain("./pages/index");
    expect(
      await Bun.file(join(project.root, "src/unused.gen.ts")).exists(),
    ).toBe(false);
    const directory = join(project.root, "dist/static/js");
    const chunks = await Promise.all(
      (await readdir(directory, { recursive: true }))
        .filter((name) => name.endsWith(".js") && !name.startsWith("index."))
        .map((name) => readFile(join(directory, name), "utf8")),
    );
    expect(chunks.some((chunk) => chunk.includes("router-page-content"))).toBe(
      true,
    );
  } finally {
    await project.close();
  }
}, 45000);

test("dev generates the route tree and adds new routes while watching", async () => {
  const project = await routerFixture(
    '{ generatedRouteTree: "./src/routeTree.gen.ts" }',
  );
  const development = start(process.cwd(), ["dev", "--root", project.root]);
  try {
    await ready(32179, development);
    expect(
      await Bun.file(join(project.root, "src/routeTree.gen.ts")).exists(),
    ).toBe(true);
    await writeFile(
      join(project.root, "src/pages/about.tsx"),
      `
      import { createFileRoute } from '@tanstack/react-router';
      export const Route = createFileRoute('/about')({ component: () => <p>About</p> });
    `,
    );
    const deadline = Date.now() + 10000;
    let tree = "";
    while (Date.now() < deadline) {
      tree = await readFile(join(project.root, "src/routeTree.gen.ts"), "utf8");
      if (tree.includes("./pages/about")) {
        break;
      }
      await Bun.sleep(100);
    }
    expect(tree).toContain("./pages/about");
  } finally {
    await stop(development);
    await project.close();
  }
}, 45000);

test("help skips invalid router config and build reports it", async () => {
  const project = await routerFixture();
  try {
    await writeFile(join(project.root, "tsr.config.json"), "invalid");
    const help = await start(project.root, ["--help"]).result();
    expect(help.code, help.err).toBe(0);
    const build = await start(project.root, ["build"]).result();
    expect(build.code).not.toBe(0);
    expect(build.err).toContain(
      "некорректные настройки плагина или tsr.config.json",
    );
  } finally {
    await project.close();
  }
}, 45000);

test("JSON config can disable splitting and generate a JavaScript route tree", async () => {
  const project = await routerFixture();
  try {
    await writeFile(
      join(project.root, "tsr.config.json"),
      JSON.stringify({
        routesDirectory: "./src/pages",
        generatedRouteTree: "./src/routeTree.gen.ts",
        disableTypes: true,
        autoCodeSplitting: false,
      }),
    );
    const build = await start(project.root, ["build"]).result();
    expect(build.code, build.err + build.out).toBe(0);
    expect(
      await Bun.file(join(project.root, "src/routeTree.gen.js")).exists(),
    ).toBe(true);
    expect(
      await Bun.file(join(project.root, "src/routeTree.gen.ts")).exists(),
    ).toBe(false);
    const directory = join(project.root, "dist/static/js");
    const entry = (await readdir(directory)).find(
      (name) => name.startsWith("index.") && name.endsWith(".js"),
    );
    expect(entry).toBeDefined();
    expect(await readFile(join(directory, entry ?? ""), "utf8")).toContain(
      "router-page-content",
    );
  } finally {
    await project.close();
  }
}, 45000);
