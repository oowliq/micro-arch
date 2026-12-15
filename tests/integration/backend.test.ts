import { test, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { writeFile, readdir, readFile } from "node:fs/promises";
import { fixture, start, ready, stop } from "./support";

const config = `
export default {
  app: { scope: "test", name: "fixture" }, basePath: "/test/fixture",
  dev: { host: "127.0.0.1", port: 31982 }, server: { host: "127.0.0.1", port: 31982 },
  federation: { exposes: { "./value": "./src/index.ts" } },
};
`;

test("build records the app version, exact commit and nearest reachable Git tag", async () => {
  const project = await fixture(config);
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: project.root, encoding: "utf8" }).trim();
  const commit = () =>
    git("commit", "--allow-empty", "--no-gpg-sign", "-m", "fixture");

  try {
    git("init", "--quiet");
    git("config", "user.name", "Fixture");
    git("config", "user.email", "fixture@example.com");
    commit();
    git("tag", "--no-sign", "v1.0.0");
    commit();
    git("tag", "--no-sign", "v1.1.0");
    commit();
    await Bun.write(
      join(project.root, "public/chef-meta.json"),
      '{"custom":true}',
    );
    await writeFile(
      join(project.root, "package.json"),
      JSON.stringify({
        name: "different-name",
        version: "1.2.0",
        private: true,
      }),
    );

    const build = await start(project.root, [
      "build",
      "--out-dir",
      "release",
      "--mode",
      "staging",
      "--target",
      "kubernetes",
    ]).result();
    expect(build.code, build.err).toBe(0);
    expect(
      await Bun.file(join(project.root, "release/chef-meta.json")).json(),
    ).toEqual({ custom: true });
    expect(
      await Bun.file(join(project.root, "release/__chef/meta.json")).json(),
    ).toEqual({
      name: "@test/fixture",
      version: "1.2.0",
      commitHash: git("rev-parse", "HEAD"),
      gitTag: "v1.1.0",
      mode: "staging",
      target: "kubernetes",
    });
  } finally {
    await project.close();
  }
}, 20000);

test("build produces MF manifest; preview serves existing output and releases port", async () => {
  const f = await fixture(config);

  try {
    const build = await start(f.root, ["build"]).result();

    expect(build.code).toBe(0);
    expect(await Bun.file(join(f.root, "dist/mf-manifest.json")).exists()).toBe(
      true,
    );
    const manifest = await Bun.file(join(f.root, "dist/manifest.json")).json();

    expect(manifest["index.js"]).toMatch(/static\/js\/index\.[\w-]+\.js$/);
    expect(manifest["mf-manifest.json"]).toBe("mf-manifest.json");
    // Windows process.kill terminates the child; it does not emulate console Ctrl+C.
    const signals =
      process.platform === "win32"
        ? (["SIGTERM"] as const)
        : (["SIGINT", "SIGTERM"] as const);

    for (const signal of signals) {
      const p = start(f.root, ["preview"]);

      try {
        await ready(31982, p, "/test/fixture/");
        const response = await fetch(
          "http://127.0.0.1:31982/test/fixture/mf-manifest.json",
          {
            headers: { Origin: "https://untrusted.invalid" },
          },
        );

        expect(response.ok).toBe(true);
        expect(response.headers.get("access-control-allow-origin")).not.toBe(
          "*",
        );
        const servedManifest = await fetch(
          "http://127.0.0.1:31982/test/fixture/manifest.json",
        ).then((response) => response.json());

        expect(servedManifest).toEqual(manifest);
      } finally {
        const stopped = await stop(p, signal);

        expect(stopped.out).toContain("Адрес сервера:");
        expect(stopped.out).not.toContain("Local:");

        if (process.platform !== "win32") {
          expect(stopped.code).toBe(signal === "SIGINT" ? 130 : 143);
        }

        // Rebinding proves termination released the port on every platform.
        const probe = Bun.serve({
          hostname: "127.0.0.1",
          port: 31982,
          fetch: () => new Response("released"),
        });

        probe.stop(true);
      }
    }
  } finally {
    await f.close();
  }
}, 30000);
test("preview never builds missing output and dev refuses occupied port", async () => {
  const f = await fixture(config);

  try {
    expect((await start(f.root, ["preview"]).result()).code).toBe(1);
    expect(await Bun.file(join(f.root, "dist/mf-manifest.json")).exists()).toBe(
      false,
    );
    const occupied = Bun.serve({
      port: 31982,
      hostname: "127.0.0.1",
      fetch: () => new Response("occupied"),
    });

    try {
      const p = await start(f.root, ["dev"]).result();

      expect(p.code).toBe(1);
    } finally {
      occupied.stop(true);
    }

    const p = start(f.root, ["dev"]);

    try {
      await ready(31982, p, "/test/fixture/");
      expect(
        (await fetch("http://127.0.0.1:31982/test/fixture/mf-manifest.json"))
          .ok,
      ).toBe(true);
      const manifest = await fetch(
        "http://127.0.0.1:31982/test/fixture/manifest.json",
      ).then((response) => response.json());

      expect(manifest["index.js"]).toBe("static/js/index.js");
      expect(manifest["mf-manifest.json"]).toBe("mf-manifest.json");
      const metadata = await fetch(
        "http://127.0.0.1:31982/test/fixture/__chef/meta.json",
      );
      expect(await metadata.json()).toEqual({
        name: "@test/fixture",
        version: null,
        commitHash: null,
        gitTag: null,
        mode: "development",
        target: "standalone",
      });
    } finally {
      const stopped = await stop(p);

      if (process.platform !== "win32") {
        expect(stopped.code).toBe(143);
      }
    }
  } finally {
    await f.close();
  }
}, 30000);
test("custom env mode chooses public value without embedding private variables", async () => {
  const f = await fixture(
    `export default {app: { scope: "test", name:'env'},federation:false};`,
    `document.body.textContent=import.meta.env.PUBLIC_MESSAGE;console.log(import.meta.env.SECRET_TOKEN);`,
  );

  try {
    await writeFile(
      join(f.root, ".env"),
      "PUBLIC_MESSAGE=base\nSECRET_TOKEN=private-sentinel-937\n",
    );
    await writeFile(
      join(f.root, ".env.staging"),
      "PUBLIC_MESSAGE=staging-sentinel-937\n",
    );
    const r = await start(f.root, ["build", "--mode", "staging"]).result();

    expect(r.code).toBe(0);
    const dir = join(f.root, "dist/static/js");
    const content = (
      await Promise.all(
        (await readdir(dir)).map((n) => readFile(join(dir, n), "utf8")),
      )
    ).join("");

    expect(content).toContain("staging-sentinel-937");
    expect(content).not.toContain("private-sentinel-937");
  } finally {
    await f.close();
  }
}, 20000);
test("configure cannot remove managed federation plugin", async () => {
  const f = await fixture(
    `export default {app: { scope: "test", name:'x'},rsbuild:{configure(c){c.plugins=[];}}};`,
  );

  try {
    const r = await start(f.root, ["build"]).result();

    expect(r.code).toBe(2);
    expect(r.err).toMatch(/federation|федераци/i);
  } finally {
    await f.close();
  }
});
test("late native hook cannot change explicit CLI port", async () => {
  const f = await fixture(
    `
export default {
  app: { scope: "test", name: "x" },
  federation: false,
  rsbuild: {
    configure(c) {
      c.plugins = [
        {
          name: "late",
          setup(api) {
            api.modifyRsbuildConfig((c) => {
              c.server.port = 31984;
            });
          },
        },
      ];
    },
  },
};
`,
  );

  try {
    const p = start(f.root, ["dev", "--port", "31983"]);

    try {
      const result = await Promise.race([
        p.result(),
        Bun.sleep(2000).then(() => ({ code: -1, err: "still running" })),
      ]);

      expect(result.code).toBe(2);
    } finally {
      if (p.p.exitCode === null) {
        await stop(p);
      }
    }
  } finally {
    await f.close();
  }
}, 10000);

test("duplicate federation plugin and changed root fail before emitting assets", async () => {
  for (const body of [
    'c.plugins.push(c.plugins.find((plugin) => plugin.name === "rsbuild:module-federation-enhanced"))',
    'c.root="/tmp/other-root"',
  ]) {
    const f = await fixture(
      `export default {app: { scope: "test", name:'x'},rsbuild:{configure(c){${body};}}};`,
    );

    try {
      const r = await start(f.root, ["build"]).result();

      expect(r.code).toBe(2);
      expect(await Bun.file(join(f.root, "dist/index.html")).exists()).toBe(
        false,
      );
    } finally {
      await f.close();
    }
  }
});

test("startup hook failure closes partially started dev server", async () => {
  const f = await fixture(
    `
export default {
  app: { scope: "test", name: "broken" },
  dev: { host: "127.0.0.1", port: 31985 }, server: { host: "127.0.0.1", port: 31985 },
  federation: false,
  rsbuild: {
    configure(c) {
      c.plugins = [
        {
          name: "broken",
          setup(api) {
            api.onAfterStartDevServer(() => {
              throw new Error("startup failed");
            });
          },
        },
      ];
    },
  },
};
`,
  );
  const p = start(f.root, ["dev"]);

  try {
    const result = await Promise.race([
      p.result(),
      Bun.sleep(2000).then(() => ({ code: -1 })),
    ]);

    expect(result.code).toBe(1);
    const probe = Bun.serve({
      port: 31985,
      hostname: "127.0.0.1",
      fetch: () => new Response("ok"),
    });

    probe.stop(true);
  } finally {
    if (p.p.exitCode === null) {
      await stop(p);
    }

    await f.close();
  }
}, 10000);

test("output symlink cannot redirect cleaning outside the project", async () => {
  const { mkdtemp, symlink, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const f = await fixture(
    `export default {app: { scope: "test", name:'safe'},federation:false,output:{dir:'linked'}};`,
  );
  const outside = await mkdtemp(join(tmpdir(), "chef-neighbor-"));

  try {
    await writeFile(join(outside, "keep.txt"), "keep");
    await symlink(
      outside,
      join(f.root, "linked"),
      process.platform === "win32" ? "junction" : "dir",
    );
    const r = await start(f.root, ["build"]).result();

    expect(r.code).toBe(2);
    expect(await Bun.file(join(outside, "keep.txt")).text()).toBe("keep");
  } finally {
    await f.close();
    await rm(outside, { recursive: true, force: true });
  }
});
test("late native hook cannot remove federation before compilation", async () => {
  const f = await fixture(
    `
export default {
  app: { scope: "test", name: "x" },
  federation: { exposes: { "./x": "./src/index.ts" } },
  rsbuild: {
    configure(c) {
      c.plugins.push({
        name: "late",
        setup(api) {
          api.onBeforeCreateCompiler(({ bundlerConfigs }) => {
            for (const cfg of bundlerConfigs)
              cfg.plugins = cfg.plugins.filter(
                (p) => !p?.name?.includes("Federation"),
              );
          });
        },
      });
    },
  },
};
`,
  );

  try {
    const r = await start(f.root, ["build"]).result();

    expect(r.code).toBe(2);
    expect(r.err).toMatch(/federation|федераци/i);
  } finally {
    await f.close();
  }
});

test("Chef contributor cannot silently remove managed federation", async () => {
  const backendUrl = new URL(
    "../../packages/plugin-rsbuild/dist/index.js",
    import.meta.url,
  ).href;
  const f = await fixture(
    `
import { rsbuildConfigPoint } from ${JSON.stringify(backendUrl)};
export default {
  app: { scope: "test", name: "x" },
  federation: { exposes: { "./x": "./src/index.ts" } },
  plugins: [
    {
      id: "strip",
      apiVersion: 1,
      setup(api) {
        api.extensions.contribute(rsbuildConfigPoint, (c) => ({
          ...c,
          plugins: [],
        }));
      },
    },
  ],
};
`,
  );

  try {
    const r = await start(f.root, ["build"]).result();

    expect(r.code).toBe(2);
    expect(r.err).toMatch(/federation|федераци/i);
  } finally {
    await f.close();
  }
});
test("configure cannot redirect output outside project even without CLI override", async () => {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const outside = await mkdtemp(join(tmpdir(), "chef-output-"));
  const f = await fixture(
    `
export default {
  app: { scope: "test", name: "x" },
  federation: false,
  rsbuild: {
    configure(c) {
      c.output.distPath = { root: ${JSON.stringify(outside)} };
    },
  },
};
`,
  );

  try {
    await writeFile(join(outside, "keep"), "keep");
    const r = await start(f.root, ["build"]).result();

    expect(r.code).toBe(2);
    expect(await Bun.file(join(outside, "keep")).text()).toBe("keep");
  } finally {
    await f.close();
    await rm(outside, { recursive: true, force: true });
  }
});

test("build logs use Russian statuses, file summary and preserve compiler diagnostics", async () => {
  const project = await fixture(
    'export default { app: { scope: "test", name: "logging" }, federation: false };',
  );

  try {
    const success = await start(project.root, ["build"]).result();

    expect(success.code).toBe(0);
    expect(success.out).toContain("INFO @test/logging › Сборка началась");
    expect(success.out).not.toContain("micro-chef /");
    expect(success.out).not.toContain("/ Rsbuild ›");
    expect(success.out).toContain("Сборка завершена");
    expect(success.out).toContain("Файлы сборки");
    expect(success.out).not.toContain("build started");
    expect(success.out).not.toContain("\u001b");
    await writeFile(
      join(project.root, "src/index.ts"),
      'const text = "10s "; export const broken = ;',
    );
    const failure = await start(project.root, ["build"]).result();

    expect(failure.code).toBe(1);
    expect(failure.err).toContain("ERROR");
    expect(failure.err).toContain("index.ts");
    expect(failure.err).toContain("broken");
    expect(failure.err).toContain("10s ");
    expect(failure.err).not.toContain("10 с");
  } finally {
    await project.close();
  }
});

test("Rsbuild silent level also suppresses the custom file summary", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: 'silent' }, federation: false,
    rsbuild: { configure(config) { config.logLevel = 'silent'; } },
  };`);

  try {
    const result = await start(project.root, ["build"]).result();

    expect(result.code).toBe(0);
    expect(result.out).toBe("");
    expect(result.err).toBe("");
  } finally {
    await project.close();
  }
});

test("file summary aligns Unicode names and truncates long names without losing sizes", async () => {
  const project = await fixture(`export default {
    app: { scope: "test", name: "table" }, federation: false,
    rsbuild: {
      configure(config) {
        config.source.entry = {
          aa: "./src/index.ts",
          "界": "./src/index.ts",
          ["long".repeat(30)]: "./src/index.ts",
        };
        config.output.filename = { js: "[name].js" };
      },
    },
  };`);

  try {
    const result = await start(project.root, ["build"]).result();

    expect(result.code).toBe(0);
    expect(result.out).not.toContain("\u001b");
    expect(result.out).toContain("Всего:");
    const rows = result.out
      .split("\n")
      .filter((line) => /static\/js\/(aa|界|long)/.test(line));

    expect(rows).toHaveLength(3);
    expect(rows.every((line) => /\d+\.\d{2} КБ$/.test(line))).toBe(true);
    const widths = rows.map((line) => Bun.stringWidth(line));

    expect(new Set(widths).size).toBe(1);
    expect(result.out).not.toContain("long".repeat(30));
    expect(rows.some((line) => line.includes("…"))).toBe(true);
  } finally {
    await project.close();
  }
}, 30000);
