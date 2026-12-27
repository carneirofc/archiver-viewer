import { type KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { describeError } from "../app/alerts";
import { readingAt } from "../app/scene";
import { viewOf } from "../app/state";
import type { Viewer } from "../app/viewer";
import { type Chart, type ChartPoint, createChart } from "../chart/chart";
import type { ChartScene } from "../chart/scene";
import type { EpochMs, TimeWindow } from "../core/timeWindow";
import { leavesPresent } from "../domain/view";
import { formatClock, formatStamp } from "../domain/timestamp";
import { AxisHeads } from "./AxisHeads";
import { Readout } from "./Readout";
import { useServices } from "./services";
import { useCombinedChanges } from "./useCombinedChanges";
import { useHeldKey } from "./useHeldKey";
import { useStore, useViewerState } from "./useStore";

const DAY = 86_400_000;
const PIXELS_PER_KEY = 2;
const PAN_SHARE = 0.1;
const KEYS_OF_PANNING: ReadonlySet<string> = new Set(["Shift", "ArrowLeft", "ArrowRight"]);
const SPEECH_DELAY = 400;

const formatCursor = (time: EpochMs, { start, end }: TimeWindow): string =>
  end - start >= DAY ? formatStamp(time) : formatClock(time);

type NamedAction = (viewer: Viewer, name: string) => void;

const KEY_ACTIONS: Readonly<Record<string, NamedAction>> = {
  r: (viewer, name) => void viewer.remove(name),
  v: (viewer, name) => void viewer.change(name, { visible: false }),
  f: (viewer, name) => toggleOption(viewer, name, "optimized"),
  d: (viewer, name) => toggleOption(viewer, name, "difference"),
};

function toggleOption(viewer: Viewer, name: string, option: "optimized" | "difference"): void {
  const variable = viewOf(viewer.state.get()).variables.find((one) => one.name === name);
  if (variable !== undefined) {
    void viewer.change(name, { [option]: !variable[option] });
  }
}

function clickPlot(viewer: Viewer, { time, nearest }: ChartPoint, event: PointerEvent, heldKey: string): void {
  if (event.ctrlKey || event.metaKey) {
    void viewer.setReference(Math.round(time));
  } else if (event.shiftKey && nearest !== null) {
    KEY_ACTIONS[heldKey]?.(viewer, nearest.name);
  }
}

function describeCursor({ axes, window }: ChartScene, time: EpochMs): string {
  const values = axes
    .flatMap(({ series }) => series)
    .map((series) => `${series.name} ${readingAt(series, time, window).text} ${series.unit}`);
  return [formatStamp(time), ...values].join(". ");
}

export function Plot({ scene }: { readonly scene: ChartScene }) {
  const services = useServices();
  const { viewer, cursor, panned, plotLayout, now } = services;
  const isZooming = useViewerState((state) => state.isZooming);
  const isFollowing = useViewerState((state) => state.isAutoScrolling);
  const isLoading = useViewerState((state) => state.pendingRequests > 0);
  const isPanning = useStore(panned, (milliseconds) => milliseconds !== 0);
  const surface = useRef<HTMLDivElement>(null);
  const chart = useRef<Chart | null>(null);
  const heldKey = useHeldKey();
  const [speech, setSpeech] = useState("");
  const [hasFailed, setHasFailed] = useState(false);
  const speechTimer = useRef(0);

  useEffect(() => {
    const host = surface.current;
    if (host === null) {
      return undefined;
    }
    const created = createChart(
      host,
      {
        onLayout: (layout, scales) => plotLayout.set(() => ({ layout, scales })),
        onCursor: (point) => cursor.set(() => point),
        onPanning: (milliseconds) => {
          if (leavesPresent(viewOf(viewer.state.get()), milliseconds)) {
            viewer.leavePresent();
          }
          panned.set(() => milliseconds);
        },
        onPanned: (milliseconds) => {
          panned.set(() => 0);
          void viewer.panBy(milliseconds);
        },
        onSelected: (window) => void viewer.zoomTo(window),
        onClicked: (point, event) => clickPlot(viewer, point, event, heldKey.current),
        onFailed: (error) => {
          setHasFailed(true);
          viewer.notify("error", "Chart", `The chart could not be drawn, error ${describeError(error)}`);
        },
        onRecovered: () => setHasFailed(false),
      },
      { latestTime: now, formatCursor }
    );
    chart.current = created;
    return () => {
      created.destroy();
      chart.current = null;
      cursor.set(() => null);
      panned.set(() => 0);
      plotLayout.set(() => null);
    };
  }, [viewer, cursor, panned, plotLayout, now, heldKey]);

  const belongsToRound = useCallback(
    (next: ChartScene, drawn: ChartScene | null) => isFollowing && (isLoading || next.window !== drawn?.window),
    [isFollowing, isLoading]
  );
  const draw = useCallback((next: ChartScene): void => chart.current?.update(next), []);
  useCombinedChanges(scene, belongsToRound, draw);
  useEffect(() => chart.current?.setMode(isZooming ? "select" : "pan"), [isZooming]);
  useEffect(() => () => clearTimeout(speechTimer.current), []);
  useEffect(() => {
    if (!isZooming) {
      return undefined;
    }
    const stopZooming = (event: globalThis.KeyboardEvent): void => {
      const isMeantForDialog = document.querySelector("dialog[open]") !== null;
      if (event.key === "Escape" && !event.defaultPrevented && !isMeantForDialog) {
        viewer.toggleZooming();
      }
    };
    document.addEventListener("keydown", stopZooming);
    return () => document.removeEventListener("keydown", stopZooming);
  }, [isZooming, viewer]);

  const moveCursor = (direction: number): void => {
    const { start, end } = scene.window;
    const current = plotLayout.get();
    const width = current === null ? 1 : current.layout.right - current.layout.left;
    const from = cursor.get()?.time ?? end;
    const time = Math.min(end, Math.max(start, from + (direction * PIXELS_PER_KEY * (end - start)) / width));
    chart.current?.showCursor(time);
    clearTimeout(speechTimer.current);
    speechTimer.current = window.setTimeout(() => setSpeech(describeCursor(scene, time)), SPEECH_DELAY);
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === "Escape") {
      chart.current?.showCursor(null);
      return;
    }
    const direction = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (direction === undefined || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    event.preventDefault();
    if (event.shiftKey) {
      const layout = plotLayout.get()?.layout;
      chart.current?.nudge(direction * PAN_SHARE * (layout === undefined ? 0 : layout.right - layout.left));
    } else {
      moveCursor(direction);
    }
  };

  const modeClass = isPanning ? "panning" : isZooming ? "zooming" : "";
  return (
    <main className="plot">
      <div
        ref={surface}
        id="plot"
        className={`plot-surface ${modeClass}`}
        tabIndex={0}
        role="application"
        aria-label="Plot"
        aria-describedby="plot-help"
        onKeyDown={onKeyDown}
        onKeyUp={({ key }) => {
          if (KEYS_OF_PANNING.has(key)) {
            chart.current?.finishNudge();
          }
        }}
        onBlur={() => {
          chart.current?.finishNudge();
          chart.current?.showCursor(null);
        }}
        onContextMenu={(event) => {
          if (event.ctrlKey) {
            event.preventDefault();
          }
        }}
      />
      <AxisHeads scene={scene} />
      {scene.axes.length === 0 && !hasFailed && <EmptyPlot />}
      {hasFailed && (
        <div className="failure over-plot">
          <p>The chart could not be drawn.</p>
          <button type="button" className="button boxed" onClick={() => draw(scene)}>
            Try again
          </button>
        </div>
      )}
      <Readout scene={scene} />
      <p id="plot-help" className="hidden-text">
        Left and Right move the crosshair. Shift with Left or Right moves the window. The table below shows the values
        at the crosshair.
      </p>
      <p className="hidden-text" role="status">
        {speech}
      </p>
    </main>
  );
}

function EmptyPlot() {
  const hasVariables = useViewerState((state) => viewOf(state).variables.length > 0);
  const isLoading = useViewerState((state) => state.pendingRequests > 0);
  const text = isLoading ? "Loading" : hasVariables ? "No PV is shown" : "Search for a PV to plot it";
  return <p className="empty">{text}</p>;
}
