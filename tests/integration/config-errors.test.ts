import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, start } from "./support";

const fail = `
  function fail() {
    throw new Error(process.env.TEST_PRIVATE, {
      cause: new Error("nested-private-sentinel"),
    });
  }
`;

const configPrelude = `
  ${fail}
  const app = { scope: "test", name: "diagnostics" };
`;

for (const [phase, config, diagnostic] of [
  ["env", "export default { app };", "chef.env.ts"],
  ["import", "fail();", "chef.config.ts"],
  ["factory", "export default fail;", "chef.config.ts"],
  [
    "transformer",
    "export default { app, configTransformers: [fail] };",
    "преобразования конфигурации",
  ],
  [
    "setup",
    'export default { app, plugins: [{ id: "test:setup", apiVersion: 1, setup: fail }] };',
    "test:setup",
  ],
  [
    "configure",
    "export default { app, federation: false, rsbuild: { configure: fail } };",
    "rsbuild.configure",
  ],
  [
    "hook",
    `export default { app, plugins: [{
      id: "test:hook", apiVersion: 1,
      setup(api) { api.hooks.register("beforeCommand", fail); }
    }] };`,
    "test:hook",
  ],
  [
    "contributor",
    `export default { app, plugins: [{
    id: "test:contributor", apiVersion: 1,
    setup(api) { api.extensions.contribute({ id: "chef:server:provider" }, fail); }
  }] };`,
    "test:contributor",
  ],
] as const) {
  test(`CLI keeps ${phase} error details private in text and JSON logs`, async () => {
    const project = await fixture(configPrelude + config);
    try {
      if (phase === "env") {
        await writeFile(
          join(project.root, "chef.env.ts"),
          `${fail} export default fail;`,
        );
      }
      for (const NODE_ENV of ["development", "production"]) {
        for (const args of [["build"], ["build", "--debug"]]) {
          const result = await start(project.root, args, {
            NODE_ENV,
            TEST_PRIVATE: "private-message-sentinel",
          }).result();
          expect(result.code).toBe(
            ["contributor", "configure", "hook"].includes(phase) ? 1 : 2,
          );
          expect(result.err).toContain(diagnostic);
          const output = result.err + result.out;
          expect(output).not.toContain("private-message-sentinel");
          expect(output).not.toContain("nested-private-sentinel");
        }
      }
    } finally {
      await project.close();
    }
  });
}
