import { expect, test } from "bun:test";
import { captureConsole } from "../src/console";
import { createChefLogger } from "../src/logger";

test("console capture formats arguments, preserves levels and restores methods", () => {
  const original = { ...console };
  const stdout = process.stdout.write;
  const stderr = process.stderr.write;
  const output: string[] = [];
  const errors: string[] = [];
  const restore = captureConsole(
    createChefLogger({
      color: false,
      stdout: (line) => output.push(line),
      stderr: (line) => errors.push(line),
    }),
  );
  try {
    console.log("count=%d %s", 2, "items", { ready: true });
    console.info({ message: "ordinary object", count: 3 });
    console.warn("warning", "details");
    console.error("failure");
    console.debug("hidden");
    console.log();
  } finally {
    restore();
    restore();
  }
  expect(output).toHaveLength(2);
  expect(output[0]).toContain("INFO › count=2 items { ready: true }");
  expect(output[1]).toContain("ordinary object");
  expect(output[1]).toContain("count: 3");
  expect(errors).toEqual(["WARN › warning details\n", "ERROR › failure\n"]);
  for (const method of [
    "log",
    "info",
    "warn",
    "error",
    "debug",
    "table",
    "trace",
  ] as const) {
    expect(console[method]).toBe(original[method]);
  }
  expect(process.stdout.write).toBe(stdout);
  expect(process.stderr.write).toBe(stderr);
});

test("captured errors use ECS fields without dumping custom properties", () => {
  const previous = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  const output: string[] = [];
  const restore = captureConsole(
    createChefLogger({
      debug: true,
      stdout: (line) => output.push(line),
      stderr: (line) => output.push(line),
    }),
  );
  try {
    const cause = Object.assign(new Error("underlying"), {
      token: "secret-property",
    });
    const error = Object.assign(new Error("failed", { cause }), {
      token: "secret-property",
    });
    console.error("request %s", "rejected", error);
    console.debug("debug details");
    console.log("ordinary fields", { "log.level": "fatal", count: 2 });
  } finally {
    restore();
    if (previous === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = previous;
    }
  }
  const entries = output.map((line) => JSON.parse(line));
  expect(entries[0]).toMatchObject({
    "log.level": "error",
    "error.message": "failed",
    "error.type": "Error",
  });
  expect(entries[0].message).toContain("request rejected");
  expect(entries[0]["error.stack_trace"]).toContain("underlying");
  expect(entries[1]["log.level"]).toBe("debug");
  expect(entries[2]["log.level"]).toBe("info");
  expect(entries[2].message).toContain("count: 2");
  expect(output.join("")).not.toContain("secret-property");
});

test("nested console captures restore the previous logger in reverse order", () => {
  const original = console.log;
  const output: string[] = [];
  const logger = createChefLogger({
    color: false,
    stdout: (line) => output.push(line),
  });
  const restoreOuter = captureConsole(logger.child("outer"));
  try {
    const restoreInner = captureConsole(logger.child("inner"));
    try {
      console.log("inside");
    } finally {
      restoreInner();
    }
    console.log("outside");
  } finally {
    restoreOuter();
  }
  expect(output).toEqual(["INFO inner › inside\n", "INFO outer › outside\n"]);
  expect(console.log).toBe(original);
});

test("custom loggers using console do not recurse", () => {
  const original = console.log;
  const output: unknown[][] = [];
  console.log = (...args) => {
    output.push(args);
  };
  const restore = captureConsole({
    info: (message) => console.log(message),
    warn: (message) => console.log(message),
    error: (message) => console.log(message),
  });
  try {
    console.log("custom", 42);
  } finally {
    restore();
    console.log = original;
  }
  expect(output).toEqual([["custom 42"]]);
});

test("nested captures invoke a console-backed custom logger only once", () => {
  const original = console.log;
  const output: unknown[][] = [];
  console.log = (...args) => {
    output.push(args);
  };
  const logger = {
    info: (message: string) => console.log(`[custom] ${message}`),
    warn: (message: string) => console.log(`[custom] ${message}`),
    error: (message: string) => console.log(`[custom] ${message}`),
  };
  const restoreOuter = captureConsole(logger);
  try {
    const restoreInner = captureConsole(logger);
    try {
      console.log("nested");
      console.warn("warning");
    } finally {
      restoreInner();
    }
  } finally {
    restoreOuter();
    console.log = original;
  }
  expect(output).toEqual([["[custom] nested"], ["[custom] warning"]]);
});
