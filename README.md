# Archiver Viewer

[![Read the documentation](https://img.shields.io/badge/docs-read-1f6feb)](https://carneirofc.github.io/archiver-viewer-next/)
[![Latest preview](https://img.shields.io/github/v/release/carneirofc/archiver-viewer-next?include_prereleases&label=preview)](https://github.com/carneirofc/archiver-viewer-next/releases)
[![State of the preview build](https://github.com/carneirofc/archiver-viewer-next/actions/workflows/next.yml/badge.svg?branch=next)](https://github.com/carneirofc/archiver-viewer-next/actions/workflows/next.yml)
[![State of the documentation build](https://github.com/carneirofc/archiver-viewer-next/actions/workflows/docs.yml/badge.svg?branch=next)](https://github.com/carneirofc/archiver-viewer-next/actions/workflows/docs.yml)

**[Documentation](https://carneirofc.github.io/archiver-viewer-next/)**

- [Use the viewer](https://carneirofc.github.io/archiver-viewer-next/use/search-and-plot/): search, time range, export, shared links and shortcuts.
- [Install and configure](https://carneirofc.github.io/archiver-viewer-next/install/run/): other ways to run it, the archiver it uses, and troubleshooting.
- [Develop](https://carneirofc.github.io/archiver-viewer-next/develop/set-up/): set up the project, its checks and tests, and how to propose a change.

A web page to search, plot and export data stored in an [EPICS Archiver Appliance](https://epicsarchiver.readthedocs.io/en/latest/). It was made at CNPEM/LNLS for the Sirius accelerator, where it is in daily use.

![Four PVs over one hour, each unit in its own strip, with the table of PVs and their latest values below](./docs/public/media/overview-light.webp)

## What it does

- **Plot many PVs at once.** Each unit has its own strip, or all of them share one plot.
- **Read exact values.** The table follows the crosshair, and every sample can be listed with its alarm state.
- **Know how fresh the data is.** The viewer says until when the data goes, and marks a PV that failed or stopped updating.
- **Share and export.** A link opens the same view for someone else, and the data exports to a spreadsheet.
- **Use the keyboard**, in a light or a dark theme.

|                                                                                                                                                              |                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| ![A crosshair on three strips, with the value of each PV at that time](./docs/public/media/tooltip-light.webp) <br> **Crosshair**: every value at one moment | ![Four PVs with different units drawn in one plot](./docs/public/media/shared-axes-light.webp) <br> **One plot**: compare shapes across units |
| ![A table of samples with minor alarms highlighted](./docs/public/media/samples-light.webp) <br> **Samples**: each value with its alarm                      | ![The same four PVs in the dark theme](./docs/public/media/overview-dark.webp) <br> **Dark theme**                                            |

_PV names and values in these pictures are fake._

`archiver-viewer-next` is the upstream project of Archiver Viewer: development, issues and new versions are here. It continues [lnls-sirius/archiver-viewer](https://github.com/lnls-sirius/archiver-viewer), where the viewer began and versions up to 1.5.2 were released. Links made with those versions still open the same view, and exports keep their format.

There is a preview after every change to the viewer. The plan for the next versions is in [ROADMAP.md](./ROADMAP.md). The documentation is written in [docs/content](./docs/content).

## Run it

```bash
docker run --rm -p 8080:8080 ghcr.io/carneirofc/archiver-viewer-next:next
```

Open <http://127.0.0.1:8080>. Searching and plotting need network access to the CNPEM archiver.

## Licence

Archiver Viewer is available under the [GNU General Public License, version 3](./LICENSE).
