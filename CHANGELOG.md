# Changelog

Notable changes for people who use, install or develop Archiver Viewer.

The format is based on [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html). Previews of the next version, `1.6.0-next.N`, have no section of their own: their changes are under Unreleased.

## [Unreleased]

Changes since 1.5.2.

### Added

- Every change to the viewer publishes a preview, as a container image and as an archive of the built site.
- A documentation site in `docs`. It is not published yet.
- The full text of the licence. The project already declared GPLv3, but without a licence file.

### Changed

- The project is built with pnpm and Node.js 24 instead of npm and Node.js 16. Packages are installed from a lockfile, so every build uses the same versions.
- The site is built with Vite instead of webpack. Its code is now minified, and the container images compress it.
- The repository is now called `archiver-viewer-next`. Preview containers move from `ghcr.io/carneirofc/archiver-viewer`, which ends at `1.6.0-next.16`, to `ghcr.io/carneirofc/archiver-viewer-next`.

### Fixed

- View Data no longer breaks the page when a sample is `NaN` or infinite. It shows these samples, and shows a message if data cannot be displayed.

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
