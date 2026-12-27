import { expect, test, vi } from "vitest";
import { createAddressWriter } from "../../app/addressWriter";
import { FakeAddress, FakeClock, NOW } from "./fakes";

function start() {
  const address = new FakeAddress("?0");
  const clock = new FakeClock(NOW);
  const replace = vi.spyOn(address, "replace");
  const view = { query: "?0" };
  const failures: unknown[] = [];
  const writer = createAddressWriter(
    address,
    clock,
    () => view.query,
    (error) => failures.push(error)
  );
  const correctTo = (query: string): void => {
    view.query = query;
    writer.correct();
  };
  return { address, clock, replace, view, writer, failures, correctTo };
}

test("hundreds of corrections at once are written twice, the last one included", async () => {
  const { address, clock, replace, correctTo } = start();
  for (let count = 1; count <= 300; count++) {
    correctTo(`?${count}`);
  }
  expect(address.entries).toEqual(["?1"]);
  await clock.pass(1000);
  expect(address.entries).toEqual(["?300"]);
  expect(replace).toHaveBeenCalledTimes(2);
});

test("a correction that waits is written before the next entry", () => {
  const { address, view, writer, correctTo } = start();
  correctTo("?1");
  correctTo("?2");
  writer.finishCorrection();
  view.query = "?3";
  writer.record();
  expect(address.entries).toEqual(["?2", "?3"]);
});

test("a correction that waits does not overwrite the address that was visited", async () => {
  const { address, clock, writer, correctTo } = start();
  correctTo("?1");
  correctTo("?2");
  address.entries.push("?visited");
  writer.forgetCorrection();
  await clock.pass(1000);
  expect(address.read()).toBe("?visited");
});

test("a browser that refuses the address is reported", () => {
  const { failures, replace, correctTo } = start();
  replace.mockImplementation(() => {
    throw new Error("Too many calls");
  });
  correctTo("?1");
  expect(failures).toEqual([new Error("Too many calls")]);
});
