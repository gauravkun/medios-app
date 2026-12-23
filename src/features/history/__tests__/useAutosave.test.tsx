import { act, renderHook } from "@testing-library/react-native";

import { useAutosave } from "@/features/history";
import { forgetUnsaved, saveSections, takeUnsaved } from "@/features/history/saves";

const mockShow = jest.fn();
jest.mock("@/components/toast", () => ({ useToast: () => ({ show: mockShow }) }));

const DELAY = 500;
type Send = (value: string) => Promise<void>;

const setup = (send: Send) =>
  renderHook(({ locked }: { locked: boolean }) => useAutosave(send, DELAY, locked), {
    initialProps: { locked: false },
  });
const wait = (ms = DELAY) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  jest.useFakeTimers();
  mockShow.mockClear();
});
afterEach(() => {
  forgetUnsaved();
  jest.useRealTimers();
});

it("sends only the newest value once typing stops", async () => {
  const send = jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined);
  const { result } = await setup(send);
  await act(async () => result.current.schedule("a"));
  await act(async () => result.current.schedule("ab"));
  expect(result.current.state).toBe("saving");
  await wait();
  expect(send.mock.calls).toEqual([["ab"]]);
  expect(result.current.state).toBe("saved");
});

it("never overlaps two saves, so an older one cannot land last", async () => {
  const finish: (() => void)[] = [];
  const send = jest.fn<Promise<void>, [string]>(() => new Promise((resolve) => finish.push(resolve)));
  const { result } = await setup(send);
  await act(async () => result.current.schedule("old"));
  await wait();
  await act(async () => result.current.schedule("new"));
  await wait();
  expect(send.mock.calls).toEqual([["old"]]);
  await act(async () => finish[0]());
  expect(send.mock.calls).toEqual([["old"], ["new"]]);
  expect(result.current.state).toBe("saving");
  await act(async () => finish[1]());
  expect(result.current.state).toBe("saved");
});

it("shows a failed save with the API's reason and sends the same text again on retry", async () => {
  const send = jest
    .fn<Promise<void>, [string]>()
    .mockRejectedValueOnce(Object.assign(new Error("Server is busy."), { status: 503 }))
    .mockResolvedValue(undefined);
  const { result } = await setup(send);
  await act(async () => result.current.schedule("text"));
  await wait();
  expect(result.current.state).toBe("error");
  expect(mockShow).toHaveBeenCalledWith("Not saved. Server is busy.", "error");

  let saved: boolean | undefined;
  await act(async () => {
    saved = await result.current.flush();
  });
  expect(saved).toBe(true);
  expect(send.mock.calls).toEqual([["text"], ["text"]]);
  expect(result.current.state).toBe("saved");
});

it("cancels a waiting save when the encounter is locked and shows it as not saved", async () => {
  const send = jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined);
  const { result, rerender } = await setup(send);
  await act(async () => result.current.schedule("too late"));
  await rerender({ locked: true });
  await wait(DELAY * 3);
  expect(send).not.toHaveBeenCalled();
  expect(result.current.state).toBe("error");
  await act(async () => expect(await result.current.flush()).toBe(false));
  expect(send).not.toHaveBeenCalled();
});

it("still saves the last change when the screen is closed before the delay ends", async () => {
  const send = jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined);
  const { result, unmount } = await setup(send);
  await act(async () => result.current.schedule("last words"));
  await unmount();
  await wait();
  expect(send.mock.calls).toEqual([["last words"]]);
});

describe("a section of an encounter", () => {
  const refusal = Object.assign(new Error("Encounter is completed"), { status: 409 });
  const visit = (send: Send, locked = false) =>
    renderHook(
      (props: { locked: boolean }) =>
        useAutosave(send, DELAY, props.locked, {
          record: "exam/e1",
          label: "Examination",
          hub: "e1",
          href: "/history/e1/exam",
          ready: true,
          restore: () => {},
        }),
      { initialProps: { locked } },
    );
  const named = async () => (await saveSections("e1")).map((x) => x.label);

  /** Typed while the encounter was completed elsewhere, and left. */
  const leaveRefused = async (send: Send) => {
    const { result, unmount } = await visit(send);
    await act(async () => result.current.schedule("Warfarin 3 mg"));
    await unmount();
    await wait();
  };

  it("keeps a refused change over every visit, names it, and sends it only when the doctor saves again", async () => {
    const send = jest.fn<Promise<void>, [string]>().mockRejectedValue(refusal);
    await leaveRefused(send);
    expect(await named()).toEqual(["Examination"]);
    for (const locked of [true, true, false, false]) {
      const { result, unmount } = await visit(send, locked);
      expect(result.current.lost).toEqual({ value: "Warfarin 3 mg" });
      expect(await named()).toEqual(["Examination"]);
      // A document or PDF is made from the saved version, which is what the screen shows.
      await act(async () => expect(await result.current.flush()).toBe(true));
      await unmount();
      await wait();
      expect(await named()).toEqual(["Examination"]);
    }
    expect(send).toHaveBeenCalledTimes(1);

    send.mockResolvedValue(undefined);
    const { result } = await visit(send);
    await act(async () => result.current.schedule("Warfarin 2 mg"));
    await wait();
    expect(send).toHaveBeenLastCalledWith("Warfarin 2 mg");
    expect(await named()).toEqual([]);
  });

  it("keeps a refused change when the addendum starts while the screen is open", async () => {
    const send = jest.fn<Promise<void>, [string]>().mockRejectedValue(refusal);
    const { result, rerender, unmount } = await visit(send);
    await act(async () => result.current.schedule("Warfarin 3 mg"));
    await rerender({ locked: true });
    await rerender({ locked: false });
    expect(result.current.lost).toEqual({ value: "Warfarin 3 mg" });
    expect(await named()).toEqual(["Examination"]);
    await unmount();
    await wait();
    expect(send).not.toHaveBeenCalled();
    expect(await named()).toEqual(["Examination"]);
  });

  it("opened again while its first screen is still open below: a refused change is shown there too", async () => {
    const send = jest.fn<Promise<void>, [string]>().mockRejectedValue(refusal);
    const first = await visit(send);
    await act(async () => first.result.current.schedule("Warfarin 3 mg"));
    await first.rerender({ locked: true });
    const second = await visit(send, true);
    expect(second.result.current.lost).toEqual({ value: "Warfarin 3 mg" });
    expect(await named()).toEqual(["Examination"]);
    await second.unmount();
    await first.unmount();
    await wait();
    expect(send).not.toHaveBeenCalled();
    expect(await named()).toEqual(["Examination"]);
    expect((await visit(send)).result.current.lost).toEqual({ value: "Warfarin 3 mg" });
  });

  it("does not take a change from an open screen that can still save it", async () => {
    const send = jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined);
    const first = await visit(send);
    await act(async () => first.result.current.schedule("Warfarin 3 mg"));
    expect((await visit(send)).result.current.lost).toBeNull();
    await wait();
    expect(send.mock.calls).toEqual([["Warfarin 3 mg"]]);
    expect(await named()).toEqual([]);
  });

  it("dismiss lets go of a refused change, but not of what was typed since", async () => {
    const send = jest.fn<Promise<void>, [string]>().mockRejectedValue(refusal);
    await leaveRefused(send);
    const { result, unmount } = await visit(send);
    await act(async () => result.current.schedule("Warfarin 2 mg"));
    await act(async () => result.current.dismiss("another change"));
    expect(result.current.lost).toEqual({ value: "Warfarin 3 mg" });
    await act(async () => result.current.dismiss("Warfarin 3 mg"));
    expect(result.current.lost).toBeNull();
    await unmount();
    await wait();
    expect(send).toHaveBeenLastCalledWith("Warfarin 2 mg");
    expect(await named()).toEqual(["Examination"]);
    const next = await visit(send);
    await act(async () => next.result.current.dismiss("Warfarin 2 mg"));
    expect(await named()).toEqual([]);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("amend changes what is kept of a refused change and sends nothing", async () => {
    const send = jest.fn<Promise<void>, [string]>().mockRejectedValue(refusal);
    await leaveRefused(send);
    const second = await visit(send);
    await act(async () => second.result.current.amend("Warfarin 3 mg, INR 2"));
    await wait();
    await second.unmount();
    await wait();
    expect(send).toHaveBeenCalledTimes(1);
    expect((await visit(send)).result.current.lost).toEqual({ value: "Warfarin 3 mg, INR 2" });
  });

  it("sends nothing more after the session ended", async () => {
    const send = jest.fn<Promise<void>, [string]>().mockResolvedValue(undefined);
    const { result, unmount } = await visit(send);
    await act(async () => result.current.schedule("typed by doctor A"));
    forgetUnsaved(); // sign-out
    await unmount();
    await wait(DELAY * 3);
    expect(send).not.toHaveBeenCalled();
    expect(takeUnsaved("exam/e1")).toEqual([]);
  });

  it("does not tell the next doctor about a save of the session before", async () => {
    let fail!: (e: Error) => void;
    const send = jest.fn<Promise<void>, [string]>(() => new Promise((_, reject) => (fail = reject)));
    const { result, unmount } = await visit(send);
    await act(async () => result.current.schedule("typed by doctor A"));
    await unmount(); // its save is running now
    forgetUnsaved();
    await act(async () => fail(new Error("Failed to fetch")));
    await wait();
    expect(mockShow).not.toHaveBeenCalled();
  });

  it("leaves the message to the sign-in page when a save finds the session ended", async () => {
    const send = jest
      .fn<Promise<void>, [string]>()
      .mockRejectedValue(Object.assign(new Error("Session expired"), { status: 401 }));
    const { result } = await visit(send);
    await act(async () => result.current.schedule("typed by doctor A"));
    await wait();
    expect(send).toHaveBeenCalledTimes(1);
    expect(mockShow).not.toHaveBeenCalled();
  });
});
