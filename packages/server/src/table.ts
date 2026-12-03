import { stripVTControlCharacters } from "node:util";
import Table from "cli-table3";

export function sanitizeLogValue(value: string): string {
  // User-controlled values must not inject terminal commands or fake log lines.
  return stripVTControlCharacters(value).replace(/[\r\n\t]/g, " ");
}

export function formatTable(
  headings: readonly string[],
  rows: readonly (readonly string[])[],
  width = process.stdout.isTTY
    ? Math.max(20, process.stdout.columns - 4)
    : Infinity,
): string {
  const cells = rows.map((row) => row.map(sanitizeLogValue));
  const headers = headings.map(sanitizeLogValue);
  const columns = Math.max(headers.length, ...cells.map((row) => row.length));
  const allRows = [headers, ...cells];
  const columnWidths = Array.from({ length: columns }, (_, column) =>
    Math.max(0, ...allRows.map((row) => Bun.stringWidth(row[column] ?? ""))),
  );

  // Vertical records keep destinations copyable when columns would overflow.
  if (
    headers.length &&
    columnWidths.reduce((sum, size) => sum + size, 0) + (columns - 1) * 2 >
      width
  ) {
    return cells
      .map((row) =>
        row.map((cell, index) => `${headers[index]}: ${cell}`).join("\n"),
      )
      .join("\n\n");
  }

  const table = new Table({
    head: headers,
    chars: {
      top: "",
      "top-mid": "",
      "top-left": "",
      "top-right": "",
      bottom: "",
      "bottom-mid": "",
      "bottom-left": "",
      "bottom-right": "",
      left: "",
      "left-mid": "",
      mid: "",
      "mid-mid": "",
      right: "",
      "right-mid": "",
      middle: "  ",
    },
    style: { "padding-left": 0, "padding-right": 0, head: [], border: [] },
  });
  table.push(...cells);
  return table.toString();
}
