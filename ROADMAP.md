# Roadmap

This fork modernises the Archiver Viewer in small, tested steps without breaking what people use today. Finished steps are proposed to the original project, `lnls-sirius/archiver-viewer`.

Progress is tracked in the [roadmap issue](https://github.com/carneirofc/archiver-viewer-next/issues/33) and the [milestones](https://github.com/carneirofc/archiver-viewer-next/milestones). This file describes the direction and changes only when the plan does.

## What must keep working

- Every shared or saved link, plain or compressed, opens the same view.
- The requests sent to the archiver keep their format.
- Excel exports keep their sheets and columns.
- The container keeps serving the application the same way.

A change that affects one of these needs its own issue and a major version.

## Milestones

|     | Milestone                                                                                         | Finished when                                                                                                     |
| --- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | [Toolchain and preview builds](https://github.com/carneirofc/archiver-viewer-next/milestone/1)    | A clean checkout builds and passes its tests, and every push to `next` publishes a preview                        |
| 2   | [Behaviour tests](https://github.com/carneirofc/archiver-viewer-next/milestone/2)                 | Links, archiver requests, chart, state, search and export are covered, known bugs included                        |
| 3   | [End-to-end and regression tests](https://github.com/carneirofc/archiver-viewer-next/milestone/3) | The new build passes the browser tests, behaves like v1.5.2 except for agreed differences, and looks as approved  |
| 4   | [Static analysis and CI gates](https://github.com/carneirofc/archiver-viewer-next/milestone/4)    | Lint, types, formatting and import cycles are checked on every pull request                                       |
| 5   | [Known bugs](https://github.com/carneirofc/archiver-viewer-next/milestone/5)                      | Each bug is fixed or accepted as intended                                                                         |
| 6   | [Refactoring](https://github.com/carneirofc/archiver-viewer-next/milestone/6)                     | Data access, state, chart and interface are separate modules with no import cycles                                |
| 7   | [Dependency upgrades](https://github.com/carneirofc/archiver-viewer-next/milestone/7)             | React and the build tools are on supported versions, Chart.js is replaced, and no critical vulnerability is known |

Milestones 1 to 3 come first, because they show whether later changes break anything. Milestone 4 can run beside them. Bugs, refactoring and upgrades start once the affected behaviour is tested.

Among the known bugs, those that lose or misrepresent data come first: [#34](https://github.com/carneirofc/archiver-viewer-next/issues/34), [#36](https://github.com/carneirofc/archiver-viewer-next/issues/36), [#35](https://github.com/carneirofc/archiver-viewer-next/issues/35) and [#38](https://github.com/carneirofc/archiver-viewer-next/issues/38).

## Versions

Versions follow [Semantic Versioning](https://semver.org/). The last original release is 1.5.2.

| Version           | Content                                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `1.6.0-next.N`    | A preview of every push to `next`, with the evidence of how it compares with v1.5.2, on the [releases page](https://github.com/carneirofc/archiver-viewer-next/releases) |
| `1.6.0`           | Milestones 1 to 4: same behaviour as 1.5.2, new toolchain and tests                                                                                                      |
| `1.6.x`           | Milestone 5: bug fixes                                                                                                                                                   |
| `1.7.0` and later | Milestones 6 and 7: refactoring, a configurable archiver address and upgrades                                                                                            |

No breaking release is planned.

## Branches

- `next` is the default branch and collects finished work.
- `master` mirrors the original project.
- A change meant for the original project starts from `master` and holds one topic. Fork-only files stay out of it: this file, `next.yml`, `.github/next` and the version in `package.json`.
