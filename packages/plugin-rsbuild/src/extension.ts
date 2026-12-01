import { extensionPoint } from "@micro-arch/core";
import type { RsbuildConfig, ContributionContext } from "./config";

export const rsbuildConfigPoint = extensionPoint<
  RsbuildConfig,
  ContributionContext
>("arch:rsbuild:config");
