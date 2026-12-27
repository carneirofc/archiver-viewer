export const TALLEST_CONTENT = 15_000_000;
const ROWS_BEYOND = 12;
const BLOCK = 8;

export interface RowTable {
  readonly count: number;
  readonly rowHeight: number;
  readonly visible: number;
}

export interface VirtualRange {
  readonly first: number;
  readonly last: number;
  readonly before: number;
  readonly after: number;
}

export const isCompressed = ({ count, rowHeight }: RowTable): boolean => count * rowHeight > TALLEST_CONTENT;

const compressedTravel = ({ rowHeight, visible }: RowTable): number => TALLEST_CONTENT - visible * rowHeight;

export function scrollTopOfRow(table: RowTable, row: number): number {
  return isCompressed(table)
    ? (Math.min(row, table.count - table.visible) / (table.count - table.visible)) * compressedTravel(table)
    : row * table.rowHeight;
}

export function settledScrollTop(table: RowTable, scrollTop: number): number {
  const block = BLOCK * table.rowHeight;
  return isCompressed(table) ? scrollTop : Math.floor(scrollTop / block) * block;
}

function compressedRange(table: RowTable, scrollTop: number): VirtualRange {
  const { count, rowHeight, visible } = table;
  const top = Math.round(Math.min(1, scrollTop / compressedTravel(table)) * (count - visible));
  const first = Math.max(0, top - ROWS_BEYOND);
  const last = Math.min(count, top + visible + ROWS_BEYOND);
  const height = (last - first) * rowHeight;
  const before = Math.min(Math.max(0, scrollTop - (top - first) * rowHeight), TALLEST_CONTENT - height);
  return { first, last, before, after: TALLEST_CONTENT - height - before };
}

export function virtualRange(table: RowTable, scrollTop: number): VirtualRange {
  if (isCompressed(table)) {
    return compressedRange(table, scrollTop);
  }
  const { count, rowHeight, visible } = table;
  const top = Math.floor(scrollTop / rowHeight);
  const first = Math.max(0, Math.min(top, count - visible) - ROWS_BEYOND);
  const last = Math.min(count, top + BLOCK + visible + ROWS_BEYOND);
  return { first, last, before: first * rowHeight, after: (count - last) * rowHeight };
}
