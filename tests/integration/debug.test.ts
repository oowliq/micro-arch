import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, start } from "./support";

const config = `
  const secret = "private-sentinel";
  export default {
    app: { scope: "test", name: "trace" },
    preset: {
      backends: [{from: "/api", to: "http://example.test"}],
      configTransformers: [function mutate(config) {
        config.backends[0].to = secret;
        config.attributes = {[secret]: secret};
        config.server.options = {[secret]: secret};
        return config;
      }],
    },
    configTransformers: [
      function replace(config) {
        return {...config, attributes: {[secret]: "changed"}, backends: [],
          federation: {remotes: [{name:"@demo/catalog"}]}};
      },
      function remote(config) {
        config.federation.remotes[0].entry = "/manifest.json?" + secret;
        return config;
      },
      function unchanged(config) {return {...config}}
    ],
    plugins: [{
      id: "test:hooks", apiVersion: 1,
      setup(api) {
        api.hooks.register("beforeCommand", () => {});
        api.extensions.contribute({id: "chef:types:env"}, () => {});
        api.hooks.register("afterCommand", () => {});
      }
    }]
  };`;

test("debug traces transformer paths and the actual lifecycle without disclosing keys or values", async () => {
  const project = await fixture(config);
  try {
    const args = ["types", "--exclude", "mf"];
    const quiet = await start(project.root, args).result();
    expect(quiet.code, quiet.err).toBe(0);
    expect(quiet.out).toBe("");
    for (const NODE_ENV of ["development", "production"]) {
      const result = await start(project.root, [...args, "--debug"], {
        NODE_ENV,
      }).result();
      expect(result.code, result.err).toBe(0);
      expect(result.out + result.err).not.toContain("private-sentinel");
      expect(result.out).toMatch(/mutate.*пресет 1.*backends\[0\]\.to/);
      expect(result.out).toContain("server.options");
      expect(result.out).toMatch(/replace.*проект.*attributes/);
      expect(result.out).toContain("backends[0]");
      expect(result.out).toContain("federation.remotes[0].entry");
      expect(result.out).toMatch(/unchanged.*без изменений/);
      expect(result.out).toMatch(
        /setup.*test:hooks.*beforeCommand.*test:hooks.*chef:types:env.*test:hooks.*afterCommand.*test:hooks.*Освобождение ресурсов/s,
      );
      expect(result.out).toMatch(/chef:types:openapi.*нет обработчиков/);
      expect(result.out).toMatch(/chef:types:mf.*--exclude/);
      if (NODE_ENV === "production") {
        const events = result.out
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line));
        expect(events.every((event) => event["log.level"] === "debug")).toBe(
          true,
        );
        expect(events.some((event) => event["event.duration"] >= 0)).toBe(true);
      }
    }
  } finally {
    await project.close();
  }
});

test("validation and plugin failures identify the failing stage without --debug", async () => {
  for (const [source, code, expected] of [
    [
      `configTransformers: [c => c, function broken(c) { return {...c, basePath: 42}; }]`,
      2,
      /broken.*2 из 2/,
    ],
    [
      `plugins: [{id:"test:failure", apiVersion:1, setup(api) {
       api.hooks.register("beforeCommand", () => { throw Error("private-sentinel") });
     }}]`,
      1,
      /beforeCommand.*test:failure/,
    ],
  ] as const) {
    const project = await fixture(
      `export default {app:{scope:"test",name:"trace"}, ${source}}`,
    );
    try {
      const result = await start(project.root, [
        "types",
        "--mode",
        "test",
        "--target",
        "kubernetes",
      ]).result();
      expect(result.code).toBe(code);
      expect(result.err).toMatch(expected);
      expect(result.err).toContain("kubernetes");
      expect(result.err).not.toContain("private-sentinel");
    } finally {
      await project.close();
    }
  }
});

test("debug distinguishes registration, skipped contributions and build stages", async () => {
  const plugin = (name: string) =>
    JSON.stringify(
      pathToFileURL(resolve("packages", `plugin-${name}`, "dist/index.js"))
        .href,
    );
  const project = await fixture(`
    import {createTailwindPlugin} from ${plugin("tailwind")};
    import {createTanStackRouterPlugin} from ${plugin("tanstack-router")};
    export default {app: {scope:"test", name:"trace"}, federation:false,
      plugins:[createTailwindPlugin(), createTanStackRouterPlugin()],
      rsbuild:{configure() {}}
    };`);
  try {
    const result = await start(project.root, ["build", "--debug"]).result();
    expect(result.code, result.err).toBe(0);
    expect(result.out).toMatch(/chef:federation.*federation: false/);
    expect(result.out).toMatch(/chef:tailwind.*tailwind\.config/);
    expect(result.out).toMatch(/chef:tanstack-router.*@tanstack\/react-router/);
    expect(result.out).toMatch(
      /rsbuild\.configure.*Сборка клиента.*Сборка сервера/s,
    );
  } finally {
    await project.close();
  }
}, 30000);

test("error hooks see the original failure while diagnostics keep both hook owners and hide causes", async () => {
  const project = await fixture(`
    const failure = new Error("private-sentinel");
    export default {
      app: {scope:"test", name:"hooks"}, preset:{},
      plugins: [
        {id:"test:primary", apiVersion:1, setup(api) {
          api.hooks.register("afterCommand", (ctx) => {
            ctx.onDispose(() => ctx.logger.info("cleanup complete"));
            throw failure;
          });
        }},
        {id:"test:secondary", apiVersion:1, setup(api) {
          api.hooks.register("onCommandError", (ctx, error) => {
            if (error === failure) ctx.logger.info("original failure received");
            throw Error("private-sentinel");
          });
        }}
      ]
    };
  `);
  try {
    const result = await start(project.root, ["types", "--debug"], {
      NODE_ENV: "production",
    }).result();
    expect(result.code).toBe(1);
    expect(result.out).toContain("original failure received");
    expect(result.out).toContain("cleanup complete");
    expect(result.err).toMatch(/afterCommand.*test:primary/);
    expect(result.err).toMatch(/onCommandError.*test:secondary/);
    expect(result.out + result.err).not.toContain("private-sentinel");
  } finally {
    await project.close();
  }
});
