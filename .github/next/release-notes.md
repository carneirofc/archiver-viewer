Preview build of the modernised Archiver Viewer, made from commit `${GITHUB_SHA}`. It is not an official release of the original project.

### Run it with Docker

```bash
docker run --rm -p 8080:8080 ghcr.io/${GITHUB_REPOSITORY}:${VERSION}
```

Then open http://localhost:8080. Use the `next` tag instead of `${VERSION}` to follow the latest preview.

### Run it without Docker

Download `archiver-viewer-${VERSION}.zip` or `.tar.gz`, extract it and serve the folder with any web server, for example:

```bash
python3 -m http.server 8080 --directory archiver-viewer-${VERSION}
```

Opening `index.html` directly from disk does not work.

### Good to know

- Searching and plotting need network access to the CNPEM archiver. The app contacts it with the same protocol, HTTP or HTTPS, that serves the page.
- `SHA256SUMS` has the checksums of all archives.

### Evidence

This preview passed the browser tests and matched the screens of the released v1.5.2. `archiver-viewer-${VERSION}-evidence.zip` has every screenshot, the browser reports and the coverage report. PV names and values are fake.

|                        | v1.5.2                                                                                                                                                         | This preview                                                                                                                                                          |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Compressed link        | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/compressed-link-v1.5.2.png" width="420" alt="Compressed link on v1.5.2">       | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/compressed-link-preview.png" width="420" alt="Compressed link on this preview">       |
| Search results         | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/search-results-v1.5.2.png" width="420" alt="Search results on v1.5.2">         | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/search-results-preview.png" width="420" alt="Search results on this preview">         |
| Three PVs with tooltip | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/tooltip-cursor-v1.5.2.png" width="420" alt="Three PVs with tooltip on v1.5.2"> | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/tooltip-cursor-preview.png" width="420" alt="Three PVs with tooltip on this preview"> |
