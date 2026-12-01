import type { Elysia, AnyElysia } from "elysia";
import type { Logger } from "@micro-arch/core";

export interface BackendProxy {
  readonly from: string;
  readonly to: string;
}

export interface ServerContext {
  readonly command: "dev" | "preview" | "start";
  readonly mode: string;
  readonly logger: Logger;
}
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
export interface ProductionMetadata {
  base: string;
  port: number;
  host: string;
  mode: string;
  files: string[];
  origins: string[];
  headers: Record<string, string>;
  silent: boolean;
}
