# Roadmap

`archiver-viewer-next` is the upstream project of Archiver Viewer. It continues `lnls-sirius/archiver-viewer`, and modernises the viewer in small, tested steps without breaking what people use today.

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

Versions follow [Semantic Versioning](https://semver.org/). Version 1.5.2 is the last one released from `lnls-sirius/archiver-viewer`. Later versions are released here.

| Version           | Content                                                                                                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `1.6.0-next.N`    | A preview of every push to `next`, with the evidence of how it compares with v1.5.2, on the [releases page](https://github.com/carneirofc/archiver-viewer-next/releases) |
| `1.6.0`           | Milestones 1 to 4: same behaviour as 1.5.2, new toolchain and tests                                                                                                      |
| `1.6.x`           | Milestone 5: bug fixes                                                                                                                                                   |
| `1.7.0` and later | Milestones 6 and 7: refactoring, a configurable archiver address and upgrades                                                                                            |

No breaking release is planned.

## End of the comparison with v1.5.2

Every change is compared with v1.5.2, as long as people move from that version to this one. The comparison ends when both are true:

- `1.7.0` is released, so the refactoring and the upgrades were compared in full.
- The original site runs a version from this repository.

Then the approved pictures and the browser tests protect the behaviour alone. The recorded behaviour of v1.5.2, `agreed-differences.json` and the scripts that compare them are removed. The tests of links, requests and exports stay, because [those must keep working](#what-must-keep-working).

## Branches

- `next` is the default branch and collects finished work.
- `master` keeps the code of 1.5.2, as released from `lnls-sirius/archiver-viewer`. No work starts from it.
