import type { ReactNode } from "react";
import type { TableRowProps } from "./table.types";
import { useTableLayout } from "./table-context";
import styles from "./table.module.scss";

function renderMark(value: ReactNode) {
  if (typeof value !== "boolean") {
    throw new TypeError(
      "В варианте boolean значения должны быть true или false.",
    );
  }
  return (
    <svg
      className={styles.mark}
      role="img"
      aria-label={value ? "Да" : "Нет"}
      viewBox="0 0 24 24"
    >
      <path d={value ? "M4 12l7 6 9-12" : "M4 12h16"} />
    </svg>
  );
}

interface TableCellsProps {
  values: readonly ReactNode[];
  actions?: ReactNode;
}

export function TableCells({ values, actions }: TableCellsProps) {
  const { count, boolean } = useTableLayout();
  if (values.length !== count) {
    throw new Error(
      "Количество значений строки должно совпадать с количеством колонок после первой.",
    );
  }
  return (
    <>
      {values.map((value, index) => {
        if (!boolean && actions && index === count - 1) {
          return (
            <td key={index}>
              <div className={styles.cellWithActions}>
                <div>{value}</div>
                {actions}
              </div>
            </td>
          );
        }
        return <td key={index}>{boolean ? renderMark(value) : value}</td>;
      })}
      {boolean && <td>{actions}</td>}
    </>
  );
}

export function TableRow({ label, values }: TableRowProps) {
  const { depth } = useTableLayout();
  return (
    <tr className={styles.row} data-depth={depth}>
      <th scope="row">{label}</th>
      <TableCells values={values} />
    </tr>
  );
}
