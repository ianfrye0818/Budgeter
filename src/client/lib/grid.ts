/** Focus the cell at (row, col) in a grid, if it exists. */
export function focusGridCell(grid: string, row: number, col: number) {
  const el = document.querySelector<HTMLInputElement>(
    `input[data-grid="${grid}"][data-row="${row}"][data-col="${col}"]`,
  )
  el?.focus()
  return !!el
}
