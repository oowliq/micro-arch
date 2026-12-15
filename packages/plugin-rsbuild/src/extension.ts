import { extensionPoint } from "@micro-chef/core";
import type { RsbuildConfig, ContributionContext } from "./config";

export const rsbuildConfigPoint = extensionPoint<
  RsbuildConfig,
  ContributionContext
>("chef:rsbuild:config");

/** ESM modules contributing component transforms to a separate Node process. */
export const componentModulesPoint = extensionPoint<readonly string[], void>(
  "chef:rsbuild:component-modules",
);
