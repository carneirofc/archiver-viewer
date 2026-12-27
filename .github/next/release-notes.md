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

This preview passed the browser tests. It opens the same links, sends the same requests and exports the same data as the released v1.5.2, except for the differences listed in [agreed-differences.json](https://github.com/${GITHUB_REPOSITORY}/blob/v${VERSION}/e2e/agreed-differences.json). `archiver-viewer-${VERSION}-evidence.zip` has every screenshot, the browser reports and the coverage report. PV names and values are fake.

|                         | v1.5.2                                                                                                                                                                | This preview                                                                                                                                                                 |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plain link              | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/plain-link-v1.5.2.png" width="420" alt="Plain link on v1.5.2">                        | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/plain-link-preview.png" width="420" alt="Plain link on this preview">                        |
| Compressed link         | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/compressed-link-with-options-v1.5.2.png" width="420" alt="Compressed link on v1.5.2"> | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/compressed-link-with-options-preview.png" width="420" alt="Compressed link on this preview"> |
| PVs added from a search | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/search-v1.5.2.png" width="420" alt="PVs added from a search on v1.5.2">               | <img src="https://github.com/${GITHUB_REPOSITORY}/releases/download/v${VERSION}/search-preview.png" width="420" alt="PVs added from a search on this preview">               |
