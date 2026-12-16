import { expect, test } from "bun:test";
import entryPoint from "../src";

function setEntryPointFlag(value: string | undefined) {
  if (value === undefined) {
    delete process.env.CHEF_ENABLE_ENTRY_POINT;
  } else {
    process.env.CHEF_ENABLE_ENTRY_POINT = value;
  }
}

const hidden = ["index.html", "@mf-types.d.ts", "@mf-types.zip"];

test.each([
  [undefined, hidden],
  ["", hidden],
  ["0", hidden],
  ["false", hidden],
  ["yes", hidden],
  ["1", []],
  ["true", []],
  ["TRUE", []],
] satisfies [string | undefined, string[]][])(
  "CHEF_ENABLE_ENTRY_POINT=%s",
  (value, expected) => {
    const previous = process.env.CHEF_ENABLE_ENTRY_POINT;
    try {
      setEntryPointFlag(value);
      expect(entryPoint.excludeAssets("start")).toEqual(expected);
      expect(entryPoint.excludeAssets("preview")).toEqual([]);
    } finally {
      setEntryPointFlag(previous);
    }
  },
);
