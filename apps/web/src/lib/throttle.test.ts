import { describe, expect, test } from "bun:test";
import { throttle } from "./throttle";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("throttle", () => {
  test("runs the first call immediately", () => {
    const calls: number[] = [];
    const t = throttle((n: number) => calls.push(n), 1000);
    t(1);
    expect(calls).toEqual([1]);
    t.cancel();
  });

  test("collapses calls inside the window into one trailing call with the newest value", async () => {
    const calls: number[] = [];
    const t = throttle((n: number) => calls.push(n), 60);
    t(1);
    t(2);
    t(3);
    // Nothing extra ran yet — the window is still open.
    expect(calls).toEqual([1]);
    await sleep(120);
    // Only the newest value survived.
    expect(calls).toEqual([1, 3]);
  });

  test("flush runs the pending call immediately", () => {
    const calls: number[] = [];
    const t = throttle((n: number) => calls.push(n), 10_000);
    t(1);
    t(2);
    t.flush();
    expect(calls).toEqual([1, 2]);
    t.cancel();
  });

  test("cancel drops the pending call", async () => {
    const calls: number[] = [];
    const t = throttle((n: number) => calls.push(n), 40);
    t(1);
    t(2);
    t.cancel();
    await sleep(80);
    expect(calls).toEqual([1]);
  });

  test("opens a new window after the wait time", async () => {
    const calls: number[] = [];
    const t = throttle((n: number) => calls.push(n), 40);
    t(1);
    await sleep(70);
    t(2);
    expect(calls).toEqual([1, 2]);
    t.cancel();
  });

  test("never writes more than once per window, however busy the caller is", async () => {
    const calls: number[] = [];
    const t = throttle((n: number) => calls.push(n), 60);
    // A drag/paint burst: dozens of calls inside one window.
    for (let i = 0; i < 50; i++) t(i);
    expect(calls).toEqual([0]);
    await sleep(80);
    // One trailing write for the whole burst.
    expect(calls).toEqual([0, 49]);
    t.cancel();
  });

  test("a call inside the window never runs before the window closes", async () => {
    const calls: number[] = [];
    const t = throttle((n: number) => calls.push(n), 60);
    t(1);
    await sleep(20);
    t(2);
    // The drag-end call is throttled too — it must not jump the queue.
    expect(calls).toEqual([1]);
    await sleep(70);
    expect(calls).toEqual([1, 2]);
    t.cancel();
  });
});
