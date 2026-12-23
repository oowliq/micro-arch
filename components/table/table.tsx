import type { CSSProperties } from "react";
import type { TableProps } from "./table.types";
import { TableContext } from "./table-context";
import { TableViewport } from "./table-viewport";
import { TableGroup } from "./table-group";
import { TableRow } from "./table-row";
import styles from "./table.module.scss";

export type { TableProps, TableGroupProps, TableRowProps } from "./table.types";

function toRem(width?: number) {
  return width === undefined ? undefined : `${width / 16}rem`;
}

function TableRoot({
  label,
  columns,
  variant = "normal",
  stickyFirstColumn = false,
  firstColumnWidth,
  minColumnWidth,
  children,
}: TableProps) {
  const boolean = variant === "boolean";
  const count = columns.length - 1;
  if (count < 1) {
    throw new Error(
      "Нужны заголовки первой колонки и хотя бы одной колонки данных.",
    );
  }

  const relativeWidth = typeof firstColumnWidth === "string";
  const style = {
    "--column-count": count,
    "--first-override": relativeWidth ? undefined : toRem(firstColumnWidth),
    "--first-relative": relativeWidth
      ? `${parseFloat(firstColumnWidth)}cqi`
      : undefined,
    "--min-override": toRem(minColumnWidth),
  } as CSSProperties;

  return (
    <TableContext.Provider value={{ boolean, count, depth: 0 }}>
      <div
        className={styles.root}
        data-variant={variant}
        data-sticky={stickyFirstColumn}
        style={style}
      >
        <TableViewport sticky={stickyFirstColumn}>
          <table aria-label={label} data-fluid-first={relativeWidth}>
            <colgroup>
              <col className={styles.first} />
              <col span={count} />
              {boolean && <col className={styles.toggleColumn} />}
            </colgroup>
            <thead>
              <tr>
                {columns.map((title) => (
                  <th key={title} scope="col">
                    {title}
                  </th>
                ))}
                {boolean && <th scope="col" aria-label="Раскрытие групп" />}
              </tr>
            </thead>
            <tbody>{children}</tbody>
          </table>
        </TableViewport>
      </div>
    </TableContext.Provider>
  );
}

export const Table = Object.assign(TableRoot, {
  Group: TableGroup,
  Row: TableRow,
});
