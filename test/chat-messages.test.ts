import { expect, test, vi } from "vitest";
import { ChatMessages } from "../src/chat-messages.js";
import { ChatMessageStore } from "../src/chat-message-store.js";
import { ChatMessageHost } from "../src/chat-message-host.js";
import { type ChatMessage } from "../src/chat-message.js";
import { hostFixture } from "./automation-host.test.js";
import { memoryStorage } from "./automation-store.test.js";
import { sessionInfo } from "./helpers.js";

export async function chatFixture() {
  const { storage } = memoryStorage(), { session } = hostFixture();
  const owner = { projectID: "p1", directory: "/project" }, store = new ChatMessageStore(storage, owner);
  await store.load(); const host = new ChatMessageHost(session, owner);
  let id = 0; vi.spyOn(host, "messageID").mockImplementation(() => `m${++id}`);
  return { storage, session, store, host, runtime: new ChatMessages(store, host, () => 100) };
}
export async function deliver(store: ChatMessageStore, record: ChatMessage) {
  await store.write(records => ({ record: { ...records.find(r => r.id === record.id)!, transport: "delivered", admission: {
    messageID: `host-${record.id}`, revision: 1, preparedAt: 100, accepted: true, delivered: true } }, result: undefined }));
}

test("busy sender and recipient do not block durable nonblocking sends", async () => {
  const { runtime, session, store } = await chatFixture();
  vi.mocked(session.get).mockImplementation(async ({ sessionID }) => ({ ...sessionInfo(sessionID), time: { created: 0, updated: 0, busy: 100 } }));
  const sent = await runtime.send("a", { sessionID: "b", text: "Review", kind: "request", idempotencyKey: "send" });
  expect(sent.transport).toBe("pending"); expect(store.list()).toHaveLength(1); expect(session.prompt).not.toHaveBeenCalled();
  expect((await runtime.send("a", { sessionID: "b", text: "Review", kind: "request", idempotencyKey: "send" })).id).toBe(sent.id);
});

test("question answer and result derive destinations and preserve lineage without waiting", async () => {
  const { runtime, store } = await chatFixture();
  const root = await runtime.send("a", { sessionID: "b", text: "Review", kind: "request", idempotencyKey: "root" });
  await expect(runtime.reply("b", { messageID: root.id, text: "Which?", idempotencyKey: "q" })).rejects.toThrow("Delivered");
  await deliver(store, root);
  await expect(runtime.reply("c", { messageID: root.id, text: "Forged", idempotencyKey: "bad" })).rejects.toThrow("not found");
  const question = await runtime.reply("b", { messageID: root.id, text: "Which version?", kind: "question", idempotencyKey: "q" });
  expect(question).toMatchObject({ targetID: "a", parentID: root.id, rootID: root.id, depth: 1 }); await deliver(store, question);
  const answer = await runtime.reply("a", { messageID: question.id, text: "v2", kind: "result", outcome: "succeeded", idempotencyKey: "a" });
  expect(answer).toMatchObject({ targetID: "b", parentID: question.id, rootID: root.id, depth: 2 });
  expect(runtime.results(root)).toEqual([]); expect(runtime.results(question)).toHaveLength(1);
  const result = await runtime.reply("b", { messageID: root.id, text: "Reviewed", kind: "result", outcome: "succeeded", idempotencyKey: "result" });
  expect(runtime.results(root)).toEqual([result]); expect(result.transport).toBe("pending");
});

test("reply chains cannot reset depth or bypass the limit", async () => {
  const { runtime, store } = await chatFixture();
  let current = await runtime.send("a", { sessionID: "b", text: "Start", idempotencyKey: "root" });
  for (let i = 1; i <= 16; i++) {
    await deliver(store, current);
    current = await runtime.reply(current.targetID, { messageID: current.id, text: "Update", idempotencyKey: `r${i}` });
  }
  await deliver(store, current);
  await expect(runtime.reply(current.targetID, { messageID: current.id, text: "Too deep", idempotencyKey: "overflow" })).rejects.toThrow("correlation");
  expect(store.list()).toHaveLength(17);
});

test("participant-only inspection is paginated, filtered and revalidates location", async () => {
  const { runtime, session } = await chatFixture();
  const first = await runtime.send("a", { sessionID: "b", text: "One", idempotencyKey: "one" });
  await runtime.send("a", { sessionID: "b", text: "Two", idempotencyKey: "two" });
  const page = await runtime.list("a", { direction: "sent", limit: 1 }); expect(page.messages).toHaveLength(1); expect(page.cursor).toBeDefined();
  expect((await runtime.list("a", { cursor: page.cursor!, limit: 1 })).messages).toHaveLength(1);
  expect((await runtime.list("b", { direction: "sent" })).messages).toEqual([]);
  expect((await runtime.list("c")).messages).toEqual([]);
  await expect(runtime.detail("c", first.id)).rejects.toThrow("not found");
  expect((await runtime.detail("b", first.id)).message.id).toBe(first.id);
  vi.mocked(session.get).mockResolvedValueOnce(sessionInfo("a", "/moved")); await expect(runtime.detail("a", first.id)).rejects.toThrow("outside");
});

test("cancellation is sender-only, durable and serialized against admission intent", async () => {
  const { runtime, store, storage } = await chatFixture();
  const first = await runtime.send("a", { sessionID: "b", text: "One", idempotencyKey: "one" });
  await expect(runtime.cancel("b", first.id)).rejects.toThrow("not found");
  await expect(runtime.cancel("c", first.id)).rejects.toThrow("not found");
  expect((await runtime.cancel("a", first.id)).transport).toBe("cancelled");
  const restored = new ChatMessageStore(storage, store.owner); await restored.load(); expect(restored.get(first.id).transport).toBe("cancelled");
  const second = await runtime.send("a", { sessionID: "b", text: "Two", idempotencyKey: "two" });
  const admission = store.write(records => ({ record: { ...records.find(r => r.id === second.id)!, transport: "admitting", admission: {
    messageID: "host", revision: 1, preparedAt: 100, accepted: false, delivered: false } }, result: undefined }));
  const cancellation = runtime.cancel("a", second.id);
  await admission; await expect(cancellation).rejects.toThrow("before admission"); expect(store.get(second.id).admission).toBeDefined();
});
