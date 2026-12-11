import { existsSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { chatLimits } from "../src/chat-message.js";

test("storage documentation matches limits and makes no unsupported delivery claims", () => {
  const text = readFileSync("docs/chat-messaging.md", "utf8");
  for (const number of [chatLimits.textBytes.toLocaleString("en-US"), String(chatLimits.keyLength), String(chatLimits.perTarget),
    chatLimits.perLocation.toLocaleString("en-US"), String(chatLimits.depth), String(chatLimits.pageSize), String(chatLimits.maxPageSize)]) expect(text).toContain(number);
  expect(text).toContain("no automatic expiry"); expect(text).toContain("after persistence succeeds");
  expect(text).toContain("not that the host has accepted"); expect(text).toContain("does not start OpenCode automatically");
});

test("walkthrough uses derived reply destinations and distinguishes subagents and task claims", () => {
  const text = readFileSync("docs/chat-messaging.md", "utf8");
  expect(text).toContain('sessionID: "B"'); expect(text).toContain('messageID: requestID');
  expect(text).toContain('messageID: questionID'); expect(text).toContain('kind: "question"');
  expect(text).toContain('outcome: "succeeded"'); expect(text).toContain("target is derived as A");
  expect(text).toContain("Subagents remain"); expect(text).toContain("up to depth 16");
  expect(text).toContain("not independent proof");
});

test("recovery docs distinguish durable acceptance, handoff uncertainty and business completion", () => {
  const text = readFileSync("docs/chat-messaging.md", "utf8");
  for (const state of ["pending", "admitting", "queued", "delivered", "unresolved", "failed", "cancelled"]) expect(text).toContain(`\`${state}\``);
  expect(text).toContain("block its target indefinitely"); expect(text).toContain("at least 30 seconds");
  expect(text).toContain("no exactly-once task guarantee"); expect(text).toContain("without automatic resubmission");
});

test("both README languages document identical messaging tools schemas and scope limitations", () => {
  for (const file of ["README.md", "README.de.md"]) {
    const text = readFileSync(file, "utf8");
    for (const tool of ["chat_targets", "chat_send", "chat_reply", "chat_messages", "chat_message", "chat_cancel"]) expect(text).toContain(`\`${tool}\``);
    for (const field of ['kind: "request"', 'kind: "result"', 'outcome: "succeeded"', 'idempotencyKey: "review-v2"']) expect(text).toContain(field);
    expect(text).toContain("docs/chat-messaging.md"); expect(text).toContain("unresolved");
    expect(text).toContain("30 Sekunden".replace(" Sekunden", file === "README.md" ? " seconds" : " Sekunden"));
  }
});

test("every OpenSpec scenario has a concrete verification index entry", () => {
  const delta = "openspec/changes/add-inter-chat-messaging/specs/chat-messaging/spec.md";
  const spec = readFileSync(existsSync(delta) ? delta : "openspec/specs/chat-messaging/spec.md", "utf8");
  const docs = readFileSync("docs/chat-messaging.md", "utf8");
  const names = [...spec.matchAll(/^#### Scenario: (.+)$/gm)].map(match => match[1]!);
  expect(names).toHaveLength(28);
  for (const name of names) expect(docs).toContain(`**${name}** —`);
});
