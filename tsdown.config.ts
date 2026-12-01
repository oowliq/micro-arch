import { defineConfig } from "tsdown";

export default defineConfig({
  cwd: process.cwd(),
  format: "esm",
  platform: "node",
  target: "es2022",
  dts: true,
  clean: true,
  shims: false,
  deps: { neverBundle: true },
  envPrefix: [],
  outExtensions: () => ({ js: ".js", dts: ".d.ts" }),
});
