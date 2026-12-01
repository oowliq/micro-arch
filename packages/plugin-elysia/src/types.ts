import type { Elysia, AnyElysia } from "elysia";
import type { ServerContext, ServerBuildSettings } from "@micro-arch/server";
export type { BackendProxy, ServerContext } from "@micro-arch/server";

export interface ServerOptions {
  port?: number;
  host?: string;
  configure?: (
    app: Elysia,
    context: ServerContext,
  ) => undefined | AnyElysia | Promise<undefined | AnyElysia>;
}

export interface ServerConfiguration extends ServerOptions {
  port: number;
  host: string;
}

export interface ProductionMetadata extends ServerBuildSettings {
  files: string[];
}
