import { DeleteIcon, SelectIcon } from '@horizon/internal-icons'
import { useHorizon } from '@horizon/system'
import type { ReactNode } from 'react'
import styles from './table.module.scss'
import type { TableRowProps } from './table.types'
import { useTableLayout } from './table-context'

interface TableCellsProps {
  values: TableRowProps['values']
  actions?: ReactNode
}

export function TableCells({ values, actions }: TableCellsProps) {
  const { count, boolean } = useTableLayout()
  const { locale } = useHorizon()

  if (values.length !== count) {
    throw new Error(
      'Количество значений строки должно совпадать с количеством колонок после первой.',
    )
  }

  return (
    <>
      {values.map((value, index) => {
        let content = value

        if (boolean) {
          if (typeof value !== 'boolean') {
            throw new TypeError(
              'В варианте boolean значения должны быть true или false.',
            )
          }
          content = (
            <div
              role="img"
              className={styles.mark}
              aria-label={
                value ? locale.common.words.yes : locale.common.words.no
              }
            >
              {value ? (
                <SelectIcon aria-hidden="true" />
              ) : (
                <DeleteIcon aria-hidden="true" />
              )}
            </div>
          )
        } else if (actions && index === count - 1) {
          content = (
            <div className={styles.cellWithActions}>
              <div>{value}</div>
              {actions}
            </div>
          )
        }

        return <td key={index}>{content}</td>
      })}
      {boolean && <td>{actions}</td>}
    </>
  )
}

export function TableRow({ label, values }: TableRowProps) {
  const { depth } = useTableLayout()
  return (
    <tr className={styles.row} data-depth={depth}>
      <th scope="row">{label}</th>
      <TableCells values={values} />
    </tr>
  )
}
