# Archiver Viewer

A web page to search, plot and export data stored in an [EPICS Archiver Appliance](https://epicsarchiver.readthedocs.io/en/latest/). It was made at CNPEM/LNLS for the Sirius accelerator, where it is in daily use.

![Three PVs plotted over ten minutes, with the toolbar above the chart and the list of PVs below it](https://github.com/carneirofc/archiver-viewer-next/releases/download/v1.6.0-next.4/tooltip-cursor-preview.png)

_PV names and values in this picture are fake._

This repository is a fork of [lnls-sirius/archiver-viewer](https://github.com/lnls-sirius/archiver-viewer). It modernises the viewer in small, tested steps without breaking existing links, exports or deployments. Previews made here are not official releases of the original project. The plan is in [ROADMAP.md](./ROADMAP.md).

## Run it

```bash
docker run --rm -p 8080:8080 ghcr.io/carneirofc/archiver-viewer-next:next
```

Open <http://127.0.0.1:8080>. Searching and plotting need network access to the CNPEM archiver.

## Documentation

- [Use the viewer](https://carneirofc.github.io/archiver-viewer-next/use/search-and-plot/): search, time range, export, shared links and shortcuts.
- [Install and configure](https://carneirofc.github.io/archiver-viewer-next/install/run/): other ways to run it, the archiver it uses, and troubleshooting.
- [Develop](https://carneirofc.github.io/archiver-viewer-next/develop/set-up/): set up the project, its checks and tests, and how to propose a change.

The pages are written in [docs/content](./docs/content).

## Licence

`package.json` declares `GPLv3`, but there is no licence file in this repository.
