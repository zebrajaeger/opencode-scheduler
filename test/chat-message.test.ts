import { expect, test } from "vitest";
import { chatLimits, chatOutstanding, decodeChatMessage, validateChatKey, validateChatParent, validateChatText, type ChatMessage } from "../src/chat-message.js";

export function message(id = "m1"): ChatMessage {
  return { schemaVersion: 1, id, owner: { projectID: "p1", directory: "/project" }, senderID: "a", targetID: "b",
    rootID: id, depth: 0, kind: "request", text: "Review this", idempotencyKey: id, createdAt: 0, updatedAt: 0, revision: 1, transport: "pending" };
}

test("decodes roots defensively and keeps transport, execution and result distinct", () => {
  const original = message(), decoded = decodeChatMessage(original);
  decoded.owner.directory = "/changed"; expect(original.owner.directory).toBe("/project");
  expect(chatOutstanding(original)).toBe(true);
  const delivered = { ...original, transport: "delivered", admission: { messageID: "host1", revision: 1, preparedAt: 0, accepted: true, delivered: true }, execution: "succeeded" };
  expect(decodeChatMessage(delivered)).not.toHaveProperty("outcome");
  expect(chatOutstanding(decodeChatMessage(delivered))).toBe(false);
  expect(chatOutstanding(decodeChatMessage({ ...delivered, transport: "unresolved", execution: undefined }))).toBe(true);
  expect(chatOutstanding(decodeChatMessage({ ...original, transport: "failed" }))).toBe(false);
});

test.each([
  { schemaVersion: 2 }, { owner: null }, { owner: { projectID: "", directory: "/p" } },
  { owner: { projectID: "p", directory: "/p", workspaceID: 1 } }, { owner: { projectID: "p", directory: "/p", sessionID: "forged" } },
  { senderID: "b" }, { targetID: "" }, { revision: 0 }, { updatedAt: -1 }, { createdAt: Infinity },
  { rootID: "forged" }, { depth: 1 }, { kind: "result", outcome: "succeeded" }, { outcome: "failed" },
  { parentID: "m1" }, { parentID: "p", rootID: "root", depth: 17, kind: "update" },
  { text: " " }, { idempotencyKey: " " }, { transport: "unknown" }, { transport: "queued" },
  { execution: "succeeded" }, { reason: "x".repeat(501) },
])("rejects malformed or forged persisted values: %j", patch => {
  expect(() => decodeChatMessage({ ...message(), ...patch })).toThrow();
});

test("payload uses UTF-8 byte limit and keys have a finite length", () => {
  expect(() => validateChatText("é".repeat(chatLimits.textBytes / 2))).not.toThrow();
  expect(() => validateChatText("é".repeat(chatLimits.textBytes / 2 + 1))).toThrow("UTF-8");
  expect(() => validateChatKey("k".repeat(128))).not.toThrow();
  expect(() => validateChatKey("k".repeat(129))).toThrow();
});

test("reply validation enforces direct lineage, recipient authority, delivery and result kind", () => {
  const parent = decodeChatMessage({ ...message(), transport: "delivered", admission: { messageID: "h1", revision: 1, preparedAt: 0, accepted: true, delivered: true } });
  const reply = decodeChatMessage({ ...message("r1"), senderID: "b", targetID: "a", rootID: "m1", parentID: "m1", depth: 1, kind: "result", outcome: "blocked" });
  expect(() => validateChatParent(reply, parent)).not.toThrow();
  for (const patch of [{ senderID: "c" }, { targetID: "c" }, { depth: 2 }, { rootID: "forged" }, { parentID: "forged" }]) {
    expect(() => validateChatParent({ ...reply, ...patch }, parent)).toThrow();
  }
  expect(() => validateChatParent(reply, message())).toThrow();
  expect(() => decodeChatMessage({ ...reply, outcome: undefined })).toThrow();
  expect(() => decodeChatMessage({ ...reply, kind: "question" })).toThrow();
});

test("admission and execution evidence must agree", () => {
  const admission = { messageID: "h1", revision: 1, preparedAt: 0, accepted: true, delivered: true };
  for (const patch of [
    { admission }, { transport: "queued", admission: { ...admission, accepted: false } },
    { transport: "delivered", admission: { ...admission, delivered: false } },
    { transport: "admitting", admission: { ...admission, delivered: false }, execution: "succeeded" },
    { transport: "unresolved", admission: { ...admission, messageID: "" } },
    { transport: "unresolved", admission: { ...admission, revision: 2 } },
  ]) expect(() => decodeChatMessage({ ...message(), ...patch })).toThrow();
});
