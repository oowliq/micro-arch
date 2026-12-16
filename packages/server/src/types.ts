import type { RuntimeConfigSettings } from "./runtime-config";
import type { CspHeader } from "./csp";
import type { ServerHeaders } from "./response-headers";
import type { IncomingMessage, ServerResponse, Server } from "node:http";
import type { Logger } from "@micro-chef/core";

export interface BackendProxy {
  readonly from: string;
  readonly to: string;
  readonly headers?: Readonly<Record<string, string | null>>;
  readonly attributes?: Readonly<Record<string, string>>;
}

/** Read-only remote assets; upstream is the absolute manifest URL. */
export interface ResourceProxy {
  readonly name: string;
  readonly prefix: string;
  readonly upstream: string;
  readonly server?: {
    readonly prefix: string;
    /** Additional origin-relative mount exposed only during development. */
    readonly publicPath?: string;
    readonly credentials: boolean;
  };
}

export interface ServerAddress {
  readonly host: string;
  readonly port: number;
}

export type ServerValue =
  | string
  | number
  | boolean
  | null
  | readonly ServerValue[]
  | { readonly [key: string]: ServerValue };
export type ServerOptionsData = Readonly<Record<string, ServerValue>>;

export interface ServerOptions {
  readonly modules?: readonly string[];
  readonly headers?: ServerHeaders;
  readonly publicUrl?: string;
  readonly host?: string;
  readonly port?: number;
  readonly options?: ServerOptionsData;
}

export interface ServerConfiguration extends ServerOptions {
  readonly host: string;
  readonly port: number;
}

export type ServerLogLevel = "silent" | "error" | "warn" | "info" | "verbose";

export interface ServerContext {
  readonly command: "dev" | "preview" | "start";
  readonly target?: string;
  readonly mode: string;
  readonly logger: Logger;
  readonly logLevel?: ServerLogLevel;
  readonly options: ServerOptionsData;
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

export interface RemoteConnection {
  readonly name: string;
  readonly entry: string;
  /** Original options before applying standalone defaults. */
  readonly serverProxy?: { readonly credentials?: boolean };
}

export interface ServerBuildSettings extends ServerAddress {
  readonly modules?: readonly string[];
  readonly responseHeaders?: ServerHeaders;
  /** Files whose URLs are content-addressed, as confirmed by the compiler. */
  readonly immutableAssets?: readonly string[];
  readonly application?: string;
  readonly target?: string;
  readonly remotes?: readonly RemoteConnection[];
  readonly runtimeConfig?: RuntimeConfigSettings;
  readonly resourceProxies?: readonly ResourceProxy[];
  readonly csp?: CspHeader;
  readonly options?: ServerOptionsData;
  readonly backends?: readonly BackendProxy[];
  readonly base: string;
  readonly mode: string;
  readonly origins: string[];
  readonly headers: Record<string, string>;
  readonly silent: boolean;
  readonly logLevel?: ServerLogLevel;
}

export interface ServerBuildInput {
  readonly root: string;
  readonly configFile: string;
  readonly outputDirectory: string;
  /** Provider inputs resolved before the compiler cleans its output directory. */
  readonly inputFiles?: readonly string[];
  /** Output-relative paths produced by this build, including copied public files. */
  readonly publicAssets: readonly string[];
  readonly settings: ServerBuildSettings;
}

export interface ServerDevelopmentInput {
  readonly application?: string;
  readonly base?: string;
  readonly resourceProxies?: readonly ResourceProxy[];
  readonly csp?: CspHeader;
  readonly root: string;
  readonly server: ServerConfiguration;
  readonly context: ServerContext;
  readonly bridge: DevelopmentBridge;
  readonly websocketPath: string;
  readonly backends?: readonly BackendProxy[];
}

/** A separate development frontend listening only on the local loopback interface. */
export interface ServerUpstreamInput extends Omit<
  ServerDevelopmentInput,
  "bridge" | "websocketPath"
> {
  readonly upstreamPort: number;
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
  /** Relative output paths owned by this provider; frontend files must not overlap them. */
  readonly reservedOutputPaths?: readonly string[];
  resolveBuildInputs?(
    root: string,
    server: ServerConfiguration,
  ): Promise<readonly string[]>;
  build(input: ServerBuildInput): Promise<void>;
  startDev(input: ServerDevelopmentInput): Promise<ServerHandle>;
  startDevUpstream?(input: ServerUpstreamInput): Promise<ServerHandle>;
  preview(input: ServerPreviewInput): Promise<ServerHandle>;
}
