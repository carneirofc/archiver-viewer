import { createContext, useContext } from "react";
import type { ChartTheme } from "../chart/scene";

export type ThemeName = "dark" | "light";

const STORAGE_KEY = "viewer-theme";

export function savedTheme(): ThemeName {
  try {
    return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function saveTheme(name: ThemeName): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, name);
    return true;
  } catch {
    return false;
  }
}

function readChartTheme(root: HTMLElement): ChartTheme {
  const style = getComputedStyle(root);
  const read = (name: string): string => style.getPropertyValue(name).trim();
  const font = `12px ${read("--font-data")}`;
  return {
    plot: read("--plot"),
    line: read("--line"),
    edge: read("--edge"),
    ink: read("--ink"),
    quietInk: read("--ink-2"),
    severities: [read("--ink-2"), read("--minor"), read("--major"), read("--invalid")],
    font,
    strongFont: `600 ${font}`,
  };
}

export interface Theme {
  readonly name: ThemeName;
  readonly chart: ChartTheme;
  readonly toggle: () => void;
}

export function applyTheme(name: ThemeName): ChartTheme {
  const root = document.documentElement;
  root.dataset.theme = name;
  saveTheme(name);
  return readChartTheme(root);
}

export const ThemeContext = createContext<Theme | null>(null);

export function useTheme(): Theme {
  const theme = useContext(ThemeContext);
  if (theme === null) {
    throw new Error("The interface is drawn without a theme");
  }
  return theme;
}
