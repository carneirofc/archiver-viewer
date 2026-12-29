import { viewOf } from "../../app/state";
import type { EpochMs } from "../../core/timeWindow";
import { formatStamp, isSkippedByClocks, parseStamp } from "../../domain/timestamp";
import type { Anchor } from "../../domain/view";
import { DraftField } from "../controls/DraftField";
import { useServices } from "../services";
import { ToolButton } from "../controls/ToolButton";
import { useStore, useViewerState } from "../useStore";
import styles from "./time.module.css";

interface TimeFieldProps {
  readonly name: string;
  readonly title: string;
  readonly time: EpochMs;
  readonly onSubmit: (time: EpochMs) => void;
}

function TimeField({ name, title, time, onSubmit }: TimeFieldProps) {
  const { viewer, now } = useServices();
  const submit = (text: string): boolean => {
    const written = parseStamp(text);
    if (written === null || written > now()) {
      const rule = isSkippedByClocks(text)
        ? `${text.trim()} does not exist, because the clocks go forward at that time.`
        : "Write a past time as day/month/year hour:minute:second.";
      viewer.notify("warning", name, `${name} was not changed. ${rule}`);
      return false;
    }
    onSubmit(written);
    return true;
  };
  return (
    <label className={styles.stamp}>
      {name}
      <DraftField title={title} value={formatStamp(time)} onSubmit={submit} />
    </label>
  );
}

function EdgeField({
  anchor,
  name,
  title,
}: {
  readonly anchor: Anchor;
  readonly name: string;
  readonly title: string;
}) {
  const { viewer, panned } = useServices();
  const time = useViewerState((state) => viewOf(state).window[anchor]);
  const shift = useStore(panned, (milliseconds) => milliseconds);
  return (
    <TimeField
      name={name}
      title={title}
      time={time + shift}
      onSubmit={(written) => void viewer.moveEdge(anchor, written)}
    />
  );
}

function FixedChoice({ anchor, name }: { readonly anchor: Anchor; readonly name: string }) {
  const { viewer } = useServices();
  const isFixed = useViewerState((state) => viewOf(state).anchor === anchor);
  return (
    <label className="check">
      <input
        type="radio"
        name="fixed-edge"
        aria-label={`Fixed: ${name}`}
        checked={isFixed}
        onChange={() => viewer.setAnchor(anchor)}
      />
      Fixed
    </label>
  );
}

export function TimeRail() {
  const { viewer } = useServices();
  const reference = useViewerState((state) => viewOf(state).reference);
  const isAutoScrolling = useViewerState((state) => state.isAutoScrolling);
  return (
    <section className={styles.rail} aria-label="Time range">
      <div className={styles.stamp}>
        <EdgeField anchor="start" name="Start" title="Start timestamp" />
        <FixedChoice anchor="start" name="Start" />
      </div>
      <div className="button-group">
        <ToolButton icon="backward" name="Backward" tipAbove onClick={() => void viewer.step(-1)} />
        <ToolButton icon="now" name="Now" tipAbove onClick={() => void viewer.goToPresent()} />
        <ToolButton icon="forward" name="Forward" tipAbove onClick={() => void viewer.step(1)} />
        <ToolButton
          icon="auto"
          name="Auto scroll"
          tipAbove
          isPressed={isAutoScrolling}
          onClick={() => viewer.toggleAutoScroll()}
        />
      </div>
      <TimeField
        name="Diff Time"
        title="Diff timestamp"
        time={reference}
        onSubmit={(time) => void viewer.setReference(time)}
      />
      <div className={styles.stamp}>
        <FixedChoice anchor="end" name="End" />
        <EdgeField anchor="end" name="End" title="End timestamp" />
      </div>
    </section>
  );
}
