import { expect, test } from "bun:test";
import { cp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

test("runtime env stays outside build and changes across dev, preview and relocated standalone", async () => {
  const project = await fixture(`export default {
    app: { scope: "demo", name: "config" }, federation: false, basePath: "/demo-config",
    runtimeConfig: { apiUrl: "CHEF_TEST_RUNTIME_API", empty: "CHEF_TEST_RUNTIME_EMPTY_VALUE" },
    security: { csp: true }, dev: { host: "127.0.0.1", port: 32521 }, server: { host: "127.0.0.1", port: 32521 }
  };`);
  const endpoint = "/demo-config/";
  async function checkAssets(value: string) {
    const html = await (
      await fetch(`http://127.0.0.1:32521${endpoint}`)
    ).text();
    const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)];
    expect(scripts.length).toBeGreaterThan(0);
    let configured = false;
    for (const [, path] of scripts) {
      const response = await fetch(new URL(path, "http://127.0.0.1:32521"));
      const script = await response.text();
      const literals = [
        ...script.matchAll(/JSON\.parse\(("(?:[^"\\]|\\.)*")\)/g),
      ];
      if (literals.length > 0) {
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(response.headers.get("content-security-policy")).toBeTruthy();
        const configs = literals.map((match) =>
          JSON.parse(JSON.parse(match[1])),
        );
        expect(configs).toContainEqual({ apiUrl: value, empty: "" });
        configured = true;
      }
    }
    expect(configured).toBe(true);
    expect(
      (
        await fetch(`http://127.0.0.1:32521${endpoint}chef-runtime.json`)
      ).headers.get("content-type"),
    ).not.toContain("application/json");
  }
  try {
    const built = await start(project.root, ["build"], {
      CHEF_TEST_RUNTIME_API: "build-value-must-not-leak",
      CHEF_TEST_RUNTIME_UNLISTED: "private-value-must-not-leak",
    }).result();
    expect(built.code, built.err).toBe(0);
    const directory = join(project.root, "dist");
    for (const entry of await readdir(directory, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (entry.isFile()) {
        const contents = await readFile(
          join(entry.parentPath, entry.name),
          "utf8",
        );
        expect(contents).not.toContain("build-value-must-not-leak");
        expect(contents).not.toContain("private-value-must-not-leak");
      }
    }
    for (const mode of ["dev", "preview"] as const) {
      const running = start(project.root, [mode], {
        CHEF_TEST_RUNTIME_API: `${mode}:雪</script>`,
        CHEF_TEST_RUNTIME_EMPTY_VALUE: "",
      });
      try {
        await ready(32521, running, endpoint);
        await checkAssets(`${mode}:雪</script>`);
      } finally {
        await stop(running);
      }
    }
    const relocated = join(project.root, "relocated");
    await cp(directory, relocated, { recursive: true });
    await rm(join(project.root, "chef.config.ts"));
    await rm(join(project.root, "src"), { recursive: true });
    const child = Bun.spawn(
      [process.execPath, "--no-env-file", join(relocated, "server/index.js")],
      {
        cwd: relocated,
        env: {
          ...process.env,
          CHEF_TEST_RUNTIME_API: "standalone",
          CHEF_TEST_RUNTIME_EMPTY_VALUE: "",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const out = new Response(child.stdout).text();
    const err = new Response(child.stderr).text();
    const running = {
      p: child,
      result: async () => ({
        code: await child.exited,
        out: await out,
        err: await err,
      }),
    };
    try {
      await ready(32521, running, endpoint);
      await checkAssets("standalone");
    } finally {
      await stop(running);
    }
  } finally {
    await project.close();
  }
}, 45000);

test("runtime config rejects build-time SRI before producing an incompatible deployment", async () => {
  const project = await fixture(
    `export default { app: { scope: 'demo', name: 'sri' }, federation: false, runtimeConfig: {}, rsbuild: { configure(config) { config.security = { sri: { enable: true } }; } } };`,
  );
  try {
    const built = await start(project.root, ["build"]).result();
    expect(built.code).toBe(2);
    expect(built.err).toContain("SRI");
  } finally {
    await project.close();
  }
});

for (const [label, configure, diagnostic] of [
  [
    "inline runtime",
    "config.output.assetPrefix = '/'; config.output.inlineScripts = true;",
    "inlineScripts",
  ],
  [
    "environment SRI",
    "config.environments = { web: { security: { sri: { enable: true } } } };",
    "SRI",
  ],
  ["slot collision", "", "неоднозначный"],
] as const) {
  test(`runtime build rejects ${label} before serving broken JS`, async () => {
    const project = await fixture(
      `export default { app: { scope: 'demo', name: 'review' }, federation: false, runtimeConfig: {}, rsbuild: { configure(config) { ${configure} } } };`,
      label === "slot collision"
        ? 'document.body.textContent = "__CHEF_RUNTIME_CONFIG_V1__";'
        : 'document.body.textContent = "ready";',
    );
    try {
      const built = await start(project.root, ["build"]).result();
      expect(built.code, built.err).not.toBe(0);
      expect(built.err).toContain(diagnostic);
    } finally {
      await project.close();
    }
  });
}

test("runtime records custom JS extensions and prepares every entry", async () => {
  const project = await fixture(
    `export default { app: { scope: 'demo', name: 'extensions' }, federation: false, runtimeConfig: {}, dev: { host: '127.0.0.1', port: 32525 }, server: { host: '127.0.0.1', port: 32525 }, rsbuild: { configure(config) { config.source.entry = { first: './src/index.ts', second: './src/index.ts' }; config.tools.rspack.output.filename = '[name].cjs'; } } };`,
  );
  let running: ReturnType<typeof start> | undefined;
  try {
    const built = await start(project.root, ["build"]).result();
    expect(built.code, built.err).toBe(0);
    running = start(project.root, ["preview"]);
    await ready(32525, running, "/first.cjs");
    for (const name of ["first", "second"]) {
      const response = await fetch(`http://127.0.0.1:32525/${name}.cjs`);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).not.toContain("__CHEF_RUNTIME_CONFIG_V1__");
    }
  } finally {
    if (running) {
      await stop(running);
    }
    await project.close();
  }
});
