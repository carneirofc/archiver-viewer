import { type ReactNode, useId } from "react";
import { roundedLimits, type Scale } from "../chart/scale";
import type { AxisScene, ChartScene } from "../chart/scene";
import type { AxisSettings } from "../domain/view";
import { DraftField } from "./DraftField";
import { useServices } from "./services";
import { useStore, useViewerState } from "./useStore";
import { viewOf } from "../app/state";

function parseLimit(text: string): number | null {
  const value = text.trim() === "" ? NaN : Number(text.replace(",", "."));
  return Number.isFinite(value) ? value : null;
}

const fits = ({ low, high, logarithmic }: AxisSettings): boolean =>
  (low === null || high === null || low < high) && (!logarithmic || ((low ?? 1) > 0 && (high ?? 1) > 0));

export function AxisHeads({ scene }: { readonly scene: ChartScene }) {
  const { plotLayout } = useServices();
  const plot = useStore(plotLayout, (current) => current);
  const isSeparate = plot?.layout.separate ?? scene.separate;
  return (
    <div className={isSeparate ? "heads" : "heads shared"}>
      {scene.axes.map((axis, index) => (
        <AxisHead key={axis.id} axis={axis} top={plot?.layout.lanes[index]?.laneTop ?? 0} scale={plot?.scales[index]} />
      ))}
    </div>
  );
}

interface AxisHeadProps {
  readonly axis: AxisScene;
  readonly top: number;
  readonly scale: Scale | undefined;
}

function AxisHead({ axis: { id, settings, series }, top, scale }: AxisHeadProps) {
  const { viewer } = useServices();
  const hasDifference = useViewerState((state) =>
    viewOf(state).variables.some(({ name, difference }) => difference && series.some((one) => one.name === name))
  );
  const { logarithmic, manual, low, high } = settings;

  const setManual = (isManual: boolean): void => {
    const isFirstTime = isManual && low === null && high === null && scale !== undefined;
    const limits = isFirstTime ? roundedLimits(scale) : {};
    viewer.changeAxis(id, { manual: isManual, ...limits });
  };

  const submitLimit = (side: "low" | "high", label: string) => (text: string) => {
    const value = parseLimit(text);
    if (value === null || !fits({ ...settings, [side]: value })) {
      const rule = logarithmic ? ", above zero for a log axis" : "";
      viewer.notify(
        "warning",
        label,
        `${label} of ${id} was not changed. Write a number that keeps yMin below yMax${rule}.`
      );
      return false;
    }
    viewer.changeAxis(id, { [side]: value });
    return true;
  };

  return (
    <div className="axis-head" style={{ top }} role="group" aria-label={`Axis ${id}`}>
      <span className="axis-unit data" title={id}>
        {id}
      </span>
      <Check isChecked={logarithmic} onChange={(isChecked) => viewer.changeAxis(id, { logarithmic: isChecked })}>
        Log
      </Check>
      <Check isChecked={manual} onChange={setManual}>
        Manual Y Limit
      </Check>
      {manual && (
        <span className="axis-limits">
          <DraftField
            placeholder="yMax"
            aria-label={`yMax of ${id}`}
            value={high === null ? "" : String(high)}
            onSubmit={submitLimit("high", "yMax")}
          />
          <DraftField
            placeholder="yMin"
            aria-label={`yMin of ${id}`}
            value={low === null ? "" : String(low)}
            onSubmit={submitLimit("low", "yMin")}
          />
        </span>
      )}
      {logarithmic && hasDifference && <span className="quiet">Values of zero or below are not drawn</span>}
    </div>
  );
}

interface CheckProps {
  readonly isChecked: boolean;
  readonly onChange: (isChecked: boolean) => void;
  readonly children: ReactNode;
}

export function Check({ isChecked, onChange, children }: CheckProps) {
  const id = useId();
  return (
    <span className="check">
      <input id={id} type="checkbox" checked={isChecked} onChange={(event) => onChange(event.target.checked)} />
      <label htmlFor={id}>{children}</label>
    </span>
  );
}
