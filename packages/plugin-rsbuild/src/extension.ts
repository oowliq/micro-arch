import { extensionPoint } from "@micro-chef/core";
import type { RsbuildConfig, ContributionContext } from "./config";

export const rsbuildConfigPoint = extensionPoint<
  RsbuildConfig,
  ContributionContext
>("chef:rsbuild:config");
