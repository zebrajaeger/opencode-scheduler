import { scopePrefix, sameAutomationOwner, type AutomationOwner, type Storage, type StoreIssue } from "./automation-store.js";
import { chatLimits, chatOutstanding, decodeChatMessage, validateChatParent, type ChatMessage } from "./chat-message.js";
import { SchedulerError } from "./scheduler.js";

export function chatScopePrefix(owner: AutomationOwner): string {
  return scopePrefix(owner).replace(/^automations\//, "chat-messages/");
}

/** One writer per owning location also provides atomic capacity and deduplication checks. */
export class ChatMessageStore {
  readonly prefix: string;
  readonly issues: StoreIssue[] = [];
  private readonly records = new Map<string, ChatMessage>();
  private writer: Promise<unknown> = Promise.resolve();
  private loaded = false;
  private closed = false;

  constructor(private readonly storage: Storage, readonly owner: AutomationOwner) { this.prefix = chatScopePrefix(owner); }
  key(id: string): string { return this.prefix + encodeURIComponent(id); }

  async load(): Promise<void> {
    if (this.closed) throw new SchedulerError("closed", "Message storage has closed");
    if (this.loaded) return;
    const found = new Map<string, ChatMessage>(), issues: StoreIssue[] = [], cursors = new Set<string>();
    let after: string | undefined;
    do {
      const page = await this.storage.scan({ prefix: this.prefix, limit: 100, ...(after !== undefined ? { after } : {}) });
      for (const entry of page.entries) {
        if (!entry.key.startsWith(this.prefix)) continue;
        try {
          const record = decodeChatMessage(entry.value);
          if (entry.key !== this.key(record.id) || !sameAutomationOwner(record.owner, this.owner)) throw new Error("Message ownership/key mismatch");
          found.set(record.id, record);
        } catch (error) { issues.push({ key: entry.key, message: String(error).slice(0, 500) }); }
      }
      after = page.next;
      if (after !== undefined && cursors.has(after)) throw new Error("Message storage pagination cursor repeated");
      if (after !== undefined) cursors.add(after);
    } while (after !== undefined);
    // Validate lineage after all pages are available; never trust persisted routing alone.
    for (const record of found.values()) {
      try {
        let current = record;
        while (current.parentID !== undefined) {
          const parent = found.get(current.parentID);
          if (!parent) throw new Error("Reply parent is unavailable");
          validateChatParent(current, parent); current = parent;
        }
      } catch (error) { issues.push({ key: this.key(record.id), message: String(error).slice(0, 500) }); }
    }
    if (this.closed) throw new SchedulerError("closed", "Message storage has closed");
    for (const issue of issues) {
      for (const [id] of found) if (this.key(id) === issue.key) found.delete(id);
    }
    this.records.clear(); for (const [id, record] of found) this.records.set(id, record);
    this.issues.splice(0, this.issues.length, ...issues); this.loaded = true;
  }

  list(): ChatMessage[] { this.assertLoaded(); return [...this.records.values()].map(record => structuredClone(record)); }
  get(id: string): ChatMessage {
    this.assertLoaded(); const record = this.records.get(id);
    if (!record) throw new SchedulerError("not-found", "Message not found in this location");
    return structuredClone(record);
  }

  async accept(input: ChatMessage): Promise<ChatMessage> {
    const candidate = decodeChatMessage(input);
    return this.write(records => {
      // Check idempotency before capacity: repeating accepted work consumes no new slot.
      const previous = records.find(record => record.senderID === candidate.senderID && record.idempotencyKey === candidate.idempotencyKey);
      if (previous) {
        const fields = ["senderID", "targetID", "parentID", "kind", "outcome", "text"] as const;
        if (fields.some(key => previous[key] !== candidate[key])) throw new SchedulerError("invalid-input", "idempotencyKey conflicts with an existing message");
        return { record: previous, result: previous };
      }
      if (records.some(record => record.id === candidate.id)) throw new SchedulerError("invalid-input", "Message ID already exists");
      if (this.issues.length) throw new SchedulerError("unresolved", "Unreadable message records prevent safe acceptance and capacity checks");
      if (candidate.transport !== "pending" || candidate.admission || candidate.execution) throw new SchedulerError("invalid-input", "New messages must be pending without admission evidence");
      const outstanding = records.filter(chatOutstanding);
      if (outstanding.length >= chatLimits.perLocation || outstanding.filter(record => record.targetID === candidate.targetID).length >= chatLimits.perTarget) {
        throw new SchedulerError("invalid-input", "Outstanding message capacity reached");
      }
      return { record: candidate, result: candidate };
    });
  }

  /** The callback runs inside the location-wide write queue against the latest durable view. */
  async write<T>(change: (records: readonly ChatMessage[]) => { record: ChatMessage; result: T } | Promise<{ record: ChatMessage; result: T }>): Promise<T> {
    this.assertLoaded();
    const operation = this.writer.catch(() => {}).then(async () => {
      this.assertLoaded(); const next = await change(this.list()); this.assertLoaded();
      const record = decodeChatMessage(next.record);
      if (!sameAutomationOwner(record.owner, this.owner)) throw new SchedulerError("invalid-input", "Cannot change message ownership");
      if (this.issues.some(issue => issue.key === this.key(record.id))) throw new SchedulerError("invalid-input", "Cannot overwrite an unreadable message");
      const previous = this.records.get(record.id);
      if (previous) {
        const immutable = ["schemaVersion", "id", "senderID", "targetID", "rootID", "parentID", "depth", "kind", "outcome", "text", "idempotencyKey", "createdAt"] as const;
        if (immutable.some(key => previous[key] !== record[key]) || !sameAutomationOwner(previous.owner, record.owner)) throw new SchedulerError("invalid-input", "Cannot change message identity or content");
        if (record.revision < previous.revision || record.updatedAt < previous.updatedAt) throw new SchedulerError("invalid-input", "Message revision cannot go backwards");
        if (previous.execution !== undefined && record.execution !== previous.execution) throw new SchedulerError("invalid-input", "Cannot change a terminal execution outcome");
        if (["failed", "cancelled"].includes(previous.transport) && record.transport !== previous.transport) throw new SchedulerError("invalid-input", "Cannot revive a terminal message");
        if (previous.admission && (!record.admission || previous.admission.messageID !== record.admission.messageID ||
          previous.admission.revision !== record.admission.revision || previous.admission.preparedAt !== record.admission.preparedAt ||
          (previous.admission.accepted && !record.admission.accepted) || (previous.admission.delivered && !record.admission.delivered))) throw new SchedulerError("invalid-input", "Cannot discard admission evidence");
      }
      if (record.parentID !== undefined) validateChatParent(record, this.get(record.parentID));
      await this.storage.set(this.key(record.id), JSON.parse(JSON.stringify(record)));
      if (!this.closed) this.records.set(record.id, record);
      return next.result;
    });
    this.writer = operation;
    return operation;
  }

  close(): void { this.closed = true; }
  private assertLoaded(): void { if (!this.loaded || this.closed) throw new SchedulerError("closed", "Message storage is not loaded or has closed"); }
}
