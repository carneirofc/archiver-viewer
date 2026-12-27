import type { ChartScene } from "../../chart/scene";
import type { Pending } from "./useCombinedChanges";

const SHORTEST_PAUSE = 200;
const PAUSE_PER_SERIES = 2;

export interface Progress {
  readonly isFollowing: boolean;
  readonly isLoading: boolean;
}

const pauseOf = ({ axes }: ChartScene): number =>
  Math.max(SHORTEST_PAUSE, PAUSE_PER_SERIES * axes.reduce((count, { series }) => count + series.length, 0));

function bringsOnlySamples(next: ChartScene, drawn: ChartScene): boolean {
  const isSamePlot =
    next.window === drawn.window &&
    next.separate === drawn.separate &&
    next.reference === drawn.reference &&
    next.theme === drawn.theme;
  if (!isSamePlot) {
    return false;
  }
  const looks = new Map(
    next.axes.flatMap(({ settings, series }) =>
      series.map(({ name, number, color }) => [name, { settings, number, color }])
    )
  );
  return drawn.axes.every(({ settings, series }) =>
    series.every(({ name, number, color }) => {
      const look = looks.get(name);
      return look?.settings === settings && look.number === number && look.color === color;
    })
  );
}

export function delayOfDrawing(
  next: ChartScene,
  { applied: drawn, waited, sinceApplied }: Pending<ChartScene>,
  { isFollowing, isLoading }: Progress
): number {
  const belongsToRound = isFollowing && (isLoading || next.window !== drawn?.window);
  if (belongsToRound) {
    return pauseOf(next) - waited;
  }
  return isLoading && drawn !== null && bringsOnlySamples(next, drawn) ? pauseOf(next) - sinceApplied : 0;
}
