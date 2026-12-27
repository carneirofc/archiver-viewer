import { useCallback, useEffect, useMemo, useState } from "react";
import { buildScene } from "../app/scene";
import { ChannelTable } from "./channels/ChannelTable";
import { CommandBar } from "./command/CommandBar";
import { PeriodBar } from "./time/PeriodBar";
import { Plot } from "./plot/Plot";
import { Region } from "./controls/Region";
import { type Services, ServicesContext } from "./services";
import { StatusBar } from "./StatusBar";
import { lookOf, onFontsLoaded, savedTheme, ThemeContext, useTheme } from "./theme";
import { TimeRail } from "./time/TimeRail";
import { useViewerState } from "./useStore";

export function App({ services }: { readonly services: Services }) {
  const [{ name, chart }, setLook] = useState(() => lookOf(savedTheme()));
  const toggle = useCallback(() => setLook((look) => lookOf(look.name === "dark" ? "light" : "dark")), []);
  useEffect(() => onFontsLoaded(() => setLook((look) => lookOf(look.name))), []);
  const theme = useMemo(() => ({ name, chart, toggle }), [name, chart, toggle]);
  return (
    <ServicesContext value={services}>
      <ThemeContext value={theme}>
        <Region name="toolbar">
          <CommandBar />
        </Region>
        <Region name="chart">
          <PlotOfViewer />
        </Region>
        <Region name="time range">
          <TimeRail />
        </Region>
        <Region name="row of periods">
          <PeriodBar />
        </Region>
        <Region name="table of PVs">
          <ChannelTable />
        </Region>
        <Region name="status line">
          <StatusBar />
        </Region>
      </ThemeContext>
    </ServicesContext>
  );
}

function PlotOfViewer() {
  const { chart } = useTheme();
  const history = useViewerState((state) => state.history);
  const series = useViewerState((state) => state.series);
  const hasSeparateAxes = useViewerState((state) => state.hasSeparateAxes);
  const scene = useMemo(
    () => buildScene({ history, series, hasSeparateAxes }, chart),
    [history, series, hasSeparateAxes, chart]
  );
  return <Plot scene={scene} />;
}
