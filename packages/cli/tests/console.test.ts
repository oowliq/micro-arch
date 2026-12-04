import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCli } from "../src/application/run";
import { createChefLogger } from "@micro-chef/core";

for (const failing of [false, true]) {
  test(`CLI captures config, command and cleanup output and restores console, failure=${failing}`, async () => {
    const root = await mkdtemp(join(tmpdir(), "chef-console-"));
    const output: string[] = [];
    const original = console.log;
    try {
      await writeFile(
        join(root, "chef.config.ts"),
        'console.log("config output", 1); export default {};',
      );
      const code = await runCli(["inspect", "--root", root], {
        version: "test",
        prepare: async () => ({}),
        resolve: () => ({ app: { scope: "test", name: "console" } }),
        logger: createChefLogger({
          color: false,
          stdout: (line) => output.push(line),
          stderr: (line) => output.push(line),
        }),
        plugins: () => [
          {
            id: "console-test",
            apiVersion: 1,
            setup(api) {
              api.commands.register({
                name: "inspect",
                description: "inspect",
                options: {},
                load: async () => ({
                  async run(context) {
                    context.onDispose(() => {
                      console.warn("cleanup output");
                    });
                    console.log("command output", 2);
                    if (failing) {
                      throw new Error("fixture failure");
                    }
                  },
                }),
              });
            },
          },
        ],
      });
      expect(code).toBe(failing ? 1 : 0);
      expect(output.join("")).toContain("config output 1");
      expect(output.join("")).toContain(
        "INFO @test/console › command output 2",
      );
      expect(output.join("")).toContain("WARN @test/console › cleanup output");
      expect(console.log).toBe(original);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
