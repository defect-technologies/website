const AT_A_TIME = 5;

/** Runs the work a few items at a time, and lets one failure leave the others standing. Results come in the items' order. */
export async function settledInBatches<Item, Result>(items: Item[], run: (item: Item) => Promise<Result>): Promise<PromiseSettledResult<Result>[]> {
  const results: PromiseSettledResult<Result>[] = [];
  for (let start = 0; start < items.length; start += AT_A_TIME) results.push(...(await Promise.allSettled(items.slice(start, start + AT_A_TIME).map(run))));
  return results;
}
