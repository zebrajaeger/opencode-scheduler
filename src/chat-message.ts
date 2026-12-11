import type { AutomationOwner } from "./automation-store.js";
import { SchedulerError } from "./scheduler.js";

export const chatLimits = Object.freeze({ textBytes: 16 * 1024, keyLength: 128, pageSize: 20,
  maxPageSize: 100, perTarget: 100, perLocation: 1000, depth: 16 });
export type ChatKind = "notice" | "request" | "update" | "question" | "result";
export type ChatResult = "succeeded" | "failed" | "blocked";
export type ChatTransport = "pending" | "admitting" | "queued" | "delivered" | "unresolved" | "failed" | "cancelled";
export type ChatExecution = "succeeded" | "failed" | "interrupted" | "cancelled";

export interface ChatAdmission {
  readonly messageID: string;
  readonly revision: number;
  readonly preparedAt: number;
  accepted: boolean;
  delivered: boolean;
}

export interface ChatMessage {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly owner: AutomationOwner;
  readonly senderID: string;
  readonly targetID: string;
  readonly rootID: string;
  readonly parentID?: string;
  readonly depth: number;
  readonly kind: ChatKind;
  readonly outcome?: ChatResult;
  readonly text: string;
  readonly idempotencyKey: string;
  readonly createdAt: number;
  updatedAt: number;
  revision: number;
  transport: ChatTransport;
  admission?: ChatAdmission;
  execution?: ChatExecution;
  reason?: string;
}

function invalid(message: string): never { throw new SchedulerError("invalid-input", message); }
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Expected a message object");
  return value as Record<string, unknown>;
}
function text(value: unknown): value is string { return typeof value === "string" && !!value.trim(); }
function time(value: unknown): value is number { return Number.isSafeInteger(value) && Math.abs(Number(value)) < 8_640_000_000_000_000; }
function positive(value: unknown): boolean { return Number.isSafeInteger(value) && Number(value) >= 1; }

export function validateChatText(value: unknown): asserts value is string {
  if (!text(value) || Buffer.byteLength(value, "utf8") > chatLimits.textBytes) invalid(`Message text must contain text and be at most ${chatLimits.textBytes} UTF-8 bytes`);
}
export function validateChatKey(value: unknown): asserts value is string {
  if (!text(value) || value.length > chatLimits.keyLength) invalid(`idempotencyKey must contain 1-${chatLimits.keyLength} characters`);
}

/** Decode untrusted persisted data without accepting forged structural correlation. */
export function decodeChatMessage(value: unknown): ChatMessage {
  const r = object(value), owner = object(r.owner);
  if (r.schemaVersion !== 1) invalid("Unsupported chat message schemaVersion");
  if (!text(r.id) || !text(owner.projectID) || !text(owner.directory) ||
    (owner.workspaceID !== undefined && !text(owner.workspaceID)) ||
    Object.keys(owner).some(key => !["projectID", "directory", "workspaceID"].includes(key))) invalid("Malformed message identity or owner");
  if (!text(r.senderID) || !text(r.targetID) || r.senderID === r.targetID) invalid("Message requires distinct sender and target");
  validateChatText(r.text); validateChatKey(r.idempotencyKey);
  if (!time(r.createdAt) || !time(r.updatedAt) || r.updatedAt < r.createdAt || !positive(r.revision)) invalid("Malformed message revision or timestamps");
  if (!text(r.rootID) || !Number.isSafeInteger(r.depth) || Number(r.depth) < 0 || Number(r.depth) > chatLimits.depth) invalid("Malformed message correlation");
  const root = r.parentID === undefined;
  if (root ? r.rootID !== r.id || r.depth !== 0 || !["notice", "request"].includes(String(r.kind))
    : !text(r.parentID) || r.parentID === r.id || r.rootID === r.id || Number(r.depth) < 1 || !["update", "question", "result"].includes(String(r.kind))) invalid("Malformed message correlation or kind");
  if (r.kind === "result" ? !["succeeded", "failed", "blocked"].includes(String(r.outcome)) : r.outcome !== undefined) invalid("Only result replies require an outcome");
  if (!["pending", "admitting", "queued", "delivered", "unresolved", "failed", "cancelled"].includes(String(r.transport))) invalid("Malformed message transport");
  if (r.reason !== undefined && (typeof r.reason !== "string" || r.reason.length > 500)) invalid("Malformed message diagnostic");
  if (r.execution !== undefined && !["succeeded", "failed", "interrupted", "cancelled"].includes(String(r.execution))) invalid("Malformed execution outcome");
  if (r.admission !== undefined) {
    const a = object(r.admission);
    if (!text(a.messageID) || !positive(a.revision) || Number(a.revision) > Number(r.revision) ||
      !time(a.preparedAt) || a.preparedAt < r.createdAt || a.preparedAt > r.updatedAt ||
      typeof a.accepted !== "boolean" || typeof a.delivered !== "boolean" || (a.delivered && !a.accepted)) invalid("Malformed message admission");
    if (["pending", "cancelled"].includes(String(r.transport))) invalid("Unadmitted message cannot have admission intent");
    if (r.transport === "queued" && !a.accepted) invalid("Queued message requires host acceptance");
    if (r.transport === "delivered" && !a.delivered) invalid("Delivered message requires delivery evidence");
    if (r.execution !== undefined && r.execution !== "cancelled" && !a.delivered) invalid("Execution outcome requires delivery evidence");
  } else if (!["pending", "cancelled", "failed"].includes(String(r.transport)) || r.execution !== undefined) invalid("Message state requires admission intent");
  return structuredClone(r) as unknown as ChatMessage;
}

/** A reply's routing and lineage are derived, never supplied by its author. */
export function validateChatParent(reply: ChatMessage, parent: ChatMessage): void {
  if (reply.parentID !== parent.id || reply.rootID !== parent.rootID || reply.depth !== parent.depth + 1 ||
    reply.senderID !== parent.targetID || reply.targetID !== parent.senderID || !parent.admission?.delivered) invalid("Reply must reference a delivered message addressed to its sender");
}

export function chatOutstanding(message: ChatMessage): boolean {
  return !["failed", "cancelled"].includes(message.transport) && message.execution === undefined;
}
