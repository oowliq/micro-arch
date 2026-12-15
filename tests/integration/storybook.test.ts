import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { fixture, start } from "./support";

const plugin = JSON.stringify(
  resolve("packages/plugin-storybook/dist/index.js"),
);

test("Storybook help and validation work before loading the project builder", async () => {
  const project = await fixture(`
    import {createStorybookPlugin} from ${plugin};
    export default {
      app: {scope:"demo", name:"storybook"},
      plugins:[createStorybookPlugin({federation:true})],
      federation:false,
    };`);
  try {
    const help = await start(project.root, ["help", "--project"]).result();
    expect(help.code).toBe(0);
    expect(help.out).toContain("storybook-build");
    const invalid = await start(project.root, [
      "storybook",
      "--port",
      "65536",
    ]).result();
    expect(invalid.code).toBe(2);
    expect(invalid.err).toContain("Порт Storybook");
    for (const command of ["storybook", "storybook-build"]) {
      const conflict = await start(project.root, [command]).result();
      expect(conflict.code).toBe(2);
      expect(conflict.err).toContain("включите federation");
    }
  } finally {
    await project.close();
  }
});
