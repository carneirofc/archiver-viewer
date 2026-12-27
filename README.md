# Archiver Viewer

A web page to search, plot and export data stored in an [EPICS Archiver Appliance](https://epicsarchiver.readthedocs.io/en/latest/). It was made at CNPEM/LNLS for the Sirius accelerator, where it is in daily use.

![Three PVs plotted over ten minutes, with the toolbar above the chart and the list of PVs below it](https://github.com/carneirofc/archiver-viewer-next/releases/download/v1.6.0-next.4/tooltip-cursor-preview.png)

_PV names and values in this picture are fake._

This repository is a fork of [lnls-sirius/archiver-viewer](https://github.com/lnls-sirius/archiver-viewer). It modernises the viewer in small, tested steps without breaking existing links, exports or deployments. Previews made here are not official releases of the original project. The plan is in [ROADMAP.md](./ROADMAP.md).

## Contents

- [Run it](#run-it)
- [Use it](#use-it)
- [Shared links](#shared-links)
- [Configuration and limits](#configuration-and-limits)
- [Troubleshooting](#troubleshooting)
- [Development](#development)
- [Contributing](#contributing)
- [Licence](#licence)

## Run it

You need network access to the CNPEM archiver to search and plot. Without it the page opens, but it has no data. See [Configuration and limits](#configuration-and-limits).

### Preview container

```bash
docker run --rm -p 8080:8080 ghcr.io/carneirofc/archiver-viewer:next
```

Open <http://127.0.0.1:8080>. The image is built for `linux/amd64`.

The `next` tag follows the latest preview. To stay on one version, replace `next` with a version from the [releases page](https://github.com/carneirofc/archiver-viewer-next/releases). Preview versions are named `1.6.0-next.N`, and their Git tags start with `v`, but the image tags do not.

### Preview archive

Every preview on the [releases page](https://github.com/carneirofc/archiver-viewer-next/releases) also has the built site as `.zip` and `.tar.gz`. Download one of them and `SHA256SUMS`, then check, extract and serve it. Replace `N` with the number of the preview:

```bash
sha256sum --check --ignore-missing SHA256SUMS
tar -xzf archiver-viewer-1.6.0-next.N.tar.gz
python3 -m http.server 8080 --directory archiver-viewer-1.6.0-next.N
```

Any web server that serves static files works. Opening `index.html` directly from disk does not.

### Build from source with Docker

This needs Git and Docker, but not Node.js. The image serves HTTPS and needs a certificate. For a local test, create a self-signed one:

```bash
git clone https://github.com/carneirofc/archiver-viewer-next.git
cd archiver-viewer
docker build -t archiver-viewer .

mkdir -p ../archiver-viewer-certs
openssl req -x509 -newkey rsa:2048 -nodes -days 365 -subj "/CN=localhost" \
  -keyout ../archiver-viewer-certs/nginx.key -out ../archiver-viewer-certs/nginx.crt

docker run --rm -p 8443:443 \
  -v "$PWD/../archiver-viewer-certs/nginx.crt:/etc/nginx/nginx.crt:ro" \
  -v "$PWD/../archiver-viewer-certs/nginx.key:/etc/nginx/nginx.key:ro" \
  archiver-viewer
```

Open <https://127.0.0.1:8443> and accept the browser warning about the certificate. Port 80 of this image only redirects to HTTPS on the default port, 443.

`docker-compose.yml` is used to publish images of the original project. It exposes only port 80 and mounts no certificate, so `docker compose up` alone does not give a working page.

## Use it

### Search and plot

1. Type a PV name in **Search ...** and press Enter. `*` matches any text and `?` matches one character, for example `FAKE:Demo-*`.
2. Select PVs in the list. **Optimize** and **Diff** can be set here or later.
3. Press **Ok**.

A search asks for at most 500 names. Paused PVs and PVs that are not scalar, such as waveforms, are left out of the list.

PVs with the same unit share a vertical axis. Below the chart, each PV has these controls:

| Control       | Effect                                                                                                                                                |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Coloured eye  | Hides or shows the PV. Hiding and then removing PVs that share an axis can fail ([#37](https://github.com/carneirofc/archiver-viewer-next/issues/37)) |
| **Diff?**     | Shows the difference from a reference value                                                                                                           |
| **Optimize?** | Asks the archiver for averaged data                                                                                                                   |
| **Remove**    | Removes the PV                                                                                                                                        |
| List icon     | Opens a table with the time, value, severity and status of each sample.                                                                               |

Each axis also has **Log** for a logarithmic scale and **Manual Y Limit** for fixed limits. Type a limit and press Enter.

### Choose the time range

The viewer opens with the last 10 minutes.

- **Presets**, from `1Y` to `30s`, set the length of the window.
- **Interval** sets any other length. Press Enter to apply a number; a new unit applies at once.
- **The date field** sets one side of the window. The list beside it chooses which side, **End** or **Start**, and presets keep that side fixed.
- **Backward** and **Forward** move by one window. **Now** moves the end to the present.

Times are shown in the time zone of the browser, with the day before the month.

Changing the window length turns on **Optimize?** for every PV, even when it is not needed ([#16](https://github.com/carneirofc/archiver-viewer-next/issues/16)). Clear it on a PV to get raw data.

### Zoom and pan

- **Pan:** drag the chart sideways. The window cannot go past the present.
- **Zoom:** press **Zoom**, then drag across the period you want. Zoom turns off after each use.

The result of a zoom is often shorter than the selection, because the viewer uses the longest preset that fits in it. With **End** selected, dragging from 11:03 to 11:05 shows 11:04 to 11:05 ([#47](https://github.com/carneirofc/archiver-viewer-next/issues/47)). Use the date field and **Interval** for an exact range.

### Optimised and difference data

**Optimised** data has fewer points. The archiver divides the window into bins, 800 by default, and the chart shows the average of each one. Short peaks can disappear, so use raw data to look for them. The search list proposes this option when it expects more than 800 samples.

**Difference** data is each value minus the value closest to the reference time. Set the reference in **Diff Time**, or hold Control and click the chart. All PVs use the same reference time.

### Tooltip

Point at a sample to see its time and value. **Show all in tooltip** adds a vertical line at the pointer, but it still lists only one PV ([#48](https://github.com/carneirofc/archiver-viewer-next/issues/48)). The browser remembers this choice for one day.

### Undo and redo

Undo works for one simple step, such as a new preset, a zoom or a removed PV. Longer sequences, and undo after a pan, do not return to the earlier view ([#39](https://github.com/carneirofc/archiver-viewer-next/issues/39)). Use the Back button of the browser and reload the page to open an earlier address.

### Auto scroll

**Auto scroll**, the car icon, moves the window to the present every 5 seconds. While it is on, zoom, export, undo, redo, **Backward**, **Now** and **Forward** do not work. Choosing a preset of `1h` or longer turns it off.

### Export

**Export as xlsx** saves `export.xlsx`, with one sheet for each PV and a **Sheet Info** sheet with their details. It contains the data on the chart, so an optimised PV exports averages and a difference PV exports differences.

Sheets are named after the PV, with `_` in place of `:`. Names longer than 31 characters are replaced by a number, which **Sheet Info** explains. Some PV names, such as those with `/`, stop the export without a message ([#38](https://github.com/carneirofc/archiver-viewer-next/issues/38)).

### Keyboard and mouse shortcuts

For the shortcuts with a letter, press Shift first, then the letter, then click near the line of the PV. Release the letter before Shift, or the viewer behaves as if it were still pressed ([#45](https://github.com/carneirofc/archiver-viewer-next/issues/45)).

| Shortcut              | Effect                                            |
| --------------------- | ------------------------------------------------- |
| Drag                  | Pan, or select a period when **Zoom** is on       |
| Control + click       | Set the reference time for difference data        |
| Shift + R + click     | Remove the closest PV                             |
| Shift + V + click     | Hide the closest PV                               |
| Shift + F + click     | Turn optimised data on or off for the closest PV  |
| Shift + D + click     | Turn difference data on or off for the closest PV |
| Enter in a text field | Search, or apply the interval or axis limit       |

The **i** button shows the click shortcuts in the viewer.

## Shared links

The address of the page describes the view: PVs, options, colours and times. Copy it to share or save the view. A PV that fails to load is removed from the address, so keep the original link if that happens ([#34](https://github.com/carneirofc/archiver-viewer-next/issues/34)).

### Readable form

Use this form to write a link by hand or in a script. This example has three PVs over one hour:

```text
http://127.0.0.1:8080/?pv=FAKE:Demo-Beam:Current&pv=optimized_800(FAKE:Toy-Vacuum:Pressure)&pv=FAKE:Demo-Beam:Position_diff__red&from=2024-03-10T14:00:00Z&to=2024-03-10T15:00:00Z&ref=2024-03-10T14:30:00Z
```

| Part                               | Meaning                                                                                            |
| ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| `pv=NAME`                          | A PV to plot. Repeat it for more PVs, but use each name only once                                  |
| `pv=optimized_N(NAME)`             | The same PV with optimised data in `N` bins                                                        |
| `pv=NAME_diff`                     | The same PV with difference data                                                                   |
| `pv=NAME__COLOR`                   | The colour of the line, such as `red`. Write `#` as `%23`, for example `NAME__%23ff0000`           |
| `pv=optimized_N(NAME)_diff__COLOR` | All options together, in this order                                                                |
| `from`, `to`                       | Start and end of the window. Without both, the link opens the last 10 minutes                      |
| `ref`                              | Reference time for difference data. When `to` is in the past, the default is the end of the window |

Write dates as `2024-03-10T14:00:00Z`, in UTC. A date and time without a time zone is read in the time zone of the browser. Always give both `from` and `to`: a link with only `from` does not open ([#40](https://github.com/carneirofc/archiver-viewer-next/issues/40)).

Every PV name works in the links that the viewer writes. In a link written by hand, `&` always separates parameters, and a name that ends in `_diff` or in `__` and a color is read as a name with that option.

### Compressed form

After loading a PV, the viewer replaces the address with a compressed one. It holds the same text, without the `?`, compressed with [lz-string](https://github.com/pieroxy/lz-string) in the `pvConfig` parameter. This link opens the same view as the example above:

```text
http://127.0.0.1:8080/?pvConfig=A4NwvAYggg0gogLgCIFMC2B7AtAIRQQzQQGEBXAJ3JQDsAXAMlDA2FoEs02AvFAEwH0AHAAZhACmjwEAFQwBPLADV8AY1KkiABSoBnHRRQBKRuEmJUmXAS0Ydbdhmr9ebAGav+-Kr3qvyGNDAAJmEggBYsYQBmLABGYWlYsIRRFOEALXpaDGDQiOi4hNiAVjS0zKpXXPDImPjE5KjhcqA
```

To compress a query yourself, run this in the project folder after `pnpm install`:

```bash
node -e 'console.log(require("lz-string").compressToEncodedURIComponent(process.argv[1]))' \
  'pv=FAKE:Demo-Beam:Current&from=2024-03-10T14:00:00Z&to=2024-03-10T15:00:00Z'
```

When a link has `pvConfig`, its other parameters are ignored.

## Configuration and limits

There are no settings yet. The archiver address, `ais-eng-srv-ca.cnpem.br`, is fixed in [src/data-access/impl.ts](./src/data-access/impl.ts). To use another archiver, change it there and build again. Issue [#28](https://github.com/carneirofc/archiver-viewer-next/issues/28) will make it configurable.

- The browser contacts the archiver, not the server of the page. The computer that opens the page needs access to it.
- The archiver is contacted with the protocol of the page: HTTP from an HTTP page, HTTPS from an HTTPS page.
- The page and the archiver usually have different addresses, so the archiver must allow requests from the page (CORS).
- PV details come from the main archiver or from `/archiver-beamlines` on the same host. Search and data use only the main address.

## Troubleshooting

| Problem                                                           | Cause and solution                                                                                                                                                                      |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The page opens, but a search shows a **Query PV** error           | The browser cannot get an answer from the archiver. Check the network, and see [Configuration and limits](#configuration-and-limits)                                                    |
| A PV is missing from the search results                           | It may be paused, not scalar, or after the first 500 names. Search for a more exact name                                                                                                |
| Nothing loads when `index.html` is opened from disk               | The viewer uses the protocol of the page to contact the archiver, and `file:` does not work. Use a web server                                                                           |
| `localhost` resets the connection when the preview runs in Podman | The container listens only on IPv4. Use `127.0.0.1` instead                                                                                                                             |
| The image built from source stops with `cannot load certificate`  | Mount `nginx.crt` and `nginx.key`, as shown in [Build from source with Docker](#build-from-source-with-docker)                                                                          |
| The browser warns about the certificate of `pnpm start`           | The development server uses a self-signed certificate. Accept it for local work                                                                                                         |
| `src/components/Footer/index.tsx` changes by itself               | `pnpm start` and `pnpm run build` write the version there. Undo it with `git restore src/components/Footer/index.tsx`                                                                   |
| The browser tests stop with `index.html not found`                | They test the files in `build`. Run `pnpm run build` first                                                                                                                              |
| The browser tests cannot use port 43170                           | Choose another one, for example `E2E_PORT=43171 pnpm run e2e`                                                                                                                           |
| One unit test fails, but passes when run again                    | Some tests depend on timing and can fail on a busy computer. Run the file alone, for example `pnpm test Controls` ([#49](https://github.com/carneirofc/archiver-viewer-next/issues/49)) |

Other known bugs are in the [Known bugs milestone](https://github.com/carneirofc/archiver-viewer-next/milestone/5).

## Development

### Set up

You need Git, Node.js 24, as set in [.node-version](./.node-version), and [pnpm](https://pnpm.io/installation). The pnpm version is set in [package.json](./package.json).

```bash
git clone https://github.com/carneirofc/archiver-viewer-next.git
cd archiver-viewer
pnpm install
pnpm start
```

Open <https://127.0.0.1:8080> and accept the self-signed certificate. The development server uses the real archiver.

### Commands

| Command                              | Effect                                                                                      |
| ------------------------------------ | ------------------------------------------------------------------------------------------- |
| `pnpm start`                         | Starts the development server with HTTPS on port 8080                                       |
| `pnpm run build`                     | Builds the site into `build` with [Vite](https://vite.dev)                                  |
| `pnpm test`                          | Runs the unit and integration tests                                                         |
| `pnpm test --coverage`               | Also writes a coverage report to `coverage`                                                 |
| `pnpm run e2e`                       | Runs the browser tests on `build`                                                           |
| `pnpm run e2e:compare-release 1.5.2` | Compares `build` with a released version                                                    |
| `pnpm run typecheck`                 | Checks the types of the application and its unit tests                                      |
| `pnpm run e2e:typecheck`             | Checks the types of the browser tests                                                       |
| `pnpm run bench`                     | Measures the speed of `build`, see [Benchmarks](#benchmarks)                                |
| `pnpm run bench:report`              | Compares two sets of measurements                                                           |
| `pnpm run bench:typecheck`           | Checks the types of the benchmark                                                           |
| `pnpm run format`                    | Formats all files with Prettier. `pnpm run format:check` only reports the ones that need it |
| `pnpm run lint`                      | Finds code problems. Existing ones are recorded, so only new ones fail                      |
| `pnpm run unused`                    | Finds import cycles, and files, exports and packages that nothing uses. Only new ones fail  |

`pnpm start` and `pnpm run build` change the version in `src/components/Footer/index.tsx`. Do not commit that change.

### Project structure

| Path              | Content                                                      |
| ----------------- | ------------------------------------------------------------ |
| `src/components`  | React components                                             |
| `src/controllers` | Actions of the toolbar and the PV list, link loading, export |
| `src/use-cases`   | Searching, plotting and exporting PVs                        |
| `src/entities`    | The chart, its time range, history and auto scroll           |
| `src/data-access` | Requests to the archiver                                     |
| `src/features`    | Redux state                                                  |
| `src/utility`     | Links, colours, units and other helpers                      |
| `src/tests`       | Unit and integration tests                                   |
| `e2e`             | Browser tests and the fake archiver they use                 |
| `bench`           | Speed measurements and their recorded results                |
| `scripts`         | Release comparison, test server and test summary             |
| `nginx`           | Web server settings of the `Dockerfile` image                |
| `.github/next`    | Preview image, release notes and evidence                    |

### Benchmarks

`bench` opens a built site in Chromium, with an archiver that answers at once with fake data, and measures the download, loading, tooltip, hiding, pan, zoom, auto scroll, search, the data table and the Excel export. The data sets go from 1 PV with 800 samples to 1 PV with a million, and up to 50 PVs.

```bash
pnpm run build
pnpm run bench --label my-change --only small,large
pnpm run bench:report baseline my-change
```

- `.cpu` is the processor time of the main thread, for one pointer move or one action. While it runs, the page cannot react. On a busy computer it can be several times as high, so close other programs and measure both builds one after the other. Each result file records the load average.
- `.wall` is the time until the page has finished, including waiting. It is only comparable on a quiet computer.
- An action counts as finished when the archiver has answered, nothing is drawn any more and no element has `aria-busy="true"`. The page must set that while a worker still prepares data.
- `--site` measures another folder, such as a released version. `--repeat` sets how many runs the median is taken from, 3 by default. A run that passes `--deadline`, 60 seconds by default, is reported as unfinished.

`bench/results/baseline` holds the numbers from before the rewrite. The large data sets need several minutes there, and the two largest do not finish within two minutes.

### Formatting

Run `pnpm run format` before you commit. Pull requests with unformatted files fail.

All files were reformatted in one commit. GitHub leaves it out of the blame view. To do the same locally:

```bash
git config blame.ignoreRevsFile .git-blame-ignore-revs
```

### Linting

The problems that existed when linting started are counted in `eslint-suppressions.json`, by file and rule. A new problem fails, and so does a count that is too high, so lower it after fixing one:

```bash
pnpm exec eslint . --prune-suppressions
```

[pre-commit](https://pre-commit.com/) can format and lint the changed files before each commit. Turn it on with `pre-commit install`.

### Import cycles and unused code

[Knip](https://knip.dev) finds both. What existed when it was added is recorded in `.knip-suppressions.json`. After removing some of it, update the list:

```bash
pnpm run unused --prune-suppressions
```

The list uses file paths, so moving a file makes its entries look new. In that case, run `pnpm run unused --suppress-all` and check that the difference contains only the move.

If Knip reports a package that is needed in a way it cannot see, add it to `ignoreDependencies` in `knip.json`.

### Tests

No test contacts the real archiver. The unit and integration tests use [Jest](https://jestjs.io/). Add part of a file name to run fewer of them, for example `pnpm test urlContract`.

The modules of the rewrite are tested with [Vitest](https://vitest.dev/) in `src/tests/app`, `archiver`, `chart`, `core`, `domain`, `export` and `link`. Run only those with `pnpm run test:modules`. The app does not use these modules yet.

CI fails if coverage falls below the limits in `jest.config.js` or `vitest.config.mjs`. Check it with `pnpm test --coverage`. When coverage grows, raise the limits.

The browser tests use [Playwright](https://playwright.dev/) with a fake archiver and fake PVs:

```bash
pnpm exec playwright install chromium
pnpm run build
pnpm run e2e
```

The report is `playwright-report/current/index.html`, and the screenshots are in `evidence/current`.

### Compare with a released version

```bash
pnpm run e2e:compare-release 1.5.2
```

This needs Docker or Podman to extract the site from the released image. It runs the same browser tests on the release and on `build`, compares their behaviour, then compares their screens pixel by pixel. Run `pnpm run build` first.

To compare behaviour, [compatibility.spec.ts](./e2e/compatibility.spec.ts) uses both builds in the same way. After each step it records the requests to the archiver, the address, the time range, the plotted PVs, the alerts and the errors. A difference fails the comparison unless [agreed-differences.json](./e2e/agreed-differences.json) lists it:

```json
{ "where": "scenario / step / field", "was": "in the release", "now": "in the build", "reason": "why it changed" }
```

The output of a failed comparison has these entries ready to copy, except for the reason. An entry that no longer applies also fails the comparison.

A test for a bug that the release still has must fail on the release and pass on `build`. Mark it with `test.fail`, as in [viewDataSpecialValues.spec.ts](./e2e/viewDataSpecialValues.spec.ts).

### Continuous integration

| Workflow                                         | Runs on                                       | What it does                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [test.yml](./.github/workflows/test.yml)         | Pull requests, pushes to `master`             | Checks the formatting, lints, finds import cycles and unused code, checks types, runs the tests with coverage, builds, and runs all browser tests on the build and on v1.5.2, and those of the build also in Firefox. The tests run even if a check fails. The reports are attached to the run |
| [security.yml](./.github/workflows/security.yml) | Pull requests, pushes to `next`, every Monday | Scans the code and the workflows with CodeQL. On pull requests, also fails if a new package has a known vulnerability rated high or critical                                                                                                                                                   |
| [next.yml](./.github/workflows/next.yml)         | Pushes to `next`                              | Does the same checks, then publishes the container and a prerelease                                                                                                                                                                                                                            |
| [publish.yml](./.github/workflows/publish.yml)   | New releases, but not previews                | Builds and pushes the image of the original project                                                                                                                                                                                                                                            |

A preview is published only if its tests and the comparison with v1.5.2 pass. Each one carries its evidence: the release page shows screens of both versions and a test summary, and `archiver-viewer-1.6.0-next.N-evidence.zip` has all screenshots, the browser reports and the coverage report.

## Contributing

1. Start a branch from `next`, the default branch. `master` mirrors the original project; a change meant for it starts from `master`, as explained in [ROADMAP.md](./ROADMAP.md#branches).
2. Keep each change to one topic, and add or update its tests.
3. Run `pnpm test`, `pnpm run build` and `pnpm run e2e`.
4. Write commit messages as [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), for example `fix: keep failed PVs in the link`.
5. Open a pull request to `next`.

Tests whose group title starts with `known bug` record what the viewer does today, even though it is wrong. They pass while the bug exists. To fix a bug, first change its test to expect the correct result and see it fail, then change the code and remove `known bug` from the title.

Report problems in the [issues](https://github.com/carneirofc/archiver-viewer-next/issues). Use fake PV names, such as `FAKE:Demo-Beam:Current`, in issues, tests and screenshots.

## Licence

Archiver Viewer is available under the [GNU General Public License, version 3](./LICENSE).
