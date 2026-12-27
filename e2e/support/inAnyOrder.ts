export function inAnyOrder<Item>(items: readonly Item[]): Item[] {
  const written = (item: Item): string => JSON.stringify(item);
  return [...items].sort((one, other) => written(one).localeCompare(written(other)));
}
