import type { Plugin } from "@opencode/plugin";
import { chatLimits, type ChatTransport } from "./chat-message.js";
import { ChatMessages } from "./chat-messages.js";
import { SchedulerError } from "./scheduler.js";

type Editor = Parameters<Parameters<Plugin.Context["tool"]["transform"]>[0]>[0];
type Definition = Parameters<Editor["add"]>[0];
const text = { type: "string", minLength: 1 };
const page = { cursor: text, limit: { type: "integer", minimum: 1, maximum: chatLimits.maxPageSize } };
const key = { type: "string", minLength: 1, maxLength: chatLimits.keyLength };
const states: ChatTransport[] = ["pending", "admitting", "queued", "delivered", "unresolved", "failed", "cancelled"];

export function chatMessageTools(runtime: ChatMessages): Definition[] {
  const scope = "Existing chats in this project and directory only; workspace identity namespaces storage, not target eligibility. Pending work survives restart but needs an active owning runtime. No automatic replies, retries of uncertain handoffs, tool approval, or OpenCode startup. Acceptance is not delivery or task success.";
  function definition(name: string, description: string, properties: Record<string, unknown>, required: string[],
    action: (sessionID: string, value: Record<string, unknown>) => Promise<unknown>): Definition {
    return { name, description: `${description} ${scope}`, options: { codemode: false },
      input: { type: "object", properties, required, additionalProperties: false }, execute: async (input, invocation) => {
        try {
          if (!input || typeof input !== "object" || Array.isArray(input)) throw new SchedulerError("invalid-input", "Input must be an object");
          const value = input as Record<string, unknown>;
          if (Object.keys(value).some(key => !Object.hasOwn(properties, key))) throw new SchedulerError("invalid-input", "Unsupported input field; sender and correlation cannot be overridden");
          for (const field of required) if (value[field] === undefined) throw new SchedulerError("invalid-input", `${field} is required`);
          for (const field of ["sessionID", "messageID", "cursor", "search"]) if (value[field] !== undefined && (typeof value[field] !== "string" || !value[field].trim())) throw new SchedulerError("invalid-input", `${field} must contain text`);
          if (value.kind !== undefined && !(name === "chat_send" ? ["notice", "request"] : ["update", "question", "result"]).includes(String(value.kind))) throw new SchedulerError("invalid-input", "Invalid message kind");
          if (value.state !== undefined && !states.includes(value.state as ChatTransport)) throw new SchedulerError("invalid-input", "Invalid message state");
          if (value.outcome !== undefined && !["succeeded", "failed", "blocked"].includes(String(value.outcome))) throw new SchedulerError("invalid-input", "Invalid result outcome");
          await runtime.host.inspect(invocation.sessionID);
          const result = await action(invocation.sessionID, value); runtime.wake();
          return { content: JSON.stringify({ ok: true, result }) };
        } catch (error) {
          return { content: JSON.stringify({ ok: false, error: { code: error instanceof SchedulerError ? error.code : "internal-error", message: error instanceof Error ? error.message.slice(0, 500) : "Message operation failed" } }) };
        }
      } };
  }
  return [
    definition("chat_targets", "Find existing chat IDs, titles, locations and activity. Resolve descriptions uniquely; ask when ambiguous. Never choose the first ambiguous match.", { search: text, ...page }, [], (id, value) => runtime.host.candidates(id, value)),
    definition("chat_send", "Durably send a notice or request without waiting. Supply a concrete target and stable idempotencyKey for safe identical retries. Text is limited to 16384 UTF-8 bytes.", { sessionID: text, text, kind: { enum: ["notice", "request"] }, idempotencyKey: key }, ["sessionID", "text", "idempotencyKey"], (id, value) => runtime.send(id, value as unknown as Parameters<ChatMessages["send"]>[1])),
    definition("chat_reply", "Reply to a delivered message addressed to this chat. Destination and lineage are derived; chain depth is at most 16. Result requires succeeded, failed or blocked outcome; it is a peer claim, not verified task success.", { messageID: text, text, kind: { enum: ["update", "question", "result"] }, outcome: { enum: ["succeeded", "failed", "blocked"] }, idempotencyKey: key }, ["messageID", "text", "idempotencyKey"], (id, value) => runtime.reply(id, value as unknown as Parameters<ChatMessages["reply"]>[1])),
    definition("chat_messages", "List only messages sent or received by this chat with separate transport and execution states. Default page 20, maximum 100.", { direction: { enum: ["all", "sent", "received"] }, state: { enum: states }, ...page }, [], (id, value) => runtime.list(id, value)),
    definition("chat_message", "Inspect a participant-visible message and explicit result claims; idle state and successful execution do not prove task success.", { messageID: text }, ["messageID"], (id, value) => runtime.detail(id, value.messageID as string)),
    definition("chat_cancel", "Sender-only durable cancellation before admission intent. Cannot retract host input, interrupt execution, or bypass an unresolved barrier.", { messageID: text }, ["messageID"], (id, value) => runtime.cancel(id, value.messageID as string)),
  ];
}
