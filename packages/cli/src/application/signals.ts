export function installSignals() {
  const controller = new AbortController();
  let code: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = (signal: "SIGINT" | "SIGTERM") => {
    if (code !== undefined) {
      process.exit(code);
    }

    code = signal === "SIGINT" ? 130 : 143;
    controller.abort(new Error(signal));
    timer = setTimeout(() => process.exit(code), 5000);
    timer.unref();
  };
  const interrupt = () => stop("SIGINT");
  const terminate = () => stop("SIGTERM");

  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);

  return {
    signal: controller.signal,
    get code() {
      return code;
    },

    dispose() {
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", terminate);

      if (timer) {
        clearTimeout(timer);
      }
    },
  };
}
