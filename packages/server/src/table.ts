import { stripVTControlCharacters, styleText } from "node:util";
import { supportsLogColor } from "@micro-chef/core";
import Table from "cli-table3";

export function sanitizeLogValue(value: string): string {
  // User-controlled values must not inject terminal commands or fake log lines.
  return stripVTControlCharacters(value).replace(/[\r\n\t]/g, " ");
}

export function styleSummaryText(
  style: "bold" | "cyan" | "green" | "dim",
  value: string,
): string {
  const text = sanitizeLogValue(value);
  return supportsLogColor()
    ? styleText(style, text, { validateStream: false })
    : text;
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
  const hasHeaders = headers.length > 0;
  const columns = Math.max(headers.length, ...cells.map((row) => row.length));
  const allRows = [headers, ...cells];
  const columnWidths = Array.from({ length: columns }, (_, column) =>
    Math.max(0, ...allRows.map((row) => Bun.stringWidth(row[column] ?? ""))),
  );
  const tableWidth =
    columnWidths.reduce((sum, size) => sum + size + 2, 0) + columns - 1;

  // Vertical records keep destinations copyable when columns would overflow.
  if (hasHeaders && tableWidth > width) {
    return cells
      .map((row) =>
        row
          .map(
            (cell, index) =>
              `${styleSummaryText("dim", `${headers[index]}:`)} ${styleSummaryText("cyan", cell)}`,
          )
          .join("\n"),
      )
      .join("\n\n");
  }

  const table = new Table({
    head: headers.map((header) => styleSummaryText("bold", header)),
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
      mid: hasHeaders ? "─" : "",
      "mid-mid": hasHeaders ? "┼" : "",
      right: "",
      "right-mid": "",
      middle: hasHeaders ? "│" : "  ",
    },
    style: {
      "padding-left": hasHeaders ? 1 : 0,
      "padding-right": hasHeaders ? 1 : 0,
      head: [],
      border: [],
      compact: true,
    },
  });
  table.push(
    ...cells.map((row) =>
      row.map((cell, index) => {
        if (!hasHeaders) {
          return styleSummaryText(index === 0 ? "dim" : "green", cell);
        }
        return index === 0 ? styleSummaryText("cyan", cell) : cell;
      }),
    ),
  );
  return table.toString();
}
