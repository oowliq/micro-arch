import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { RsbuildConfig } from "@rsbuild/core";
import { chefRsbuild } from "./preview";

// Storybook belongs to the consuming project, including under strict pnpm installs.
const requireFromProject = createRequire(resolve("package.json"));
const {
  buildDevStandalone,
  buildStaticStandalone,
}: typeof import("storybook/internal/core-server") = requireFromProject(
  "storybook/internal/core-server",
);
const { cache }: typeof import("storybook/internal/common") =
  requireFromProject("storybook/internal/common");
const { logger }: typeof import("storybook/internal/node-logger") =
  requireFromProject("storybook/internal/node-logger");
logger.setLogLevel("warn");

const [, , command, target] = process.argv;
if (!process.env.CHEF_STORYBOOK_SETTINGS) {
  throw new Error(
    "Запустите Storybook через chef storybook или chef storybook-build",
  );
}

let configured = false;
const options = {
  configDir: resolve(".storybook"),
  packageJson: requireFromProject("storybook/package.json"),
  cache,
  disableTelemetry: true,
  quiet: true,
  // Storybook 11 applies overrides after main.ts. Preserve its built-in override.
  overridePresets: [
    {
      type: "virtual",
      name: "chef:storybook",
      rsbuildFinal(config: RsbuildConfig) {
        configured = true;
        return chefRsbuild(config);
      },
    },
    pathToFileURL(
      requireFromProject.resolve(
        "storybook/internal/core-server/presets/common-override-preset",
      ),
    ).href,
  ],
};

if (command === "dev") {
  // Closing the parent also closes stdin, including forced termination on Windows.
  process.stdin.once("end", () => process.exit(0));
  process.stdin.resume();
  await buildDevStandalone({
    ...options,
    host: "127.0.0.1",
    port: Number(target),
    exactPort: true,
    ci: true,
    open: false,
    versionUpdates: false,
  });
} else if (command === "build") {
  await buildStaticStandalone({ ...options, outputDir: target });
}

if (!configured) {
  throw new Error(
    "Storybook не применил настройки Chef. Проверьте framework: storybook-react-rsbuild в .storybook/main.ts",
  );
}
