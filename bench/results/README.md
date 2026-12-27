# Recorded results

Each folder holds the results of one build, one file per scenario. `baseline` is the released v1.5.2 and `instrument` is the new interface. Compare them with `pnpm run bench:report baseline instrument`.

They were recorded on 26 and 27 December 2026 on a laptop with an Intel Core i7-11800H, in Chromium without a window of 1600 × 1000 pixels:

- Every number is the median of 3 runs, each in a new browser.
- v1.5.2 and the new interface were measured in turn, scenario by scenario, so that both met the same conditions.
- The new interface is commit `681299e`. It follows the archiver in near real time, but does not have the typefaces and the final look yet.
- The time limit of a run was 120 seconds, and 60 seconds for auto scroll. A result with `unfinished` names the action that was not finished in time.
- Each file has the load average of the computer before and after. It was between 0.4 and 3.2 at the start of every scenario except `many-large` and `huge`. There it reached 7.7 and 11.2 for the new interface, because v1.5.2 had kept the computer busy just before. The processor has 16 threads.

Only the download size in `instrument/empty.json` is from a later version, with the typefaces and the final look. The logos add 14 KB, and the typefaces with the new styles 53 KB. On an empty page `load.settled` is 0 when no task took longer than 50 ms, so it says little there.

A result can vary with the state of the computer. In the first browser started after a pause, Chromium sometimes draws nothing for more than a second, with old and new versions alike. Repeat a scenario before trusting a single result that stands out.

To record a build, run `pnpm run bench --label my-build`. Add `--site` for a folder other than `build`, and `--deadline 120` for the two largest data sets.
