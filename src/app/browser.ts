import type { SaveFile } from "./exportFile";
import type { AddressBar, Preferences } from "./viewer";

const TOOLTIP_COOKIE = "singleTip";
const DAY_SECONDS = 86_400;
const DOWNLOAD_GRACE = 60_000;

export const browserAddress: AddressBar = {
  read: () => location.search,
  push: (query) => history.pushState(null, "", `${location.pathname}${query}`),
  replace: (query) => history.replaceState(null, "", `${location.pathname}${query}`),
};

function readCookie(name: string): string | undefined {
  const prefix = `${name}=`;
  return document.cookie
    .split("; ")
    .find((cookie) => cookie.startsWith(prefix))
    ?.slice(prefix.length);
}

export const cookiePreferences: Preferences = {
  isSingleTooltip() {
    const choice = readCookie(TOOLTIP_COOKIE) ?? "";
    return choice === "" || choice === "true";
  },
  setSingleTooltip(isSingle) {
    document.cookie = `${TOOLTIP_COOKIE}=${isSingle}; max-age=${DAY_SECONDS}; SameSite=Strict`;
  },
};

export const downloadFile: SaveFile = (file, name) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), DOWNLOAD_GRACE);
};
