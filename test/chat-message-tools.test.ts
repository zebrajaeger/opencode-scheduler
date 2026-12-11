import { expect, test } from "vitest";
import { Agent } from "@opencode/schema/agent";
import { Session } from "@opencode/schema/session";
import { SessionMessage } from "@opencode/schema/session-message";
import { Tool } from "@opencode/schema/tool";
import { chatMessageTools } from "../src/chat-message-tools.js";
import { chatFixture } from "./chat-messages.test.js";

test("six scoped tools derive sender and enforce schemas even for direct invocations", async () => {
  const { runtime, store } = await chatFixture(), tools = chatMessageTools(runtime);
  expect(tools.map(tool => tool.name)).toEqual(["chat_targets", "chat_send", "chat_reply", "chat_messages", "chat_message", "chat_cancel"]);
  const call = async (name: string, input: unknown) => JSON.parse((await tools.find(tool => tool.name === name)!.execute(input, {
    sessionID: Session.ID.make("ses_a"), agent: Agent.ID.make("build"), messageID: SessionMessage.ID.create(), id: Tool.CallID.make("call"),
    signal: new AbortController().signal, progress: async () => {},
  })).content as string);
  for (const input of [{ sessionID: "b", text: "Hi" }, { sessionID: "b", text: "Hi", idempotencyKey: "one", senderID: "forged" },
    { sessionID: "b", text: "Hi", idempotencyKey: "one", kind: "result" }]) expect(await call("chat_send", input)).toMatchObject({ ok: false, error: { code: "invalid-input" } });
  const created = await call("chat_send", { sessionID: "b", text: "Hi", idempotencyKey: "one" });
  expect(created).toMatchObject({ ok: true, result: { senderID: "ses_a", targetID: "b", transport: "pending" } });
  expect((await call("chat_messages", {})).result.messages).toHaveLength(1);
  expect((await call("chat_message", { messageID: created.result.id })).result.message.senderID).toBe("ses_a");
  expect((await call("chat_cancel", { messageID: created.result.id })).result.transport).toBe("cancelled");
  expect(store.list()).toHaveLength(1);
  for (const tool of tools) expect(tool.description).toContain("Acceptance is not delivery");
});
