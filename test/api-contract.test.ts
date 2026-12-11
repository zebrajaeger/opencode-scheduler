import type { Plugin } from "@opencode/plugin";
import type { Plugin as Plugin241 } from "opencode-plugin-241";
import { SessionMessage } from "@opencode/schema/session-message";
import { expect, test } from "vitest";
import { chatMessageTools } from "../src/chat-message-tools.js";
import { ChatMessageHost } from "../src/chat-message-host.js";
import type { ChatMessages } from "../src/chat-messages.js";

type Context232 = Plugin.Context;
type Context241 = Plugin241.Context;
type Event232 = Context232["event"]["subscribe"] extends (...args: never[]) => AsyncIterable<infer E> ? E : never;
type Event241 = Context241["event"]["subscribe"] extends (...args: never[]) => AsyncIterable<infer E> ? E : never;

// These compile-time assertions must remain errors on both target versions.
type NoInbox232 = Context232["session"] extends { inbox: unknown } ? false : true;
type NoInbox241 = Context241["session"] extends { inbox: unknown } ? false : true;
const noInbox: [NoInbox232, NoInbox241] = [true, true];
type NoLog232 = Context232["session"] extends { log: unknown } ? false : true;
type NoLog241 = Context241["session"] extends { log: unknown } ? false : true;
const noLog: [NoLog232, NoLog241] = [true, true];
function compileAutomationContract(ctx: Context232 | Context241) {
  void ctx.storage.set("automations/contract", { schemaVersion: 1 });
  void ctx.storage.get("automations/contract");
  void ctx.storage.scan({ prefix: "automations/", limit: 100 });
  void ctx.storage.remove("automations/contract");
  void ctx.session.create({ id: "preassigned", title: "Report", location: { directory: "/project" },
    agent: "build", model: { providerID: "test", id: "small" }, permissions: [{ action: "edit", resource: "*", effect: "deny" }] });
  void ctx.session.context({ sessionID: "target" });
  void ctx.session.list({ directory: "/project", project: "project", limit: 20 });
}

function compileHostContract(ctx: Context232 | Context241) {
  const sessionID = "test-session";
  void ctx.session.get({ sessionID });
  void ctx.session.prompt({
    sessionID,
    id: SessionMessage.ID.create(),
    text: "Check status",
    delivery: "queue",
    metadata: { scheduler: { timerId: "timer-1" } },
  });
}

function compileMessagingContract(ctx: Context232 | Context241, runtime: ChatMessages) {
  const owner = { projectID: "p", directory: "/project" };
  const host = new ChatMessageHost(ctx.session, owner);
  void ctx.storage.set("chat-messages/v1/contract", { schemaVersion: 1 });
  void ctx.storage.scan({ prefix: "chat-messages/v1/", limit: 100 });
  void host.candidates("sender", { search: "peer", limit: 20 });
}
function compileMessagingTools232(ctx: Context232, runtime: ChatMessages) {
  return ctx.tool.transform(editor => { for (const tool of chatMessageTools(runtime)) editor.add(tool); });
}
function compileMessagingTools241(ctx: Context241, runtime: ChatMessages) {
  return ctx.tool.transform(editor => { for (const tool of chatMessageTools(runtime)) editor.add(tool); });
}

function compileSubscriptions(ctx232: Context232, ctx241: Context241) {
  void ctx232.event.subscribe({ types: ["session.inbox.delivered", "session.execution.interrupted"] });
  void ctx241.event.subscribe({ types: ["session.inbox.delivered", "session.execution.interrupted"] });
}

function compileToolContract(ctx: Context232) {
  return ctx.tool.transform((editor) => {
    editor.add({
      name: "contract_timer",
      description: "Compile-time tool registration check",
      options: { codemode: false },
      input: { type: "object", properties: {}, additionalProperties: false },
      execute: async (_input, invocation) => ({ content: invocation.sessionID }),
    });
  });
}

function compileToolContract241(ctx: Context241) {
  return ctx.tool.transform((editor) => {
    editor.add({
      name: "contract_timer",
      description: "Compile-time tool registration check",
      options: { codemode: false },
      input: { type: "object", properties: {}, additionalProperties: false },
      execute: async (_input, invocation) => ({ content: invocation.sessionID }),
    });
  });
}

function compileEventContract(event: Event232 | Event241) {
  if (event.type === "session.inbox.delivered") {
    const sessionID: string = event.data.sessionID;
    const inboxID: string = event.data.inboxID;
    return [sessionID, inboxID];
  }
  return undefined;
}

test("official message IDs are unique and plugin sessions do not expose inbox", () => {
  const first = SessionMessage.ID.create();
  expect(first).not.toBe(SessionMessage.ID.create());
  expect(first).toMatch(/^msg_/);
  expect(noInbox).toEqual([true, true]);
  expect(noLog).toEqual([true, true]);
  expect(typeof compileAutomationContract).toBe("function");
  expect(typeof compileMessagingContract).toBe("function");
  expect(typeof compileMessagingTools232).toBe("function"); expect(typeof compileMessagingTools241).toBe("function");
  // Referencing the compile-only contract keeps it in the checked test source;
  // it must not execute network/session operations in this unit test.
  expect(typeof compileHostContract).toBe("function");
  expect(typeof compileEventContract).toBe("function");
  expect(typeof compileSubscriptions).toBe("function");
  expect(typeof compileToolContract).toBe("function");
  expect(typeof compileToolContract241).toBe("function");
});
