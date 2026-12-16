import type { Elysia, AnyElysia } from "elysia";
import type { ServerContext, ServerBuildSettings } from "@micro-chef/server";
import type { StaticAssetMetadata } from "./static-assets";
export type {
  BackendProxy,
  ServerContext,
  ServerOptions,
  ServerConfiguration,
} from "@micro-chef/server";

export interface ServerModule {
  setup?: ServerHook;
  routes?: ServerHook;
  /** Output-relative files to omit from the built server's public assets at startup. */
  excludeAssets?(command: "start" | "preview"): readonly string[];
}

export type ServerHook = (
  app: Elysia,
  context: ServerContext,
) => undefined | AnyElysia | Promise<undefined | AnyElysia>;

export interface ProductionMetadata extends ServerBuildSettings {
  files: string[];
  assets?: Record<string, StaticAssetMetadata>;
}
