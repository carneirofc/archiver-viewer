import { useLayoutEffect, useRef } from "react";
import { readingAt } from "../../app/scene";
import { dashOf } from "../../chart/paint";
import type { ChartScene } from "../../chart/scene";
import { useServices } from "../services";
import { useStore, useViewerState } from "../useStore";
import styles from "./readout.module.css";

const ROW_HEIGHT = 22;
const DISTANCE = 16;
const MARGIN = 4;

export function Readout({ scene }: { readonly scene: ChartScene }) {
  const { cursor, plotLayout } = useServices();
  const point = useStore(cursor, (current) => current);
  const plot = useStore(plotLayout, (current) => current);
  const isSingle = useViewerState((state) => state.isSingleTooltip);
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = box.current;
    if (element === null || point === null || plot === null) {
      return;
    }
    const { width, floor } = plot.layout;
    const isPastRight = point.x + DISTANCE + element.offsetWidth > width;
    const left = isPastRight ? point.x - DISTANCE - element.offsetWidth : point.x + DISTANCE;
    const top = Math.min(point.y + DISTANCE, floor - element.offsetHeight - MARGIN);
    const position = [left, top].map((edge) => `${Math.round(Math.max(MARGIN, edge))}px`);
    element.style.transform = `translate(${position.join(", ")})`;
  });

  if (point === null || plot === null) {
    return null;
  }
  const all = scene.axes.flatMap(({ series }) => series).sort((one, other) => one.number - other.number);
  const shown = isSingle ? all.filter(({ name }) => name === point.nearest?.name) : all;
  const fitting = Math.max(1, Math.floor((plot.layout.floor - 2 * ROW_HEIGHT) / ROW_HEIGHT));
  const listed = shown.slice(0, fitting);
  if (listed.length === 0) {
    return null;
  }
  return (
    <div ref={box} className={`${styles.readout} data`} aria-hidden="true" data-testid="readout">
      {listed.map((series) => (
        <div key={series.name}>
          <i
            style={{
              borderTopColor: series.color,
              borderTopStyle: dashOf(series.number).length > 0 ? "dashed" : "solid",
            }}
          />
          <b>
            {readingAt(series, point.time, scene.window).text} {series.unit}
          </b>
          <span className="quiet">
            {series.number} {series.name}
          </span>
        </div>
      ))}
      {listed.length < shown.length && <p className="quiet">and {shown.length - listed.length} more in the table</p>}
    </div>
  );
}
