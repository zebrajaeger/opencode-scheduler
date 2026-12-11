import { afterEach, expect, test, vi } from "vitest";
import { Scheduler } from "../src/scheduler.js";
import { ChatMessages } from "../src/chat-messages.js";
import { ChatMessageStore } from "../src/chat-message-store.js";
import { chatFixture } from "./chat-messages.test.js";
import { sessionInfo } from "./helpers.js";

const cleanup: (() => void)[] = [];
afterEach(() => { cleanup.splice(0).forEach(close => close()); vi.useRealTimers(); });
async function fixture() {
  const f = await chatFixture(), scheduler = new Scheduler({}, () => 100);
  const runtime = new ChatMessages(f.store, f.host, () => 100, scheduler);
  cleanup.push(() => { runtime.close(); scheduler.close(); });
  return { ...f, scheduler, runtime };
}

test("dispatch saves admission identity before queued prompt and retains shared reservation", async () => {
  const { runtime, session, store, scheduler } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  vi.mocked(session.prompt).mockImplementation(async input => {
    expect(store.get(sent.id).admission?.messageID).toBe(input.id); expect(store.get(sent.id).transport).toBe("admitting");
    return { id: input.id!, sessionID: input.sessionID } as Awaited<ReturnType<typeof session.prompt>>;
  });
  runtime.wake(); await runtime.settled();
  expect(session.prompt).toHaveBeenCalledOnce(); expect(store.get(sent.id).transport).toBe("queued");
  expect(scheduler.reserveExternal({ ...store.owner, sessionID: "b" }, "other")).toBe(false);
});

test("busy or unknown target defers and cancellation before intent prevents submission", async () => {
  const { runtime, session, store } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  vi.mocked(session.get).mockResolvedValueOnce({ ...sessionInfo("b"), time: { created: 0, updated: 0, busy: 1 } });
  runtime.wake(); await runtime.settled(); expect(store.get(sent.id).transport).toBe("pending");
  expect(session.prompt).not.toHaveBeenCalled();
  await runtime.cancel("a", sent.id); runtime.wake(); await runtime.settled(); expect(session.prompt).not.toHaveBeenCalled();
});

test("missing and moved targets fail before admission; storage failure submits nothing", async () => {
  const { runtime, session, store, storage } = await fixture();
  const first = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  vi.mocked(session.get).mockRejectedValueOnce({ _tag: "Session.NotFoundError", sessionID: "b" });
  runtime.wake(); await runtime.settled(); expect(store.get(first.id).transport).toBe("failed");
  const second = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "two" });
  vi.mocked(storage.set).mockRejectedValueOnce(new Error("Disk")); runtime.wake(); await runtime.settled();
  expect(store.get(second.id).admission).toBeUndefined(); expect(session.prompt).not.toHaveBeenCalled();
});

test("final target revalidation rejects moves and cancellation races before intent", async () => {
  const { runtime, session, store } = await fixture();
  const first = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  vi.mocked(session.get).mockResolvedValueOnce(sessionInfo("b")).mockResolvedValueOnce(sessionInfo("b", "/moved"));
  runtime.wake(); await runtime.settled(); expect(store.get(first.id).transport).toBe("failed"); expect(session.prompt).not.toHaveBeenCalled();
  const second = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "two" });
  vi.mocked(session.get).mockImplementationOnce(async ({ sessionID }) => {
    await runtime.cancel("a", second.id); return sessionInfo(sessionID);
  });
  runtime.wake(); await runtime.settled(); expect(store.get(second.id).transport).toBe("cancelled"); expect(session.prompt).not.toHaveBeenCalled();
});

test("fast delivery and terminal events before acknowledgment persist once without inferring results", async () => {
  const { runtime, session, store } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", kind: "request", idempotencyKey: "one" });
  vi.mocked(session.prompt).mockImplementation(async input => {
    await runtime.event({ sessionID: "b", type: "succeeded", sequence: 1 });
    expect(store.get(sent.id).execution).toBeUndefined();
    await runtime.event({ sessionID: "b", type: "delivered", messageId: input.id!, sequence: 2 });
    await runtime.event({ sessionID: "b", type: "succeeded", sequence: 3 });
    await runtime.event({ sessionID: "b", type: "failed", sequence: 1 });
    return { id: input.id!, sessionID: input.sessionID } as Awaited<ReturnType<typeof session.prompt>>;
  });
  runtime.wake(); await runtime.settled();
  expect(store.get(sent.id)).toMatchObject({ transport: "delivered", execution: "succeeded" }); expect(runtime.results(sent)).toEqual([]);
  await runtime.event({ sessionID: "b", type: "failed", sequence: 3 }); expect(store.get(sent.id).execution).toBe("succeeded");
});

test("unrelated cancellation cannot release queue; exact cancellation can terminate before delivery", async () => {
  const { runtime, store } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" }); runtime.wake(); await runtime.settled();
  await runtime.event({ sessionID: "b", type: "cancelled", messageId: "unrelated" }); expect(store.get(sent.id).execution).toBeUndefined();
  await runtime.event({ sessionID: "b", type: "cancelled", messageId: store.get(sent.id).admission!.messageID }); expect(store.get(sent.id).execution).toBe("cancelled");
});

test.each(["interrupted", "failed"] as const)("delivery followed by %s records execution without automatic retry", async type => {
  const { runtime, store, session } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" }); runtime.wake(); await runtime.settled();
  await runtime.event({ sessionID: "b", type: "delivered", messageId: store.get(sent.id).admission!.messageID });
  await runtime.event({ sessionID: "b", type }); runtime.wake(); await runtime.settled();
  expect(store.get(sent.id).execution).toBe(type); expect(session.prompt).toHaveBeenCalledOnce();
});

test("definitive missing-target rejection fails but an ambiguous host error remains unresolved", async () => {
  const { runtime, store, session } = await fixture();
  const first = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  vi.mocked(session.prompt).mockRejectedValueOnce({ _tag: "Session.NotFoundError", sessionID: "b" });
  runtime.wake(); await runtime.settled(); expect(store.get(first.id).transport).toBe("failed");
  const second = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "two" });
  vi.mocked(session.prompt).mockRejectedValueOnce(new Error("Connection lost"));
  runtime.wake(); await runtime.settled(); expect(store.get(second.id).transport).toBe("unresolved");
  runtime.wake(); await runtime.settled(); expect(session.prompt).toHaveBeenCalledTimes(2);
});

test.each(["admitting", "queued", "delivered"] as const)("restart with %s handoff restores a barrier without replay or idle inference", async transport => {
  const { runtime, store, storage, host, session } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  await store.write(records => ({ record: { ...records[0]!, transport, admission: { messageID: "old-host", revision: 1, preparedAt: 100,
    accepted: transport !== "admitting", delivered: transport === "delivered" } }, result: undefined }));
  const restoredStore = new ChatMessageStore(storage, store.owner), scheduler = new Scheduler({}, () => 100);
  const restored = new ChatMessages(restoredStore, host, () => 100, scheduler); cleanup.push(() => { restored.close(); scheduler.close(); });
  await restored.activate(); await restored.settled();
  expect(restoredStore.get(sent.id).transport).toBe("unresolved"); expect(session.prompt).not.toHaveBeenCalled();
  await restored.event({ sessionID: "b", type: "idle" }); await restored.event({ sessionID: "b", type: "succeeded" });
  expect(restoredStore.get(sent.id).execution).toBeUndefined();
  expect(scheduler.reserveExternal({ ...store.owner, sessionID: "b" }, "new")).toBe(false);
  expect(scheduler.reserveExternal({ ...store.owner, sessionID: "other" }, "independent")).toBe(true);
});

test("restart before admission submits persisted pending work once", async () => {
  const { runtime, store, storage, host, session } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  const restoredStore = new ChatMessageStore(storage, store.owner), scheduler = new Scheduler({}, () => 100);
  const restored = new ChatMessages(restoredStore, host, () => 100, scheduler); cleanup.push(() => { restored.close(); scheduler.close(); });
  await restored.activate(); await restored.settled(); restored.wake(); await restored.settled();
  expect(restoredStore.get(sent.id).transport).toBe("queued"); expect(session.prompt).toHaveBeenCalledOnce();
});

test("pending recovery respects stale host busy timestamps until ordinary foreground work settles", async () => {
  const { runtime, store, storage, host, session } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  const restoredStore = new ChatMessageStore(storage, store.owner), scheduler = new Scheduler({}, () => 100);
  const restored = new ChatMessages(restoredStore, host, () => 100, scheduler);
  cleanup.push(() => { restored.close(); scheduler.close(); });
  vi.mocked(session.get).mockImplementation(async ({ sessionID }) => ({ ...sessionInfo(sessionID), outcome: "succeeded", time: { created: 0, updated: 1, busy: 20, idle: 10 } }));
  await restored.activate(); await restored.settled();
  expect(restoredStore.get(sent.id).transport).toBe("pending"); expect(session.prompt).not.toHaveBeenCalled();
  vi.mocked(session.get).mockImplementation(async ({ sessionID }) => ({ ...sessionInfo(sessionID), time: { created: 0, updated: 1, busy: 20, idle: 30 } }));
  await restored.event({ sessionID: "b", type: "idle" }); await restored.settled();
  expect(restoredStore.get(sent.id).transport).toBe("queued"); expect(session.prompt).toHaveBeenCalledOnce();
});

test("transient inspection backs off without deleting work or blocking another target", async () => {
  const { runtime, session, store } = await fixture();
  const first = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  const second = await runtime.send("a", { sessionID: "c", text: "Other", idempotencyKey: "two" });
  vi.mocked(session.get).mockImplementation(async ({ sessionID }) => { if (sessionID === "b") throw new Error("Temporary"); return sessionInfo(sessionID); });
  runtime.wake(); await runtime.settled(); expect(store.get(first.id).transport).toBe("pending"); expect(store.get(first.id).reason).toContain("Temporary");
  expect(store.get(second.id).transport).toBe("queued"); const calls = vi.mocked(session.get).mock.calls.length;
  runtime.wake(); await runtime.settled(); expect(session.get).toHaveBeenCalledTimes(calls);
});

test("stream loss makes outstanding handoffs inspectably unresolved and prevents cancellation bypass", async () => {
  const { runtime, store } = await fixture();
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" }); runtime.wake(); await runtime.settled();
  await runtime.failEventStream(); expect(store.get(sent.id).transport).toBe("unresolved");
  await expect(runtime.cancel("a", sent.id)).rejects.toThrow("before admission");
});

test("ambiguous admission storage write retains target barrier rather than resubmitting", async () => {
  const { runtime, store, storage, scheduler } = await fixture();
  await runtime.send("a", { sessionID: "b", text: "Review", idempotencyKey: "one" });
  vi.mocked(storage.set).mockRejectedValueOnce(new Error("Storage acknowledgment lost"));
  runtime.wake(); await runtime.settled();
  expect(scheduler.reserveExternal({ ...store.owner, sessionID: "b" }, "replacement")).toBe(false);
});
