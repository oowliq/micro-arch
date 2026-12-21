import { useState } from "react";
import type { TableGroupProps } from "./table.types";
import { TableContext, useTableLayout } from "./table-context";
import { TableCells } from "./table-row";
import styles from "./table.module.scss";

export function TableGroup({
  title,
  values,
  defaultExpanded = false,
  children,
}: TableGroupProps) {
  const layout = useTableLayout();
  const { boolean, depth, count } = layout;
  const [expanded, setExpanded] = useState(defaultExpanded);
  if (depth > 1) {
    throw new Error("В группе разрешён только один уровень подгрупп.");
  }
  if (boolean && !values) {
    throw new Error("В группе boolean укажите сводные значения values.");
  }
  const toggle = (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={title}
      onClick={() => setExpanded(!expanded)}
    >
      {!boolean && title}
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M4 8l8 9 8-9" />
      </svg>
    </button>
  );

  return (
    <>
      <tr className={styles.group} data-depth={depth}>
        {boolean ? (
          <>
            <th scope="row">{title}</th>
            <TableCells values={values ?? []} />
            <td className={styles.toggle}>{toggle}</td>
          </>
        ) : (
          <th colSpan={count + 1}>{toggle}</th>
        )}
      </tr>
      {expanded && (
        <TableContext.Provider value={{ ...layout, depth: depth + 1 }}>
          {children}
        </TableContext.Provider>
      )}
    </>
  );
}
