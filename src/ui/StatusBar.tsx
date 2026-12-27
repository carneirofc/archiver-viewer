import { useEffect, useState } from "react";
import { describePicture } from "../app/pictureAge";
import type { Alert, AlertLevel } from "../app/state";
import { formatStamp } from "../domain/timestamp";
import { Dialog } from "./controls/Dialog";
import { useServices } from "./services";
import { useViewerState } from "./useStore";
import styles from "./statusBar.module.css";

const SEVERITY_OF_LEVEL: Readonly<Record<AlertLevel, number>> = { info: 0, warning: 1, error: 2 };

function AlertText({ alert: { level, title, message } }: { readonly alert: Alert }) {
  return (
    <span className="severity" data-severity={SEVERITY_OF_LEVEL[level]} title={`${title}: ${message}`}>
      {title}: {message}
    </span>
  );
}

const describePending = (count: number): string =>
  count === 0 ? "No requests pending" : `${count} ${count === 1 ? "request" : "requests"} pending`;

const AGE_PERIOD = 1000;

function PictureAge() {
  const { now } = useServices();
  const [time, setTime] = useState(now);
  useEffect(() => {
    const timer = setInterval(() => setTime(now()), AGE_PERIOD);
    return () => clearInterval(timer);
  }, [now]);
  const text = useViewerState((state) => describePicture(state, time)?.text ?? "");
  const warning = useViewerState((state) => describePicture(state, time)?.warning ?? null);
  return (
    <>
      {text !== "" && <p className={styles.pictureAge}>{text}</p>}
      <p role="status" className={styles.pictureWarning}>
        {warning !== null && (
          <span className="severity" data-severity="2">
            {warning}
          </span>
        )}
      </p>
    </>
  );
}

export function StatusBar() {
  const { version } = useServices();
  const alerts = useViewerState((state) => state.alerts);
  const pending = useViewerState((state) => state.pendingRequests);
  const [isOpen, setIsOpen] = useState(false);
  const latest = alerts.at(0);
  return (
    <footer className={styles.status}>
      <PictureAge />
      <p className={styles.alertLine} role="alert">
        {latest === undefined ? <span className="quiet">No alerts</span> : <AlertText alert={latest} />}
      </p>
      <button type="button" className="button" aria-haspopup="dialog" onClick={() => setIsOpen(true)}>
        Alerts ({alerts.length})
      </button>
      <p className="quiet" role="status">
        {describePending(pending)}
      </p>
      <p className="quiet">Version: {version}</p>
      {isOpen && (
        <Dialog title="Alerts" onClose={() => setIsOpen(false)}>
          <ul className={`${styles.alertLog} scroll`}>
            {alerts.length === 0 && <li className="quiet">No alerts in this session.</li>}
            {alerts.map((alert) => (
              <li key={alert.id}>
                <span className="data quiet">{formatStamp(alert.time)}</span> <AlertText alert={alert} />
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </footer>
  );
}
