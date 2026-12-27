# Recorded results

Each folder holds the results of one build, one file per scenario. `baseline` is the released v1.5.2 and `instrument` is the new interface. Compare them with `pnpm run bench:report baseline instrument`.

They were recorded on 26 December 2026 on a laptop with an Intel Core i7-11800H, in Chromium without a window of 1600 × 1000 pixels:

- Every number is the median of 3 runs, each in a new browser.
- v1.5.2 and the new interface were measured in turn, scenario by scenario, so that both met the same conditions.
- The time limit of a run was 60 seconds, and 120 seconds for `many-large` and `huge`. A result with `unfinished` names the action that was not finished in time.
- Each file has the load average of the computer before and after. It was between 1.3 and 4.2 at the start of every scenario except `huge`, where it was 7. The processor has 16 threads.

The download size in `instrument/empty.json` was measured again after the logos returned to the header and the viewer got its own typefaces. The logos add 14 KB, and the typefaces with the new styles 53 KB. On an empty page `load.settled` is 0 when no task took longer than 50 ms, so it says little there.

These results replace earlier numbers that were too high, because other programs kept the computer busy: the load average reached 67. A pointer move on 100,000 samples was recorded as 1,078 ms, and takes 362 ms.

To record a build, run `pnpm run bench --label my-build`. Add `--site` for a folder other than `build`, and `--deadline 120` for the two largest data sets.
