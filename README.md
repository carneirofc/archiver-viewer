# Archiver Viewer

A web page to search, plot and export data stored in an [EPICS Archiver Appliance](https://epicsarchiver.readthedocs.io/en/latest/). It was made at CNPEM/LNLS for the Sirius accelerator, where it is in daily use.

![Four PVs over one hour, each unit in its own strip, with the table of PVs and their latest values below](./docs/public/media/overview-light.webp)

_PV names and values in this picture are fake._

`archiver-viewer-next` is the upstream project of Archiver Viewer: development, issues and new versions are here. It continues [lnls-sirius/archiver-viewer](https://github.com/lnls-sirius/archiver-viewer), where the viewer began and versions up to 1.5.2 were released. Links made with those versions still open the same view, and exports keep their format.

There is a preview of every change. The plan for the next versions is in [ROADMAP.md](./ROADMAP.md).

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

Archiver Viewer is available under the [GNU General Public License, version 3](./LICENSE).
