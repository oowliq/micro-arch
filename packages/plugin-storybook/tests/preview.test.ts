import { expect, test } from "bun:test";
import { stringify } from "devalue";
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

test("the preset does not install plugins twice after a manual chefRsbuild call", async () => {
  const previous = process.env.CHEF_STORYBOOK_SETTINGS;
  process.env.CHEF_STORYBOOK_SETTINGS = stringify({
    mode: "development",
    modules: [],
  });
  try {
    const manual = await chefRsbuild({});
    const customized = {
      ...manual,
      source: { ...manual.source, define: { CUSTOM: "true" } },
    };
    expect(await chefRsbuild(customized)).toBe(customized);
  } finally {
    if (previous === undefined) {
      delete process.env.CHEF_STORYBOOK_SETTINGS;
    } else {
      process.env.CHEF_STORYBOOK_SETTINGS = previous;
    }
  }
});
