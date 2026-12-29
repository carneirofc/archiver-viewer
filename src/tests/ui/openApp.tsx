import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, vi } from "vitest";
import { CLOCKS_AGREE, type ClockState } from "../../app/clockCheck";
import { createSearch } from "../../app/search";
import { viewOf } from "../../app/state";
import { createStore } from "../../app/store";
import { createViewer } from "../../app/viewer";
import { lengthOf } from "../../core/timeWindow";
import { App } from "../../ui/App";
import { plotStores, type Services } from "../../ui/services";
import { FakeAddress, FakeArchiver, FakeClock, FakePreferences, MINUTE, NOW, settled } from "../app/fakes";

export async function open(
  query: string,
  prepare: (archiver: FakeArchiver) => void = () => undefined,
  installation: Partial<Services["installation"]> = {}
) {
  const archiver = new FakeArchiver();
  prepare(archiver);
  const clock = new FakeClock(NOW);
  const viewer = createViewer({
    archiver,
    clock,
    address: new FakeAddress(query),
    preferences: new FakePreferences(),
  });
  const search = createSearch(viewer.archiver, viewer.notify, () => lengthOf(viewOf(viewer.state.get()).window));
  const exportFile = vi.fn(() => Promise.resolve());
  const services = {
    viewer,
    search,
    exportFile,
    version: "1.0.0",
    installation: { title: "Archiver Viewer", logos: [], ...installation },
    now: () => clock.now(),
    clocks: createStore<ClockState>(CLOCKS_AGREE),
    ...plotStores(),
  };
  render(<App services={services} />);
  await act(() => viewer.open());
  await waitFor(() => expect(services.plotLayout.get()).not.toBeNull());
  return {
    archiver,
    clock,
    viewer,
    services,
    startFollowing: () =>
      act(async () => {
        viewer.toggleAutoScroll();
        await settled();
      }),
    passTicks: async (count: number) => {
      for (let tick = 0; tick < count; tick++) {
        await act(() => clock.pass(5000));
      }
    },
    user: userEvent.setup(),
    view: () => viewOf(viewer.state.get()),
    minutes: () =>
      [viewOf(viewer.state.get()).window.start, viewOf(viewer.state.get()).window.end].map(
        (time) => (time - NOW) / MINUTE
      ),
  };
}

export const rowOf = (name: string): HTMLElement =>
  screen.getByText(name, { selector: "td[title]" }).closest("tr") as HTMLElement;
