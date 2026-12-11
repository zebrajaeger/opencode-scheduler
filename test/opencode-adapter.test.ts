import { afterEach, expect, test, vi } from "vitest";
import { Location } from "@opencode/schema/location";
import { Project } from "@opencode/schema/project";
import { AbsolutePath } from "@opencode/schema/schema";
import { SessionMessage } from "@opencode/schema/session-message";
import { createHost, normalizeEvent, setup, type SetupContext } from "../src/opencode-adapter.js";
import { deferred, sessionHostFixture, sessionInfo } from "./helpers.js";
import { MissingSessionError } from "../src/scheduler.js";
import { Agent } from "@opencode/schema/agent";
import { Session } from "@opencode/schema/session";
import { Tool } from "@opencode/schema/tool";
import { memoryStorage, record } from "./automation-store.test.js";
import { AutomationStore } from "../src/automation-store.js";
import { hostFixture } from "./automation-host.test.js";
import { ChatMessageStore } from "../src/chat-message-store.js";
import { message } from "./chat-message.test.js";

afterEach(() => vi.useRealTimers());

test("host sends only queued prompt fields and preserves session agent/model defaults", async () => {
  const session = sessionHostFixture();
  const host = createHost({ session });
  const owner = { sessionID: "s1", projectID: "p1", directory: "/project" };
  const id = SessionMessage.ID.create();
  await host.prompt(owner, id, "Check container", "timer1");
  expect(session.prompt).toHaveBeenCalledExactlyOnceWith({
    sessionID: "s1", id, text: "Check container", delivery: "queue",
    metadata: { scheduler: { timerId: "timer1", source: "zebrajaeger.opencode-scheduler" } },
  });
  expect(vi.mocked(session.prompt).mock.calls[0]![0]).not.toHaveProperty("resume");
  expect(vi.mocked(session.prompt).mock.calls[0]![0]).not.toHaveProperty("model");
  expect(vi.mocked(session.prompt).mock.calls[0]![0]).not.toHaveProperty("agent");
});

function setupFixture(directory: string) {
  const tools: ReturnType<typeof import("../src/tools.js").timerTools> = [];
  const calls: string[] = [];
  const dispose = vi.fn(async () => {});
  const { session } = hostFixture();
  vi.mocked(session.get).mockImplementation(async input => sessionInfo(input.sessionID, directory));
  const ctx: SetupContext = {
    location: new Location.Info({ directory: AbsolutePath.make(directory),
      project: { id: Project.ID.make("p1"),
        directory: AbsolutePath.make(directory), canonical: AbsolutePath.make(directory) } }),
    options: {}, session, storage: memoryStorage().storage,
    agent: {} as SetupContext["agent"], model: {} as SetupContext["model"],
    event: { subscribe: options => {
      calls.push("subscribe");
      return { async *[Symbol.asyncIterator]() {
        const done = deferred<void>();
        if (options?.signal?.aborted) done.resolve();
        else options?.signal?.addEventListener("abort", () => done.resolve(), { once: true });
        await done.promise;
      } };
    } },
    tool: { transform: async edit => {
      calls.push("tools");
      edit({ add: tool => tools.push(tool), list: () => [], get: () => undefined,
        namespace: () => {}, update: () => {}, remove: () => {} });
      return { dispose };
    } },
  };
  return { ctx, tools, calls, dispose };
}

test("setup subscribes before registration and each location receives one independent tool set", async () => {
  const first = setupFixture("/first");
  const second = setupFixture("/second");
  const closeFirst = await setup(first.ctx);
  const closeSecond = await setup(second.ctx);
  expect(first.calls).toEqual(["subscribe", "tools"]);
  expect(first.tools).toHaveLength(18);
  expect(second.tools).toHaveLength(18);
  await closeFirst(); await closeFirst(); await closeSecond();
  expect(first.dispose).toHaveBeenCalledTimes(1);
  expect(second.dispose).toHaveBeenCalledTimes(1);
});

test("invalid configuration fails setup before any registration", async () => {
  const fixture = setupFixture("/project");
  await expect(setup({ ...fixture.ctx, options: { minimumSpacingSeconds: 1 } })).rejects.toThrow("minimumSpacingSeconds");
  expect(fixture.tools).toEqual([]);
});

test.each([
  [undefined, undefined, "idle"], [10, undefined, "busy"], [20, 10, "busy"],
  [10, 20, "idle"], [10, 10, "unknown"],
] as const)("session timestamps busy=%s idle=%s reconcile to %s", async (busy, idle, expected) => {
  const session = sessionHostFixture();
  const info = sessionInfo("s1");
  if (busy !== undefined) info.time.busy = busy;
  if (idle !== undefined) info.time.idle = idle;
  vi.mocked(session.get).mockResolvedValue(info);
  expect((await createHost({ session }).inspect({ sessionID: "s1", projectID: "p1", directory: "/project" })).state).toBe(expected);
});

test("retry status is busy and durable sequence is retained", () => {
  expect(normalizeEvent({ type: "session.status", id: "evt_status", created: 1,
    data: { sessionID: "s1", status: { type: "retry", attempt: 1, message: "Retry", next: 100 } } })).toEqual({ sessionID: "s1", type: "busy" });
  expect(normalizeEvent({ type: "session.execution.succeeded", id: "evt_terminal", created: 2,
    durable: { aggregateID: "s1", seq: 7, version: 1 }, data: { sessionID: "s1" } })).toEqual({ sessionID: "s1", type: "succeeded", sequence: 7 });
});

test("only exact official Session.NotFoundError for the owner becomes deletion", async () => {
  const session = sessionHostFixture();
  const host = createHost({ session });
  const owner = { sessionID: "s1", projectID: "p1", directory: "/project" };
  vi.mocked(session.get).mockRejectedValue({ _tag: "Session.NotFoundError", sessionID: "s1" });
  await expect(host.inspect(owner)).rejects.toBeInstanceOf(MissingSessionError);
  const transient = new Error("Timeout");
  vi.mocked(session.get).mockRejectedValue(transient);
  await expect(host.inspect(owner)).rejects.toBe(transient);
});

test("unload closes event consumer and timeouts without awaiting pending host inspection", async () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  const fixture = setupFixture("/project");
  const inspection = deferred<ReturnType<typeof sessionInfo>>();
  vi.mocked(fixture.ctx.session.get).mockReturnValue(inspection.promise);
  const close = await setup(fixture.ctx);
  await fixture.tools[0]!.execute({ mode: "once", prompt: "Check", delaySeconds: 30 }, {
    sessionID: Session.ID.create(), agent: Agent.ID.make("build"), messageID: SessionMessage.ID.create(),
    id: Tool.CallID.make("call"), signal: new AbortController().signal, progress: async () => {},
  });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fixture.ctx.session.get).toHaveBeenCalledTimes(1);
  await close();
  expect(vi.getTimerCount()).toBe(0);
  inspection.reject(new Error("Late host failure"));
  await vi.advanceTimersByTimeAsync(0);
  expect(fixture.ctx.session.prompt).not.toHaveBeenCalled();
  expect(fixture.dispose).toHaveBeenCalledTimes(1);
});

test("unload preserves automation records and rejects late mutations on the retired instance", async () => {
  vi.useFakeTimers(); vi.setSystemTime(0);
  const fixture = setupFixture("/project"); const store = new AutomationStore(fixture.ctx.storage, record().owner); await store.load();
  await store.mutate("a1", () => ({ record: { ...record(), enabled: false, pauseReason: "user-paused" }, result: undefined }));
  const close = await setup(fixture.ctx); await close(); expect(vi.getTimerCount()).toBe(0);
  const restored = new AutomationStore(fixture.ctx.storage, record().owner); await restored.load();
  expect(restored.get("a1").pauseReason).toBe("user-paused");
  store.close(); await expect(store.mutate("a1", previous => ({ record: previous!, result: undefined }))).rejects.toThrow("closed");
});

test("startup restores mixed recovery barriers before pending message dispatch and unload preserves records", async () => {
  vi.useFakeTimers(); vi.setSystemTime(100);
  const fixture = setupFixture("/project"), owner = record().owner;
  const schedules = new AutomationStore(fixture.ctx.storage, owner); await schedules.load();
  await schedules.mutate("old", () => ({ record: { ...record("old"), run: { occurrence: 0, revision: 1, sessionID: "b", messageID: "old-host", prompt: "Old", phase: "queued", accepted: true, delivered: false } }, result: undefined }));
  const messages = new ChatMessageStore(fixture.ctx.storage, owner); await messages.load();
  await messages.accept(message());
  const close = await setup(fixture.ctx); await vi.advanceTimersByTimeAsync(60_000);
  expect(fixture.ctx.session.prompt).not.toHaveBeenCalled();
  await close(); expect(vi.getTimerCount()).toBe(0);
  const restored = new ChatMessageStore(fixture.ctx.storage, owner); await restored.load(); expect(restored.get("m1").transport).toBe("pending");
});

test("registration failure aborts subscription and stops pending dispatch", async () => {
  vi.useFakeTimers();
  const fixture = setupFixture("/project"), store = new ChatMessageStore(fixture.ctx.storage, record().owner); await store.load(); await store.accept(message());
  vi.spyOn(fixture.ctx.tool, "transform").mockRejectedValueOnce(new Error("Registration failed"));
  await expect(setup(fixture.ctx)).rejects.toThrow("Registration failed");
  await vi.advanceTimersByTimeAsync(60_000); expect(fixture.ctx.session.prompt).not.toHaveBeenCalled(); expect(vi.getTimerCount()).toBe(0);
});
