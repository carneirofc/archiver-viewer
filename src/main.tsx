import "@fontsource-variable/geist/wght.css";
import "@fontsource-variable/geist-mono/wght.css";
import "./ui/styles/index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { browserAddress, cookiePreferences, downloadFile } from "./app/browser";
import { systemClock } from "./app/clock";
import { compareClocks, watchClocks } from "./app/clockCheck";
import { createFileExport } from "./app/exportFile";
import { type Installation, type ReadInstallation, readInstallation, reportProblems } from "./app/installation";
import { createSearch } from "./app/search";
import { viewOf } from "./app/state";
import { reportUnexpectedErrors } from "./app/unexpectedErrors";
import { createViewer } from "./app/viewer";
import { createMissingFileNotice, explainMissingFile } from "./app/viewerPage";
import { originalArchiver } from "./archiver/addresses";
import { createArchiver, createUnknownArchiver } from "./archiver/archiver";
import { createWorkerPool } from "./archiver/workerPool";
import { lengthOf } from "./core/timeWindow";
import { createExporter } from "./export/exporter";
import cnpemLogo from "./img/labLogo1.png";
import siriusLogo from "./img/labLogo2.png";
import { App } from "./ui/App";
import { ErrorBoundary } from "./ui/controls/ErrorBoundary";
import { plotStores } from "./ui/services";

const MOST_WORKERS = 4;
const workerCount = Math.min(MOST_WORKERS, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));

const fetchFile: typeof fetch = (input, init) => fetch(input, init);
const explain = (): Promise<string> => explainMissingFile(document, location.pathname, fetchFile);

const buildWorkbook = createExporter(
  () => new Worker(new URL("./export/export.worker.ts", import.meta.url), { type: "module" }),
  explain
);

const iconLink = document.querySelector<HTMLLinkElement>("link[rel=icon]");
const defaults: Installation = {
  title: document.title,
  icon: iconLink?.href ?? "",
  logos: [
    { name: "CNPEM", picture: cnpemLogo },
    { name: "LNLS Sirius", picture: siriusLogo },
  ],
  archiver: originalArchiver(location.protocol),
};

function start(read: ReadInstallation): void {
  const { installation } = read;
  document.title = installation.title;
  if (iconLink !== null) {
    iconLink.href = installation.icon;
  }
  const reportMissingFile = createMissingFileNotice(
    explain,
    (...alert) => viewer.notify(...alert),
    () => performance.now()
  );
  const loadSamples = createWorkerPool(
    workerCount,
    () => new Worker(new URL("./archiver/samples.worker.ts", import.meta.url), { type: "module" }),
    () => void reportMissingFile()
  );
  const viewer = createViewer({
    archiver:
      installation.archiver === null
        ? createUnknownArchiver()
        : createArchiver(installation.archiver, loadSamples, fetchFile),
    clock: systemClock,
    address: browserAddress,
    preferences: cookiePreferences,
  });
  reportUnexpectedErrors(window, viewer.notify);
  reportProblems(read, viewer.notify);
  const search = createSearch(viewer.archiver, viewer.notify, () => lengthOf(viewOf(viewer.state.get()).window));

  const root = document.getElementById("root");
  if (root === null) {
    throw new Error("The page has no root element");
  }
  createRoot(root).render(
    <StrictMode>
      <ErrorBoundary name="viewer" action={{ text: "Reload", run: () => location.reload() }}>
        <App
          services={{
            viewer,
            search,
            version: __VERSION__,
            installation,
            now: systemClock.now,
            clocks: watchClocks(() => compareClocks(location.pathname, fetchFile, systemClock.now), systemClock),
            exportFile: createFileExport(buildWorkbook, downloadFile, viewer.notify),
            ...plotStores(),
          }}
        />
      </ErrorBoundary>
    </StrictMode>
  );
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      viewer.catchUp();
    }
  });
  window.addEventListener("popstate", () => void viewer.visitAddress());
  void viewer.open();
}

void readInstallation(defaults, new URL("custom/", document.baseURI).href, fetchFile).then(start);
