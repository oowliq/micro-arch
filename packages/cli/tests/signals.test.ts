import { expect, test } from "bun:test";
import { installSignals } from "../src/application/signals";

// Exercise the event handlers on every OS without pretending process.kill on
// Windows delivers the same events as an interactive console Ctrl+C.
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  test(`${signal} aborts the session and unregisters its handler`, () => {
    const initialListeners = process.listenerCount(signal);
    const signals = installSignals();

    try {
      process.emit(signal);
      expect(signals.signal.aborted).toBe(true);
      expect(signals.code).toBe(signal === "SIGINT" ? 130 : 143);
    } finally {
      signals.dispose();
    }

    expect(process.listenerCount(signal)).toBe(initialListeners);
  });
}
