import type { IncomingMessage, ServerResponse, Server } from "node:http";
import type { Logger } from "@micro-chef/core";

export interface BackendProxy {
  readonly from: string;
  readonly to: string;
}

export interface ServerAddress {
  readonly host: string;
  readonly port: number;
}

/** Runtime-specific configuration is interpreted only by the selected server plugin. */
export interface ServerConfiguration extends ServerAddress {
  readonly configure?: unknown;
}

export interface ServerContext {
  readonly command: "dev" | "preview" | "start";
  readonly mode: string;
  readonly logger: Logger;
}

/** Compiler middleware exposed without depending on a particular build tool. */
export interface DevelopmentBridge {
  middlewares(
    request: IncomingMessage,
    response: ServerResponse,
    next: (error?: unknown) => void,
  ): void;
  connectWebSocket(options: { server: Server }): void;
  afterListen(): Promise<void>;
}

export interface ServerHandle {
  close(): Promise<void>;
  /** Subscribe to failures after startup; return the unsubscribe function. */
  onError?(listener: (error: Error) => void): () => void;
}

export interface ServerBuildSettings extends ServerAddress {
  readonly base: string;
  readonly mode: string;
  readonly origins: string[];
  readonly headers: Record<string, string>;
  readonly silent: boolean;
}

export interface ServerBuildInput {
  readonly configFile: string;
  readonly outputDirectory: string;
  readonly settings: ServerBuildSettings;
}

export interface ServerDevelopmentInput {
  readonly server: ServerConfiguration;
  readonly context: ServerContext;
  readonly bridge: DevelopmentBridge;
  readonly websocketPath: string;
  readonly backends?: readonly BackendProxy[];
}

export interface ProductionOverrides {
  host?: string;
  port?: number;
  command?: "preview" | "start";
  logger?: Logger;
}

export interface ServerPreviewInput {
  readonly signal: AbortSignal;
  readonly outputDirectory: string;
  readonly overrides: ProductionOverrides;
}

/** Implementations register synchronously and load their runtime only inside these methods. */
export interface ServerProvider {
  readonly id: string;
  build(input: ServerBuildInput): Promise<void>;
  startDev(input: ServerDevelopmentInput): Promise<ServerHandle>;
  preview(input: ServerPreviewInput): Promise<ServerHandle>;
}
