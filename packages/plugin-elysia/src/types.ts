import type { Elysia, AnyElysia } from "elysia";
import type { ServerContext, ServerBuildSettings } from "@micro-chef/server";
export type {
  BackendProxy,
  ServerContext,
  ServerOptions,
  ServerConfiguration,
} from "@micro-chef/server";

export interface ServerConfig {
  configure: (
    app: Elysia,
    context: ServerContext,
  ) => undefined | AnyElysia | Promise<undefined | AnyElysia>;
}

export interface ProductionMetadata extends ServerBuildSettings {
  files: string[];
}
