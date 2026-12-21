import type { ReactNode } from "react";
import type { TableRowProps } from "./table.types";
import { useTableLayout } from "./table-context";
import styles from "./table.module.scss";

export function TableCells({ values }: { values: readonly ReactNode[] }) {
  const { count, boolean } = useTableLayout();
  if (values.length !== count) {
    throw new Error(
      "Количество значений строки должно совпадать с количеством колонок после первой.",
    );
  }
  return values.map((value, index) => {
    if (boolean && typeof value !== "boolean") {
      throw new TypeError(
        "В варианте boolean значения должны быть true или false.",
      );
    }
    return (
      <td key={index}>
        {boolean ? (
          <svg
            className={styles.mark}
            role="img"
            aria-label={value ? "Да" : "Нет"}
            viewBox="0 0 24 24"
          >
            <path d={value ? "M4 12l7 6 9-12" : "M4 12h16"} />
          </svg>
        ) : (
          value
        )}
      </td>
    );
  });
}

export function TableRow({ label, values }: TableRowProps) {
  const { boolean, depth } = useTableLayout();
  return (
    <tr className={styles.row} data-depth={depth}>
      <th scope="row">{label}</th>
      <TableCells values={values} />
      {boolean && <td />}
    </tr>
  );
}
