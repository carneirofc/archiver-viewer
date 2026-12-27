import type { ChartTheme } from "../../chart/scene";

export const themeOf = (): ChartTheme => ({
  plot: "#131411",
  line: "#373932",
  divider: "#3a414b",
  edge: "#7a7e72",
  ink: "#eceee6",
  quietInk: "#aaaea2",
  severities: ["#aaaea2", "#f5b72e", "#ff5a4f", "#d5d8cd"],
  font: "12px monospace",
  strongFont: "600 12px monospace",
});
