import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fixture, start } from "./support";

test("target reaches env, config factory and transformers independently of mode", async () => {
  const project = await fixture(`
    export default (context) => {
      const factoryTarget = context.target;
      return {
        app: {scope:'test',name:'target'},
        configTransformers: [async (config, context) => {
          await Bun.write(context.root + '/context.json', JSON.stringify({
            target: context.target, factoryTarget, mode: context.mode, command: context.command,
            envTarget: process.env.CHEF_TEST_TARGET, envMode: process.env.CHEF_TEST_MODE,
            modeValue: process.env.CHEF_TEST_MODE_VALUE
          }));
          return config;
        }]
      };
    };
  `);
  try {
    await writeFile(
      join(project.root, "chef.env.ts"),
      `export default async ({target, mode}) => ({CHEF_TEST_TARGET:target, CHEF_TEST_MODE:mode});`,
    );
    await writeFile(
      join(project.root, ".env.staging"),
      "CHEF_TEST_MODE_VALUE=from-staging\n",
    );
    for (const [command, options, target] of [
      ["build", [], "standalone"],
      ["build", ["--target=standalone"], "standalone"],
      ["build", ["--target", "kubernetes"], "kubernetes"],
      ["dev", ["--target", "kubernetes"], "kubernetes"],
      ["preview", ["--target", "kubernetes"], "kubernetes"],
      ["types", ["--target", "kubernetes"], "kubernetes"],
      ["help", ["--project", "--target", "kubernetes"], "kubernetes"],
    ] as const) {
      const result = await start(project.root, [
        command,
        "--help",
        "--mode",
        "staging",
        ...options,
      ]).result();
      expect(result.code, result.err).toBe(0);
      expect(result.out).toContain("--target");
      expect(await Bun.file(join(project.root, "context.json")).json()).toEqual(
        {
          target,
          factoryTarget: target,
          mode: "staging",
          command,
          envTarget: target,
          envMode: "staging",
          modeValue: "from-staging",
        },
      );
    }
  } finally {
    await project.close();
  }
});

test("target errors and global help never execute project configuration", async () => {
  const project = await fixture("throw new Error('config must not run');");
  try {
    await writeFile(
      join(project.root, "chef.env.ts"),
      "throw new Error('env must not run');",
    );
    for (const options of [
      ["--target=unknown"],
      ["--target="],
      ["--target"],
      ["--target=standalone", "--target=kubernetes"],
    ]) {
      const result = await start(project.root, ["build", ...options]).result();
      expect(result.code).toBe(2);
      expect(result.err).toContain("--target");
      expect(result.err).not.toContain("must not run");
      expect(result.err).not.toContain("chef.env.ts");
      expect(result.err).not.toContain("chef.config.ts");
    }
    for (const option of ["--help", "--version"]) {
      const result = await start(project.root, [
        option,
        "--target=kubernetes",
      ]).result();
      expect(result.code, result.err).toBe(0);
      if (option === "--help") {
        expect(result.out).toContain("--target");
        expect(result.out).toContain("standalone");
        expect(result.out).toContain("kubernetes");
        expect(result.out).not.toContain("choices:");
        expect(result.out).not.toContain("default:");
      }
    }
  } finally {
    await project.close();
  }
});
