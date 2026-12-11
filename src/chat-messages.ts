import { chatLimits, decodeChatMessage, type ChatMessage, type ChatResult } from "./chat-message.js";
import { ChatMessageHost } from "./chat-message-host.js";
import { ChatMessageStore } from "./chat-message-store.js";
import { MissingSessionError, Scheduler, SchedulerError, type HostEvent } from "./scheduler.js";
import { sessionState } from "./automation-host.js";

export class ChatMessages {
  private closed = false;
  private streamFailed = false;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private readonly tasks = new Map<string, Promise<void>>();
  private readonly generations = new Map<string, number>();
  private readonly deliveries = new Set<string>();
  private readonly sequences = new Map<string, number>();
  private readonly backoff = new Map<string, { failures: number; nextAt: number }>();
  private readonly failedTargets = new Set<string>();
  private readonly runtimeIssues = new Map<string, string>();
  constructor(readonly store: ChatMessageStore, readonly host: ChatMessageHost, private readonly now = Date.now,
    readonly scheduler?: Scheduler) {}

  async activate(): Promise<void> {
    await this.store.load();
    for (const record of this.store.list()) {
      if (this.closed) return;
      if (!record.admission || record.execution || record.transport === "failed") continue;
      this.scheduler?.reserveExternal({ ...record.owner, sessionID: record.targetID }, record.admission.messageID, true);
      await this.store.write(records => {
        const previous = records.find(r => r.id === record.id)!;
        return { record: { ...previous, transport: "unresolved", revision: previous.revision + 1, updatedAt: this.now(), reason: "Restored admission requires correlated terminal evidence; not resubmitted" }, result: undefined };
      });
      // Context reads can depend on plugin setup finishing. Presence alone cannot prove
      // offline completion, so never await them from activation or release a barrier.
      void this.host.context(record.targetID).catch(() => {});
    }
    if (this.store.issues.length) this.streamFailed = true;
    this.wake();
  }

  wake(): void {
    if (this.timeout !== undefined) clearTimeout(this.timeout);
    this.timeout = undefined;
    if (this.closed || this.streamFailed || !this.scheduler) return;
    const pending = this.store.list().filter(record => record.transport === "pending" && !this.failedTargets.has(record.targetID) && (this.backoff.get(record.id)?.nextAt ?? -Infinity) <= this.now());
    this.scheduler.setExternalCandidates("chat", pending.map(record => ({ owner: { ...record.owner, sessionID: record.targetID }, id: record.id, due: record.createdAt })));
    for (const record of pending) {
      if (this.tasks.has(record.id)) continue;
      const task = this.dispatch(record).finally(() => { this.tasks.delete(record.id); this.arm(); });
      this.tasks.set(record.id, task);
    }
    this.arm();
  }

  private arm(): void {
    if (this.timeout !== undefined) clearTimeout(this.timeout);
    this.timeout = undefined;
    if (this.closed || this.streamFailed || !this.scheduler || !this.store.list().some(record => record.transport === "pending")) return;
    this.timeout = setTimeout(() => this.wake(), this.scheduler.minimumSpacingSeconds * 1000);
    this.timeout.unref?.();
  }

  private async dispatch(snapshot: ChatMessage): Promise<void> {
    const scheduler = this.scheduler!, token = this.host.messageID();
    const generation = this.generations.get(snapshot.targetID) ?? 0;
    let reserved = false, prepared = false;
    let writingIntent = false;
    const valid = () => !this.closed && !this.streamFailed && (this.generations.get(snapshot.targetID) ?? 0) === generation;
    try {
      const info = await this.host.inspect(snapshot.targetID);
      if (!valid() || sessionState(info) !== "idle") return;
      this.backoff.delete(snapshot.id);
      reserved = scheduler.reserveExternal({ ...snapshot.owner, sessionID: snapshot.targetID }, token, false, snapshot.createdAt, { producer: "chat", id: snapshot.id });
      if (!reserved) return;
      await this.host.inspect(snapshot.targetID);
      if (!valid()) return;
      writingIntent = true;
      const record = await this.store.write(records => {
        const previous = records.find(record => record.id === snapshot.id)!;
        if (!valid() || previous.transport !== "pending" || previous.revision !== snapshot.revision) throw new SchedulerError("invalid-input", "Message changed before admission");
        const record: ChatMessage = { ...previous, transport: "admitting", revision: previous.revision + 1, updatedAt: this.now(),
          admission: { messageID: token, revision: previous.revision + 1, preparedAt: this.now(), accepted: false, delivered: false } };
        return { record, result: record };
      });
      writingIntent = false;
      prepared = true;
      // Once intent is durable, any runtime or generation race is conservatively unresolved.
      if (!valid()) throw new SchedulerError("unresolved", "Runtime or target changed after admission intent");
      await this.host.prompt(record);
      if (this.closed) return;
      await this.store.write(records => {
        const previous = records.find(record => record.id === snapshot.id)!;
        const next: ChatMessage = { ...previous, admission: { ...previous.admission!, accepted: true },
          transport: previous.transport === "admitting" ? "queued" : previous.transport, updatedAt: this.now(), revision: previous.revision + 1 };
        return { record: next, result: undefined };
      });
    } catch (error) {
      if (this.closed) return;
      try {
        const rejected = error instanceof MissingSessionError;
        await this.store.write(records => {
          const previous = records.find(record => record.id === snapshot.id)!;
          if (previous.transport === "cancelled" || previous.execution) return { record: previous, result: undefined };
          const terminal = error instanceof MissingSessionError || (error instanceof SchedulerError && error.message.includes("outside"));
          const next: ChatMessage = { ...previous, revision: previous.revision + 1, updatedAt: this.now(), reason: String(error).slice(0, 500),
            transport: previous.admission ? rejected ? "failed" : "unresolved" : terminal ? "failed" : "pending" };
          return { record: next, result: undefined };
        });
        if (rejected && reserved) scheduler.releaseExternal(snapshot.targetID, token, false);
        if (!prepared && !(error instanceof MissingSessionError) && !(error instanceof SchedulerError)) {
          const failures = Math.min(5, (this.backoff.get(snapshot.id)?.failures ?? 0) + 1);
          this.backoff.set(snapshot.id, { failures, nextAt: this.now() + Math.min(300_000, 30_000 * 2 ** (failures - 1)) });
        }
      } catch (persistenceError) { this.failedTargets.add(snapshot.targetID); this.runtimeIssues.set(snapshot.targetID, String(persistenceError).slice(0, 500)); }
    } finally {
      if (reserved && !prepared && (!writingIntent || (!this.closed && this.store.get(snapshot.id).transport === "cancelled"))) scheduler.releaseExternal(snapshot.targetID, token, false);
    }
  }

  async settled(): Promise<void> { await Promise.all(this.tasks.values()); }
  async event(event: HostEvent): Promise<void> {
    if (this.closed) return;
    if (event.sequence !== undefined) {
      if ((this.sequences.get(event.sessionID) ?? -Infinity) >= event.sequence) return;
      this.sequences.set(event.sessionID, event.sequence);
    }
    this.generations.set(event.sessionID, (this.generations.get(event.sessionID) ?? 0) + 1);
    for (const snapshot of this.store.list()) {
      if (snapshot.targetID !== event.sessionID || !snapshot.admission || snapshot.execution) continue;
      const id = snapshot.admission.messageID;
      const matched = event.messageId === id;
      const delivered = matched && event.type === "delivered";
      const enqueued = matched && event.type === "enqueued";
      const cancelled = matched && event.type === "cancelled";
      const terminal = this.deliveries.has(id) && ["succeeded", "failed", "interrupted"].includes(event.type);
      if (!delivered && !enqueued && !cancelled && !terminal && event.type !== "deleted") continue;
      if (delivered) this.deliveries.add(id);
      try {
        await this.store.write(records => {
          const previous = records.find(record => record.id === snapshot.id)!;
          if (previous.execution) return { record: previous, result: undefined };
          const record: ChatMessage = { ...previous, revision: previous.revision + 1, updatedAt: this.now() };
          if (delivered || enqueued) {
            record.admission = { ...previous.admission!, accepted: true, delivered: previous.admission!.delivered || delivered };
            record.transport = record.admission.delivered ? "delivered" : "queued";
          }
          if (cancelled || terminal) {
            record.execution = cancelled ? "cancelled" : event.type as "succeeded" | "failed" | "interrupted";
            if (event.error !== undefined) record.reason = event.error.slice(0, 500);
          } else if (event.type === "deleted") { record.transport = "unresolved"; record.reason = "Admitted target deleted; terminal outcome is unknown"; }
          return { record, result: undefined };
        });
        if (cancelled || terminal) { this.deliveries.delete(id); this.scheduler?.releaseExternal(snapshot.targetID, id); }
      } catch (error) { this.failedTargets.add(snapshot.targetID); this.runtimeIssues.set(snapshot.targetID, String(error).slice(0, 500)); }
    }
    this.wake();
  }
  async failEventStream(): Promise<void> {
    this.streamFailed = true; if (this.timeout !== undefined) clearTimeout(this.timeout); this.timeout = undefined;
    this.scheduler?.setExternalCandidates("chat", []);
    for (const snapshot of this.store.list().filter(record => record.admission && !record.execution && record.transport !== "failed")) {
      await this.store.write(records => {
        const previous = records.find(record => record.id === snapshot.id)!;
        return { record: { ...previous, transport: "unresolved", revision: previous.revision + 1, updatedAt: this.now(), reason: "Event stream lost; handoff cannot be proved terminal" }, result: undefined };
      }).catch(() => { this.failedTargets.add(snapshot.targetID); });
    }
  }
  close(): void {
    this.closed = true; if (this.timeout !== undefined) clearTimeout(this.timeout);
    this.scheduler?.setExternalCandidates("chat", []); this.store.close();
  }

  async send(senderID: string, input: { sessionID: string; text: string; kind?: "notice" | "request"; idempotencyKey: string }): Promise<ChatMessage> {
    await this.host.inspect(senderID); await this.host.target(senderID, input.sessionID);
    const id = this.host.messageID(), now = this.now();
    const record = decodeChatMessage({ schemaVersion: 1, id, owner: this.store.owner, senderID, targetID: input.sessionID,
      rootID: id, depth: 0, text: input.text, kind: input.kind ?? "notice", idempotencyKey: input.idempotencyKey,
      createdAt: now, updatedAt: now, revision: 1, transport: "pending" });
    return this.store.accept(record);
  }

  async reply(senderID: string, input: { messageID: string; text: string; kind?: "update" | "question" | "result"; outcome?: ChatResult; idempotencyKey: string }): Promise<ChatMessage> {
    await this.host.inspect(senderID);
    const parent = this.store.get(input.messageID);
    if (parent.targetID !== senderID || !parent.admission?.delivered) throw new SchedulerError("not-found", "Delivered message not found for this recipient");
    await this.host.target(senderID, parent.senderID);
    const now = this.now(), record = decodeChatMessage({ schemaVersion: 1, id: this.host.messageID(), owner: this.store.owner,
      senderID, targetID: parent.senderID, rootID: parent.rootID, parentID: parent.id, depth: parent.depth + 1,
      text: input.text, kind: input.kind ?? "update", ...(input.outcome !== undefined ? { outcome: input.outcome } : {}),
      idempotencyKey: input.idempotencyKey, createdAt: now, updatedAt: now, revision: 1, transport: "pending" });
    return this.store.accept(record);
  }

  /** Explicit peer claims, never inferred from successful host execution. */
  results(message: ChatMessage): ChatMessage[] {
    return this.store.list().filter(reply => reply.kind === "result" &&
      ((message.kind === "request" && reply.rootID === message.id && reply.senderID === message.targetID && reply.targetID === message.senderID) ||
       (message.kind === "question" && reply.parentID === message.id && reply.senderID === message.targetID)))
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  }

  private participant(sessionID: string, record: ChatMessage): void {
    if (record.senderID !== sessionID && record.targetID !== sessionID) throw new SchedulerError("not-found", "Message not found for this chat");
  }

  async detail(sessionID: string, id: string) {
    await this.host.inspect(sessionID); const record = this.store.get(id); this.participant(sessionID, record);
    return { message: record, results: this.results(record).filter(reply => reply.senderID === sessionID || reply.targetID === sessionID),
      ...(this.runtimeIssues.has(record.targetID) ? { runtimeError: this.runtimeIssues.get(record.targetID) } : {}) };
  }

  async list(sessionID: string, input: { direction?: "all" | "sent" | "received"; state?: ChatMessage["transport"]; cursor?: string; limit?: number } = {}) {
    await this.host.inspect(sessionID);
    const limit = input.limit ?? chatLimits.pageSize, direction = input.direction ?? "all";
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > chatLimits.maxPageSize || !["all", "sent", "received"].includes(direction)) throw new SchedulerError("invalid-input", "Invalid message page limit or direction");
    const records = this.store.list().filter(record =>
      (direction === "sent" ? record.senderID === sessionID : direction === "received" ? record.targetID === sessionID : record.senderID === sessionID || record.targetID === sessionID) &&
      (input.state === undefined || record.transport === input.state)).sort((a, b) => a.id.localeCompare(b.id));
    const page = records.filter(record => input.cursor === undefined || record.id.localeCompare(input.cursor) > 0);
    const messages = page.slice(0, limit);
    return { messages, ...(page.length > limit ? { cursor: messages.at(-1)!.id } : {}) };
  }

  async cancel(sessionID: string, id: string): Promise<ChatMessage> {
    await this.host.inspect(sessionID);
    return this.store.write(records => {
      const previous = records.find(record => record.id === id && record.senderID === sessionID);
      if (!previous) throw new SchedulerError("not-found", "Message not found for this sender");
      if (previous.admission || !["pending", "cancelled"].includes(previous.transport)) throw new SchedulerError("invalid-input", "Only messages before admission intent can be cancelled");
      const record: ChatMessage = { ...previous, transport: "cancelled", updatedAt: this.now(), revision: previous.revision + 1 };
      return { record, result: record };
    });
  }
}
