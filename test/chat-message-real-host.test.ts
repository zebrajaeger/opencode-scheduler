import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import path from "node:path";
import { expect, test } from "vitest";

// Dedicated data/config roots and loopback model: never attach to the user's service.
test.runIf(process.env.SCHEDULER_REAL_HOST === "1")("isolated chats exchange correlated durable messages without OpenChamber", async () => {
  const root = await mkdtemp(path.join(process.env.SCHEDULER_TEST_TMP ?? "C:/Users/Lars.Brandt/AppData/Local/Temp/opencode", "scheduler-chat-real-"));
  const project = path.join(root, "project"), config = path.join(root, "config", "opencode");
  await mkdir(project, { recursive: true }); await mkdir(config, { recursive: true });
  const requests: unknown[] = [], handled = new Set<string>(); let sequence = 0;
  let releaseHold: (() => void) | undefined, holdSeen = false;
  const model = createServer(async (request, response) => {
    let raw = ""; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw || "{}"); requests.push(body);
    if (request.url?.endsWith("/models")) { response.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}'); return; }
    const last = body.messages?.at(-1), text = typeof last?.content === "string" ? last.content : "";
    if (last?.role === "user" && (text === "HOLD_CHAT" || text.includes("CHAT_HOLD_ADMISSION") && !text.startsWith("CONTROL:"))) { holdSeen = true; await new Promise<void>(resolve => { releaseHold = resolve; response.on("close", resolve); }); }
    let delta: unknown = { content: "Fixture chat response" }, finish = "stop";
    if (last?.role === "user" && text.startsWith("CONTROL:") && !handled.has(text)) {
      handled.add(text); const action = JSON.parse(text.slice(8));
      delta = { tool_calls: [{ index: 0, id: `call_${++sequence}`, type: "function", function: { name: action.name, arguments: JSON.stringify(action.args) } }] }; finish = "tool_calls";
    }
    response.writeHead(200, { "content-type": "text/event-stream" });
    const frame = (part: unknown, reason: string | null) => ({ id: "fixture", object: "chat.completion.chunk", created: 1,
      model: "scheduler-test", choices: [{ index: 0, delta: part, finish_reason: reason }] });
    response.write(`data: ${JSON.stringify(frame(delta, null))}\n\n`); response.write(`data: ${JSON.stringify(frame({}, finish))}\n\n`); response.end("data: [DONE]\n\n");
  });
  model.listen(0, "127.0.0.1"); await once(model, "listening");
  const address = model.address(); if (!address || typeof address === "string") throw new Error("No mock address");
  await writeFile(path.join(config, "opencode.json"), JSON.stringify({ plugins: [path.resolve(".")], model: { providerID: "scheduler-test", model: "scheduler-test" },
    permissions: [{ action: "shell", resource: "*", effect: "deny" }], providers: { "scheduler-test": { package: "@opencode/ai/providers/openai-compatible", env: [],
      settings: { baseURL: `http://127.0.0.1:${address.port}/v1`, apiKey: "local-fixture-only" },
      models: { "scheduler-test": { name: "Fixture", capabilities: { toolCall: true }, limit: { context: 64000, output: 2000 } } } } } }));
  const inherited: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) if (/^(path|pathext|systemroot|windir|comspec|temp|tmp|programfiles|programfiles\(x86\))$/i.test(key)) inherited[key] = value;
  const env = { ...inherited, HOME: root, USERPROFILE: root, XDG_DATA_HOME: path.join(root, "data"), XDG_CACHE_HOME: path.join(root, "cache"),
    XDG_STATE_HOME: path.join(root, "state"), XDG_CONFIG_HOME: path.join(root, "config"), OPENCODE_CONFIG_DIR: config, OPENCODE_TEST_HOME: root, OPENCODE_PASSWORD: "isolated-test-password" };
  const binary = process.env.SCHEDULER_OPENCODE_BIN ?? "C:/nvm4w/nodejs/node_modules/@opencode/cli/bin/opencode.exe";
  let server: ChildProcess | undefined, output = "", origin = "";
  const headers = { authorization: `Basic ${Buffer.from("opencode:isolated-test-password").toString("base64")}`, "content-type": "application/json" };
  const api = async (route: string, body?: unknown) => {
    const response = await fetch(origin + route, { headers, method: body === undefined ? "GET" : "POST", ...(body !== undefined ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(90_000) });
    if (!response.ok) throw new Error(`${route}: ${response.status} ${(await response.text()).slice(0, 2000)}`);
    return response.status === 204 ? undefined : response.json();
  };
  const waitUntil = async (condition: () => Promise<boolean>, label: string) => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) { if (await condition()) return; await new Promise(resolve => setTimeout(resolve, 200)); }
    throw new Error(`Timed out: ${label}; ${output.slice(-2000)}`);
  };
  const start = async () => {
    let current = ""; server = spawn(binary, ["serve", "--hostname", "127.0.0.1", "--port", "0"], { cwd: project, env, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [server.stdout, server.stderr]) stream?.on("data", chunk => { current += String(chunk); output += String(chunk); });
    server.on("error", error => { current += String(error); });
    await waitUntil(async () => { const match = current.match(/http:\/\/127\.0\.0\.1:\d+/); if (match) { origin = match[0]; return true; } if (server?.exitCode !== null) throw new Error(current); return false; }, "host startup");
  };
  const stop = async () => { if (server && server.exitCode === null) { const exit = once(server, "exit"); server.kill(); await exit; } };
  const history = async (id: string) => (await api(`/api/session/${id}/message?order=asc&limit=200`)).data;
  const control = async (id: string, name: string, args: unknown, ok = true) => {
    await api(`/api/session/${id}/prompt`, { text: `CONTROL:${JSON.stringify({ nonce: ++sequence, name, args })}`, delivery: "queue" });
    await api(`/api/experimental/session/${id}/wait`, {});
    const messages = await history(id), tool = messages.filter((message: any) => message.type === "assistant").flatMap((message: any) => message.content)
      .filter((part: any) => part.type === "tool" && part.name === name).at(-1);
    expect(tool?.state.status).toBe("completed");
    const result = JSON.parse(tool.state.content.find((part: any) => part.type === "text").text); expect(result.ok, JSON.stringify(result)).toBe(ok); return result;
  };
  const delivered = async (id: string, marker: string) => waitUntil(async () => (await history(id)).some((message: any) => message.type === "user" && message.text.includes(marker)), marker);
  try {
    await start(); const version = (await api("/api/info")).version;
    if (process.env.SCHEDULER_EXPECTED_VERSION) expect(version).toBe(process.env.SCHEDULER_EXPECTED_VERSION);
    const a = (await api("/api/session", { location: { directory: project }, title: "Existing A" })).data.id;
    const b = (await api("/api/session", { location: { directory: project }, title: "Existing B" })).data.id;
    const c = (await api("/api/session", { location: { directory: project }, title: "Unrelated C" })).data.id;
    const before = (await api(`/api/session/${b}`)).data;
    const candidates = (await control(a, "chat_targets", {})).result; expect(candidates.targets.some((target: any) => target.sessionID === b)).toBe(true);
    await api(`/api/session/${b}/prompt`, { text: "HOLD_CHAT", delivery: "queue" }); await waitUntil(async () => holdSeen, "busy recipient");
    const sent = (await control(a, "chat_send", { sessionID: b, text: "CHAT_REQUEST", kind: "request", idempotencyKey: "request" })).result;
    expect(sent.transport).toBe("pending"); expect((await history(b)).some((m: any) => m.type === "user" && m.text.includes("CHAT_REQUEST"))).toBe(false);
    releaseHold?.(); await delivered(b, "CHAT_REQUEST"); await api(`/api/experimental/session/${b}/wait`, {});
    const question = (await control(b, "chat_reply", { messageID: sent.id, text: "CHAT_QUESTION", kind: "question", idempotencyKey: "question" })).result;
    await delivered(a, "CHAT_QUESTION"); await api(`/api/experimental/session/${a}/wait`, {});
    const answer = (await control(a, "chat_reply", { messageID: question.id, text: "CHAT_ANSWER", idempotencyKey: "answer" })).result;
    await delivered(b, "CHAT_ANSWER"); await api(`/api/experimental/session/${b}/wait`, {});
    const result = (await control(b, "chat_reply", { messageID: sent.id, text: "CHAT_RESULT", kind: "result", outcome: "succeeded", idempotencyKey: "result" })).result;
    await delivered(a, "CHAT_RESULT"); await api(`/api/experimental/session/${a}/wait`, {});
    const detail = (await control(a, "chat_message", { messageID: sent.id })).result;
    expect(detail.message.execution).toBe("succeeded"); expect(detail.results).toHaveLength(1);
    expect((await control(c, "chat_message", { messageID: sent.id }, false)).error.code).toBe("not-found");
    const after = (await api(`/api/session/${b}`)).data;
    expect(after.model).toEqual(before.model); expect(after.agent).toEqual(before.agent); expect(after.permissions).toEqual(before.permissions);
    const recovery: Record<string, unknown> = {};
    if (process.env.SCHEDULER_CHAT_RECOVERY === "1") {
      // Consume a pending send while its recipient is actively held; restart private host.
      holdSeen = false; await api(`/api/session/${b}/prompt`, { text: "HOLD_CHAT", delivery: "queue" }); await waitUntil(async () => holdSeen, "held recipient before reload");
      const pending = (await control(a, "chat_send", { sessionID: b, text: "CHAT_RESTART_PENDING", idempotencyKey: "restart-pending" })).result;
      expect(pending.transport).toBe("pending"); await stop(); releaseHold?.(); await start();
      // Session history reads alone do not activate the owning plugin location.
      // Invoke a tool in its existing sender to re-enter that location explicitly.
      recovery.afterActivation = (await control(a, "chat_message", { messageID: pending.id })).result;
      recovery.targetAfterActivation = (await api(`/api/session/${b}`)).data;
      await writeFile(path.join(root, "recovery-progress.json"), JSON.stringify(recovery, null, 2));
      // The crashed foreground turn can leave busy > idle persisted even though
      // outcome says succeeded. Let the host settle it through ordinary input;
      // the scheduler must not infer idle from that unrelated outcome field.
      await api(`/api/session/${b}/prompt`, { text: "RECOVER_FOREGROUND", delivery: "queue" });
      await api(`/api/experimental/session/${b}/wait`, {});
      await delivered(b, "CHAT_RESTART_PENDING"); await api(`/api/experimental/session/${b}/wait`, {});
      expect((await history(b)).filter((m: any) => m.type === "user" && m.text.includes("CHAT_RESTART_PENDING"))).toHaveLength(1);
      const restored = (await control(a, "chat_message", { messageID: pending.id })).result;
      expect(restored.message.transport).toBe("delivered"); recovery.pending = restored;
      // Admit another message while the deterministic model deliberately holds its execution.
      const held = (await control(a, "chat_send", { sessionID: b, text: "CHAT_HOLD_ADMISSION", idempotencyKey: "held-admission" })).result;
      await delivered(b, "CHAT_HOLD_ADMISSION");
      await stop(); releaseHold?.(); await start();
      const unresolved = (await control(a, "chat_message", { messageID: held.id })).result;
      expect(unresolved.message.transport).toBe("unresolved");
      expect((await history(b)).filter((m: any) => m.type === "user" && m.text.includes("CHAT_HOLD_ADMISSION"))).toHaveLength(1);
      recovery.unresolved = unresolved;
      const routine = (await control(a, "automation_create", { prompt: "CHAT_CONTENDED_AUTOMATION", schedule: { kind: "interval", intervalSeconds: 30 }, target: { kind: "existing", sessionID: b } })).result;
      const blocked = (await control(a, "chat_send", { sessionID: b, text: "CHAT_BLOCKED_BY_RECOVERY", idempotencyKey: "blocked" })).result;
      await control(b, "timer_start", { mode: "once", prompt: "CHAT_CONTENDED_TIMER", delaySeconds: 30 });
      await new Promise(resolve => setTimeout(resolve, 32_000));
      const blockedState = (await control(a, "chat_message", { messageID: blocked.id })).result;
      expect(blockedState.message.transport).toBe("pending");
      expect((await history(b)).some((m: any) => m.type === "user" && !m.text.startsWith("CONTROL:") && /CHAT_CONTENDED_TIMER|CHAT_CONTENDED_AUTOMATION|CHAT_BLOCKED_BY_RECOVERY/.test(m.text))).toBe(false);
      await control(a, "automation_pause", { automationId: routine.id }); recovery.blocked = blockedState;
      if (process.env.SCHEDULER_ROLLBACK_PACKAGE) {
        const configPath = path.join(config, "opencode.json");
        const saved = await readFile(configPath, "utf8"), previous = JSON.parse(saved);
        previous.plugins = [path.resolve(process.env.SCHEDULER_ROLLBACK_PACKAGE)];
        await stop(); await writeFile(configPath, JSON.stringify(previous)); await start();
        // A real old-version tool invocation activates the same location and store.
        expect((await control(a, "timer_list", {})).result).toEqual([]);
        await stop(); await writeFile(configPath, saved); await start();
        const afterRollback = (await control(a, "chat_message", { messageID: held.id })).result;
        const pendingAfterRollback = (await control(a, "chat_message", { messageID: blocked.id })).result;
        expect(afterRollback.message).toMatchObject({ id: held.id, text: "CHAT_HOLD_ADMISSION", transport: "unresolved", admission: unresolved.message.admission });
        expect(pendingAfterRollback.message).toMatchObject({ id: blocked.id, text: "CHAT_BLOCKED_BY_RECOVERY", transport: "pending", idempotencyKey: "blocked" });
        expect((await history(b)).filter((m: any) => m.type === "user" && m.text.includes("CHAT_HOLD_ADMISSION"))).toHaveLength(1);
        recovery.rollback = { package: process.env.SCHEDULER_ROLLBACK_PACKAGE, afterRollback, pendingAfterRollback };
      }
    }
    await writeFile(path.join(root, "evidence.json"), JSON.stringify({ version, a, b, candidates, sent, question, answer, result, detail, before, after, recovery }, null, 2));
    console.log(`Chat messaging evidence: ${root}; OpenCode ${version}`);
  } finally {
    releaseHold?.(); await stop(); model.closeAllConnections(); await new Promise<void>(resolve => model.close(() => resolve()));
    await writeFile(path.join(root, "host.log"), output); await writeFile(path.join(root, "requests.json"), JSON.stringify(requests, null, 2));
  }
}, 420_000);
