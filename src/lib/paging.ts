/** How many rows of a long list show at first, as its `n` parameter asks: never fewer than it starts with. */
export const shownCount = (asked: string | undefined, atFirst: number): number => Math.max(atFirst, Math.floor(Number(asked) || 0));

/** How many more one tap on "Show more" adds. */
export const MORE_ROWS = 50;

/** The first `count` rows with their places in the whole list, and the open row when it falls after them. */
export function visibleRows<Row>(rows: Row[], count: number, openId: string | null, idOf: (row: Row) => string): { row: Row; at: number }[] {
  return rows.map((row, at) => ({ row, at })).filter(({ row, at }) => at < count || idOf(row) === openId);
}
