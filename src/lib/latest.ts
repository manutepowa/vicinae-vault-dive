/**
 * Tracks the newest asynchronous request so that slower, older responses
 * (or responses arriving after the view is gone) are discarded.
 */
export function createLatestGuard() {
  let current = 0;
  return {
    next(): number {
      current += 1;
      return current;
    },
    isCurrent(token: number): boolean {
      return token === current;
    },
    invalidate(): void {
      current += 1;
    },
  };
}
