import { useCallback, useEffect, useMemo, useState } from "react";
import { buildScene } from "../app/scene";
import { ChannelTable } from "./ChannelTable";
import { CommandBar } from "./CommandBar";
import { PeriodBar } from "./PeriodBar";
import { Plot } from "./Plot";
import { type Services, ServicesContext } from "./services";
import { StatusBar } from "./StatusBar";
import { lookOf, onFontsLoaded, savedTheme, ThemeContext, useTheme } from "./theme";
import { TimeRail } from "./TimeRail";
import { useViewerState } from "./useStore";

export function App({ services }: { readonly services: Services }) {
  const [{ name, chart }, setLook] = useState(() => lookOf(savedTheme()));
  const toggle = useCallback(() => setLook((look) => lookOf(look.name === "dark" ? "light" : "dark")), []);
  useEffect(() => onFontsLoaded(() => setLook((look) => lookOf(look.name))), []);
  const theme = useMemo(() => ({ name, chart, toggle }), [name, chart, toggle]);
  return (
    <ServicesContext value={services}>
      <ThemeContext value={theme}>
        <CommandBar />
        <PlotOfViewer />
        <TimeRail />
        <PeriodBar />
        <ChannelTable />
        <StatusBar />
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
