# Changelog

Notable changes for people who use, install or develop Archiver Viewer.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html). Previews of the next version, `1.6.0-next.N`, have no section of their own: their changes are under Unreleased.

## [Unreleased]

Changes since 1.5.2.

### Added

- Every change to the viewer publishes a preview, as a container image and as an archive of the built site.
- A [documentation site](https://carneirofc.github.io/archiver-viewer-next/), built from `docs`, with pages for people who use, install or develop the viewer. The README is now a short start page.
- The full text of the licence. The project already declared GPLv3, but without a licence file.
- A new interface: each unit has its own strip in the chart, and **Separate axes** draws all of them in one plot instead.
- A table below the chart with the value of every PV at the crosshair, or at the end of the window.
- A dark theme, used at first, and a light one.
- The viewer brings its own typefaces, Geist and Geist Mono, so it looks the same on every computer and needs no internet for them. A zero has a slash, which sets it apart from the letter O in PV names.
- Keyboard control: `/` for the search, arrows for the crosshair, Shift and arrows for the window.
- A list of alerts, and a **Retry** button for a PV that failed to load.
- The line at the bottom says until when the data goes and how old it is. It also says how many PVs are not updated, and warns when the archiver answers but has no new sample of any PV.
- A PV that is not updated is marked in the table, with the time of its last update and a **Retry** button. Its line in the chart ends at that time.
- The time of a sample has its date, so an old value is seen as old.
- The licences of everything in the site, in `licences.txt` and behind the shortcuts button.
- `pnpm run lint` also runs Biome, which finds patterns that cost time or memory, such as `forEach` and `await` in a loop.
- `pnpm run e2e:real` tests the viewer in a browser with a real EPICS Archiver Appliance, which `pnpm run e2e:real:start` runs in containers.
- With more than eight PVs, the table has a filter for their names and a button that hides or shows the listed ones.
- **Retry all** in the line at the bottom loads every PV again that failed or is not updated.
- Each installation can set its title, icon, logos and archiver address in `custom/config.json`, without building the viewer again. With a mistake in the archiver address, the viewer asks no archiver.

### Changed

- The project is built with pnpm and Node.js 24 instead of npm and Node.js 16. Packages are installed from a lockfile, so every build uses the same versions.
- The site is built with Vite instead of webpack. Its code is now minified, and the container images compress it.
- `archiver-viewer-next` is now the upstream project of Archiver Viewer. It continues `lnls-sirius/archiver-viewer`, which released versions up to 1.5.2.
- The repository is now called `archiver-viewer-next`. Preview containers move from `ghcr.io/carneirofc/archiver-viewer`, which ends at `1.6.0-next.16`, to `ghcr.io/carneirofc/archiver-viewer-next`.
- Containers of releases after 1.5.2 also move there, from `ghcr.io/lnls-sirius/archiver-viewer`.
- The container of releases uses nginx 1.30 instead of 1.18, which no longer gets security fixes. It accepts only TLS 1.2 and 1.3.
- The viewer is much faster with much data and hardly changes with little. Compared with 1.5.2 on a laptop, one pointer move keeps the page busy for 8 ms instead of 370 ms with 100,000 samples, and for 7 ms instead of 16.6 s with a million. Loading 50 PVs with 2,000 samples each takes 0.4 s instead of 6.8 s, and 20 PVs with 50,000 samples each 0.9 s instead of 32 s. The first page is a 163 KB download instead of 1,026 KB. All results are in `bench/results`.
- Two things are slower: the Excel file of 100,000 samples takes 1.3 s instead of 1.1 s, although the page no longer freezes meanwhile, and with one PV of 800 samples some actions take 2 to 18 ms longer.
- The start and the end of the window are two date fields instead of one.
- A longer window turns on **Optimize?** only for PVs that expect more than 800 samples.
- Search lists the names first and their details afterwards. Waveforms are listed, but cannot be selected. A paused PV says so and can be selected, because the archiver still has its samples. The results are numbered. The rate in Hz follows the sampling method, and is empty when the archiver gives no period.
- View Data colours the row of a sample by its severity in tones that stay readable in both themes, and names the severity.
- View Data shows every decimal instead of four significant digits.
- The button that closes View Data says **Close** instead of **Fechar**.
- Lines too dark for the background are drawn lighter. The address keeps the chosen colour.
- **Export as xlsx** is unavailable while no PV is plotted.
- Dragging the chart into the past, or choosing dates, ends **Auto scroll** with a message.
- **Scripts that read the Excel file may have to change:** every time in it now ends with its offset from UTC, as in `04/03/2025, 14:00:00.000 -03:00` instead of `04/03/2025, 14:00:00.000`. Without it, the hour that the clocks repeat was written twice, and a file did not say its time zone. The export page of the docs says how to read these times.
- The preview container is built on the same nginx image as the container of releases, so both get the same security fixes. It still runs without root, on port 8080.

### Removed

- The calendar pop-up of the date fields. Dates are typed.

### Fixed

- Hundreds of PVs no longer block the page. With 300 PVs of 2,000 samples each, loading keeps it busy for 1.8 s instead of 19 s, and a drag of the chart for 1.4 s instead of 15 s, because lines that arrive are drawn together and only the rows in sight are in the table.
- The browser no longer refuses to change the address when hundreds of PVs load at once.
- The containers accept addresses of up to 64 KB. A link with hundreds of PVs could be too long for them.
- An Excel file can have 1,500,000 samples in all. A file with 800,000 failed with "Invalid array length". The file is now compressed, which makes it less than half as large.
- The samples kept in memory outside of the shown period have a limit for all PVs together.
- The numbers beside a crowded chart no longer cover other strips, numbers above 99 fit in their boxes, and the crosshair no longer hides the lines.
- The search says so when it lists only the first 500 names.
- **Auto scroll** no longer stops for every PV when one request has no answer. A request that takes too long is given up and reported, and each PV is updated on its own.
- **Auto scroll** also goes on after a longer period of a PV loads only in part. A request without an answer stayed open, and a few of them stopped every update until the page was loaded again.
- Many PVs, or a slow archiver, no longer keep some PVs from being loaded or updated. The viewer sends at most six requests at once, five of them for samples. The time that a request waits for its turn does not count towards giving it up. PVs that answer quickly go first. A request that takes much longer than usual can be cancelled to make room, and is sent again later.
- A PV is still updated when the archiver has nothing from before it was archived, for a longer period or at Diff Time.
- The warning that there is no new sample also appears when some PVs change rarely, are not loaded or answer slowly. It no longer appears while a PV that is behind may have newer samples, between two samples of a PV that rarely changes, or for a period that has ended.
- A PV that was never loaded is no longer counted as not updated as well.
- The chart no longer says "no data" while **Diff?** waits for the value at Diff Time.
- Just after midnight, the time of the last update of a PV has its clock time, and not only the date.
- Samples that reach the archiver up to a minute late appear during **Auto scroll**. **Now**, a period, a step, new dates and **Diff?** load the last hour again.
- A failed update no longer empties a PV with **Optimize?**, and no longer carries its last value on to the present.
- **Diff?** says so when the PV has no number at Diff Time, instead of showing the value itself.
- A value that is not zero is no longer shown as 0.
- A window that was hidden is updated as soon as it is seen again.
- View Data no longer breaks the page when a sample is `NaN` or infinite. It shows these samples, and shows a message if data cannot be displayed.
- **Show all in tooltip** shows every PV.
- Zoom shows exactly the selected period, one second at least.
- Undo and redo work for every step, also after a pan.
- The Back and Forward buttons of the browser show the address they go to, without reloading the page. This ends **Auto scroll** with a message, and **Undo** takes it back.
- A PV that fails to load stays in the list and in the address.
- A new PV no longer gets a colour that was chosen by hand for another PV.
- A link with only a start or only an end opens.
- A link that cannot be read, or a date in it, shows an alert. Before, the viewer opened empty or on the last ten minutes and said nothing.
- A PV without averages keeps **Diff?** when its link opens.
- The window of a link keeps its length when it is moved. Before, a link to 90 minutes became one hour with **Backward**, **Now**, **Forward**, new dates or **Auto scroll**.
- An export that cannot be written shows an alert that says why.
- Times in the Excel file have milliseconds with three digits: 5 ms is written `.005` instead of `.5`, which looks like half a second. Scripts that add the zeros themselves must stop doing so.
- One PV with a name that Excel does not accept, or two PVs that would share a sheet name, no longer stop the whole export. Such a PV gets its position in the list as the sheet name, and **Sheet Info** says which PV it is.
- An export that is started while data loads also waits for the period chosen in the meantime.
- An error in one part of the page no longer blanks the rest. The part says that it could not be shown and offers to try again. A chart that cannot be drawn is cleared instead of keeping the lines of an earlier period.
- Data also loads when the browser refuses to change the address.
- Alerts are no longer dropped when there are many.
- An empty text value leaves a gap in the chart instead of a zero.
- A PV whose name contains `__`, `_diff`, `optimized_`, `&` or `=` opens again from its own link. Links to all other PVs are written as before.
- A PV whose name contains `#`, `+`, `%`, `&` or another character with a meaning in addresses loads. The archiver got only a part of the name, or another one. Requests for all other names are sent as before.
- A PV whose text values contain the words "Bad Request" loads. The viewer took them for a refusal of the archiver.
- The **NELM** column in the Excel file has the number of elements of a PV. It was always empty.
- The search and the Excel file show the host name of a PV. It was always empty. The archiver knows none for PVs that hold an enum or a text.
- A reply that is not from the archiver, such as a login page, is no longer taken for the details of a PV: the second appliance is asked instead. A search that gets one says that the reply is malformed, instead of showing an error of the JSON parser.
- A link with a paused PV shows its archived samples. The archiver sends no details of a paused PV, which the viewer took for a failure. Its unit and precision are taken from the reply with its samples, and the cells of the Excel file for what is not known stay empty. Once the PV goes on, the next change of the period gets its details.
- The **NELM** column in the Excel file is also filled with archivers up to version 2.1, which call the number of elements NELM.
- A PV that has not connected since the archiver started has its unit and its precision. It had an axis of its own, without a unit.
- A PV that holds a structure (`DBR_V4_GENERIC_BYTES`) shows an alert that it cannot be drawn. **View Data** and the Excel file have its values, as JSON.
- With **Optimize?**, **View Data** and the Excel file have the newest average again. The archiver gives an average the time of the middle of its bin. When that was after the end of the window, the average was left out, and the value before it was repeated.
- With **Optimize?**, the chart and the table of PVs also show the newest average. The chart draws it at the end of the window, and the table gives its time as "until" that end. A window that ends in the future shows the average of now.
- One text with more than 32,767 characters, such as a large structure, no longer stops the whole export. Excel cannot hold it in one cell, so it is cut, the cell says so, and an alert names the PV.
- `pnpm run e2e:real` no longer fails by chance when the archiver has a sample in the first millisecond of the tested period.
- A login page or another page that a server sends instead of `custom/config.json` counts as a file that cannot be read, so no archiver is asked. Before, the viewer took the file for missing, and PV names and searches went to the archiver of its original site. The page of the viewer itself, which many servers send for a missing file, still counts as missing.
- A page that stays open while a new version is installed says that it is probably older and must be reloaded, when it can no longer load samples or export. Before, PVs were "Not loaded" and the export failed without a reason. When the server of the page does not answer, the alert says that instead.
- A reply that is too large for the browser, about 6.4 million raw samples in Chrome, is reported as such when a PV is updated or gets a longer period. The alert advises **Optimize?** or a shorter period. Before, it called the reply malformed. This is also so when the browser stops reading, as Chrome does after about 1 GB.
- The documented nginx example for an archiver behind the server of the page follows a changed address, starts while the name of the archiver is unknown, and waits as long as the viewer does. Servers that use the old example should take over the new one.
- `docker compose up --build` gives a working page. It builds the image from the source and takes the certificate from `../archiver-viewer-certs`, as the documentation describes. Before, it named an image of the earlier project, had no certificate and published only the port that redirects. The service `archiver-viewer-latest` and the file `.env` with a version are gone.
- Times in the Excel file have the same format in every browser, with the day before the month. In a browser with another language, the month could come first or the hours could end at 12.
- The alert of a PV that could not be loaded ends with the reason: the HTTP status of the server, no connection, a reply that is cut off, a login page, no answer in time, too much data for the browser, or no samples. Before, all of these looked the same.
- A PV shows its samples although its details fail to load or are slow. Before, it was "Not loaded" and its samples were dropped. Its unit and precision are taken from the reply with its samples until the details arrive. The viewer asks for them again after 30 seconds, and then less and less often. A PV that the archiver does not know is reported as before.
- The search says "Details could not be loaded" when the archiver failed or was too slow, and such a PV can be selected, because its samples may still arrive. Plotting it asks for the details again. Before, it could not be selected.
- A link with a PV that holds several values at a time, such as a waveform, shows an alert that the chart, **View Data** and the Excel file have only the first of them. Before, nothing said so.
- **Auto scroll** no longer makes the archiver read a long period of averages again and again. A PV with **Optimize?** on rests after a slow answer, for a minute at most and never longer than one average covers. With averages over a year that took 7 seconds, one PV kept the archiver busy for 70 % of the time, and now for 15 %. Short periods and PVs with quick answers are updated every 5 seconds as before.
- A line stops where the archiver lost its connection to the PV, and the table of PVs says "disconnected" or "not known" there. The last value was drawn through the gap as if it were current. View Data and the Excel file have the same samples as before.
- A PV without a new sample for much longer than usual, while others go on, has a note: "No new sample since 11:03:23". Beside live PVs, it looked as current as they did. The docs have the limits.
- A PV with a double quote or a backslash in its unit, such as `"Hg`, loads. The archiver sends its samples with a head that is not valid JSON.
- A start, an end or a Diff Time that does not exist, because the clocks go forward then, is refused with a message. It was changed to another time without one.
- Old data is no longer called recent when the clock of the computer is wrong. The viewer compares it with the clock of the server of the page. When they differ by more than a minute, a warning says so and the age of the data is not told. It is not told either when that server sends no time.

### Security

- SheetJS, which writes the Excel files, is updated from 0.18.5 to 0.20.3. The two known vulnerabilities of the old version affect programs that read Excel files, which the viewer does not do.
- The containers no longer tell the version of nginx, and send `X-Content-Type-Options: nosniff` with every answer, so a browser never takes a file for another type than the server says.

## 1.5.2 - 2026-08-19

### Fixed

- The tooltip no longer shows 0 for samples that have a value.

## 1.5.1 - 2026-08-06

### Changed

- The archiver is reached over HTTPS.

## 1.5.0 - 2026-08-06

### Changed

- Data comes from a single archiver address instead of separate online and offline ones.

## 1.4.4 - 2026-03-27

### Changed

- The message in the footer.

## 1.4.3 - 2025-08-20

### Added

- A compressed form of the shared link, which has room for more PVs.

## 1.4.2 - 2025-02-06

### Fixed

- The viewer no longer crashes in Chrome.

## 1.4.1 - 2025-02-06

### Fixed

- A PV that exists in only one of the two archivers no longer causes an error.
- Optimisation turns off for a PV when the archiver returns no optimised data.

## 1.4.0 - 2025-02-04

### Added

- Data is read from both the online and the offline archiver.

Earlier versions are not described here.

[unreleased]: https://github.com/carneirofc/archiver-viewer-next/compare/master...next
