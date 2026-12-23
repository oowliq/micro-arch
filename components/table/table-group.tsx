import { DownArrowIcon } from '@horizon/internal-icons'
import { useState } from 'react'
import styles from './table.module.scss'
import type { TableGroupProps } from './table.types'
import { TableContext, useTableLayout } from './table-context'
import { TableCells } from './table-row'

export function TableGroup({
  title,
  values,
  extra,
  defaultExpanded = false,
  children,
}: TableGroupProps) {
  const layout = useTableLayout()
  const { boolean, depth, count } = layout
  const [expanded, setExpanded] = useState(defaultExpanded)

  if (depth > 1) {
    throw new Error('В группе разрешён только один уровень подгрупп.')
  }
  if (boolean && !values) {
    throw new Error('В группе boolean укажите сводные значения values.')
  }

  const hasExtra = extra != null && typeof extra !== 'boolean'
  const fullWidth = !values && !hasExtra
  const toggle = (
    <button
      type="button"
      className={styles.toggle}
      aria-expanded={expanded}
      aria-label={title}
      onClick={() => setExpanded((open) => !open)}
    >
      {fullWidth && title}
      <DownArrowIcon aria-hidden="true" />
    </button>
  )

  const actions = (
    <div className={styles.actions}>
      {hasExtra && <div className={styles.extra}>{extra}</div>}
      {toggle}
    </div>
  )

  return (
    <>
      <tr className={styles.group} data-depth={depth}>
        {values ? (
          <>
            <th scope="row">{title}</th>
            <TableCells values={values} actions={actions} />
          </>
        ) : (
          <th colSpan={count + 1}>
            {fullWidth ? (
              toggle
            ) : (
              <div className={styles.fullHeader}>
                {title}
                {actions}
              </div>
            )}
          </th>
        )}
      </tr>
      {expanded && (
        <TableContext.Provider value={{ ...layout, depth: depth + 1 }}>
          {children}
        </TableContext.Provider>
      )}
    </>
  )
}
