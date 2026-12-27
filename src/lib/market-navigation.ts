export type MarketNavigationKey = "ArrowRight" | "ArrowLeft" | "Home" | "End";

/**
 * Returns the next visible market index for keyboard navigation.
 * If the current market is filtered out, arrows enter from the matching edge.
 */
export function getNextMarketIndex(
  visibleMarketNames: readonly string[],
  selectedMarketName: string,
  key: MarketNavigationKey,
): number {
  const count = visibleMarketNames.length;
  if (count === 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;

  const current = visibleMarketNames.indexOf(selectedMarketName);
  if (current < 0) return key === "ArrowRight" ? 0 : count - 1;
  return (current + (key === "ArrowRight" ? 1 : -1) + count) % count;
}
