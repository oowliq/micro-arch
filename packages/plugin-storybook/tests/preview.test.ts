import { expect, test } from "bun:test";
import type { StorybookConfig } from "storybook-react-rsbuild";
import { chefRsbuild } from "../src/preview";

const config = {
  framework: "storybook-react-rsbuild",
  stories: ["../src/**/*.stories.tsx"],
  typescript: { reactDocgen: false },
  rsbuildFinal: chefRsbuild,
} satisfies StorybookConfig;

test("the Storybook hook requires a Chef configuration", async () => {
  await expect(config.rsbuildFinal({})).rejects.toThrow("chef storybook");
});
