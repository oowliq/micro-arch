// lib.dom masks Bun's constructor overloads and methods in @types/bun.
// This package runs only on Bun; keep that type adaptation at the runtime boundary.
export const WebSocketClient = globalThis.WebSocket as unknown as {
  new (url: string | URL, options?: Bun.WebSocketOptions): Bun.WebSocket;
};
