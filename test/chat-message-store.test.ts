import { expect, test, vi } from "vitest";
import { ChatMessageStore, chatScopePrefix } from "../src/chat-message-store.js";
import { scopePrefix } from "../src/automation-store.js";
import { deferred } from "./helpers.js";
import { memoryStorage } from "./automation-store.test.js";
import { message } from "./chat-message.test.js";

test("message namespaces use existing canonical scope rules without sharing automation keys", () => {
  const owner = { projectID: "p", directory: "C:\\Project\\" };
  expect(chatScopePrefix(owner)).toBe(chatScopePrefix({ ...owner, directory: "c:/project" }));
  expect(chatScopePrefix(owner)).not.toBe(scopePrefix(owner));
  expect(chatScopePrefix({ ...owner, directory: "\\\\Server\\Share\\" })).toBe(chatScopePrefix({ ...owner, directory: "//server/share" }));
  expect(chatScopePrefix({ ...owner, directory: "/Project" })).not.toBe(chatScopePrefix({ ...owner, directory: "/project" }));
  expect(chatScopePrefix(owner)).not.toBe(chatScopePrefix({ ...owner, workspaceID: "w" }));
});

test("loads bounded pages, retains messages indefinitely and returns defensive copies", async () => {
  const { storage, values } = memoryStorage(), owner = message().owner, prefix = chatScopePrefix(owner);
  for (let i = 0; i < 205; i++) { const r = message(String(i)); values.set(prefix + r.id, JSON.parse(JSON.stringify(r))); }
  const store = new ChatMessageStore(storage, owner); await store.load();
  expect(storage.scan).toHaveBeenCalledTimes(3); expect(store.list()).toHaveLength(205);
  store.list()[0]!.owner.directory = "/changed"; expect(store.list()[0]!.owner.directory).toBe("/project");
  store.close(); const restored = new ChatMessageStore(storage, owner); await restored.load(); expect(restored.list()).toHaveLength(205);
});

test("malformed foreign future-version and forged lineage records are diagnosed without writes", async () => {
  const { storage, values } = memoryStorage(), owner = message().owner, prefix = chatScopePrefix(owner);
  for (const r of [{ ...message("future"), schemaVersion: 2 }, { ...message("foreign"), owner: { ...owner, directory: "/other" } },
    { ...message("orphan"), parentID: "missing", rootID: "root", depth: 1, kind: "update" }]) values.set(prefix + r.id, JSON.parse(JSON.stringify(r)));
  const store = new ChatMessageStore(storage, owner), before = structuredClone(values); await store.load();
  expect(store.list()).toEqual([]); expect(store.issues).toHaveLength(3); expect(values).toEqual(before);
  await expect(store.write(() => ({ record: message("future"), result: undefined }))).rejects.toThrow("unreadable");
  expect(storage.set).not.toHaveBeenCalled(); expect(storage.remove).not.toHaveBeenCalled();
});

test("scan errors and repeated cursors fail closed", async () => {
  const { storage } = memoryStorage(), store = new ChatMessageStore(storage, message().owner);
  vi.mocked(storage.scan).mockRejectedValueOnce(new Error("Offline")); await expect(store.load()).rejects.toThrow("Offline");
  expect(() => store.list()).toThrow("not loaded");
  vi.mocked(storage.scan).mockResolvedValue({ entries: [], next: "same" }); await expect(store.load()).rejects.toThrow("cursor repeated");
});

test("durable publication, global serialized writes and failed transitions preserve the previous view", async () => {
  const { storage } = memoryStorage(), store = new ChatMessageStore(storage, message().owner); await store.load();
  const gate = deferred<void>(); vi.mocked(storage.set).mockImplementationOnce(async () => gate.promise);
  const first = store.write(() => ({ record: message(), result: "created" }));
  const second = store.write(records => ({ record: { ...records[0]!, revision: 2, updatedAt: 1, reason: "busy" }, result: undefined }));
  await Promise.resolve(); expect(store.list()).toEqual([]); gate.resolve(); await expect(first).resolves.toBe("created"); await second;
  expect(store.get("m1")).toMatchObject({ revision: 2, reason: "busy" });
  vi.mocked(storage.set).mockRejectedValueOnce(new Error("Disk full"));
  await expect(store.write(records => ({ record: { ...records[0]!, revision: 3, transport: "cancelled" }, result: undefined }))).rejects.toThrow("Disk full");
  expect(store.get("m1").transport).toBe("pending");
  await expect(store.write(records => ({ record: { ...records[0]!, text: "forged" }, result: undefined }))).rejects.toThrow("identity");
  await expect(store.write(records => ({ record: { ...records[0]!, owner: { projectID: "foreign", directory: "/project" } }, result: undefined }))).rejects.toThrow("ownership");
});

test("concurrent idempotent acceptance uses sender-scoped keys and conflicts do not mutate", async () => {
  const { storage } = memoryStorage(), store = new ChatMessageStore(storage, message().owner); await store.load();
  const accepted = await Promise.all(Array.from({ length: 10 }, (_, i) => store.accept({ ...message(String(i)), idempotencyKey: "one" })));
  expect(new Set(accepted.map(record => record.id)).size).toBe(1); expect(store.list()).toHaveLength(1);
  await expect(store.accept({ ...message("conflict"), idempotencyKey: "one", text: "different" })).rejects.toThrow("conflicts");
  await store.accept({ ...message("other-sender"), senderID: "c", idempotencyKey: "one" }); expect(store.list()).toHaveLength(2);
  const restored = new ChatMessageStore(storage, message().owner); await restored.load();
  expect((await restored.accept({ ...message("retry"), idempotencyKey: "one" })).id).toBe(accepted[0]!.id);
});

test("concurrent acceptance enforces per-target capacity and terminal work frees slots", async () => {
  const { storage } = memoryStorage(), store = new ChatMessageStore(storage, message().owner); await store.load();
  const results = await Promise.allSettled(Array.from({ length: 105 }, (_, i) => store.accept(message(String(i)))));
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(100);
  expect(store.list()).toHaveLength(100);
  expect((await store.accept(message("0"))).id).toBe("0");
  await store.write(records => ({ record: { ...records[0]!, transport: "failed", revision: 2 }, result: undefined }));
  await expect(store.accept(message("replacement"))).resolves.toHaveProperty("transport", "pending");
  await store.write(records => ({ record: { ...records[1]!, transport: "unresolved", admission: { messageID: "host", revision: 1, preparedAt: 0, accepted: false, delivered: false } }, result: undefined }));
  await expect(store.accept(message("blocked"))).rejects.toThrow("capacity");
  await expect(store.accept({ ...message("independent"), targetID: "c" })).resolves.toHaveProperty("id", "independent");
});

test("location capacity cannot be bypassed with many targets", async () => {
  const { storage, values } = memoryStorage(), owner = message().owner, prefix = chatScopePrefix(owner);
  for (let i = 0; i < 1000; i++) { const r = { ...message(String(i)), targetID: `target-${i}` }; values.set(prefix + r.id, JSON.parse(JSON.stringify(r))); }
  const store = new ChatMessageStore(storage, owner); await store.load();
  await expect(store.accept({ ...message("overflow"), targetID: "new-target" })).rejects.toThrow("capacity");
  await expect(store.accept({ ...message("0"), targetID: "target-0" })).resolves.toHaveProperty("id", "0");
});
