import { existsSync, readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";

test("automation audit names every requirement and scenario and leaves smoke execution status explicit", () => {
  const root = "openspec/changes/archive/2026-11-27-add-persistent-prompt-automations/specs";
  const audit = readFileSync("docs/automation-scenario-audit.md", "utf8");
  for (const capability of readdirSync(root)) {
    const spec = readFileSync(`${root}/${capability}/spec.md`, "utf8");
    for (const heading of spec.matchAll(/^#{3,4} (?:Requirement|Scenario): (.+)$/gm)) expect(audit).toContain(heading[1]!.trim());
  }
  const smoke = readFileSync("docs/smoke-test.md", "utf8");
  for (let id = 1; id <= 12; id++) expect(smoke).toContain(`A${String(id).padStart(2, "0")} —`);
  expect(audit).toContain("not a passing result");
  expect(smoke).toContain("A hard-coded model response containing a link is not evidence that tool approval was exercised");
});

test("recovery diagnostics distinguish unresolved evidence approval and UI versus server lifetime", () => {
  const docs = readFileSync("docs/development.md", "utf8");
  for (const phrase of ["unresolved", "Offline completion", "gated indefinitely", "target-unavailable", "setup-unresolved", "tombstone", "already admitted input", "Closing a UI", "not live PR-provider access or UI certification"]) expect(docs).toContain(phrase);
});

test("weekday catch-up documentation separates deterministic coverage and unexecuted manual evidence", () => {
  const docs = readFileSync("docs/development.md", "utf8"), smoke = readFileSync("docs/smoke-test.md", "utf8");
  for (const phrase of ["unadmitted catch-up survives repeated restart", "one coalesced obligation", "no external launch",
    "failed/interrupted/unresolved", "exactly-once task-success", "shared spacing", "ordinary permissions"]) expect(docs).toContain(phrase);
  for (const phrase of ["C01 —", "unexecuted manual check", "same pending occurrence survives", "Monday 09:00", "no duplicate prompt"]) expect(smoke).toContain(phrase);
});

test("bilingual weekday examples show explicit inputs and missed-start-only limits", () => {
  for (const file of ["README.md", "README.de.md"]) {
    const text = readFileSync(file, "utf8");
    for (const phrase of ['prompt: "XXXX"', 'target: { "kind": "current" }', '"timeZone": "Europe/Berlin"',
      'missedPolicy: "catch-up-once"', "C01", "docs/smoke-test.md"]) expect(text).toContain(phrase);
  }
  const en = readFileSync("README.md", "utf8"), de = readFileSync("README.de.md", "utf8");
  for (const phrase of ["must clarify", "survives another restart", "ordinary permissions", "failed or interrupted runs", "unexecuted"]) expect(en).toContain(phrase);
  for (const phrase of ["muss der Agent nachfragen", "weiteren Neustart", "normale Tool-Freigaben", "fehlgeschlagener oder abgebrochener Läufe", "noch nicht ausgeführt"]) expect(de).toContain(phrase);
});

test("completed client fixture evidence names every smoke check and retains safety limits", () => {
  const evidence = readFileSync("docs/automation-ui-verification.md", "utf8");
  for (let id = 1; id <= 12; id++) expect(evidence).toContain(`| A${String(id).padStart(2, "0")} `);
  for (const phrase of ["2.4.1", "2.8.0", "deterministic fixtures", "not arbitrary natural-language", "tombstone", "not cleared",
    "ui-misfire-before.json", "ui-misfire-after.json", "ui-final-cleanup.json", "ui-deferred-coalescing.json", "console"]) expect(evidence).toContain(phrase);
  expect(evidence).not.toContain("| Partial pending");
  expect(evidence).not.toContain("| Pending final cleanup");
  for (const readme of ["README.md", "README.de.md"]) expect(readFileSync(readme, "utf8")).toContain("docs/automation-ui-verification.md");
});

test("historical automation requirements retain exact bodies except explicitly planned evolution", () => {
  const root = "openspec/changes/archive/2026-11-27-add-persistent-prompt-automations/specs";
  const change = "reliable-weekday-catch-up";
  const active = `openspec/changes/${change}`;
  const archived = readdirSync("openspec/changes/archive").filter(name => name.endsWith(`-${change}`));
  expect(archived.length).toBeLessThanOrEqual(1);
  const changeRoot = existsSync(active) ? active : `openspec/changes/archive/${archived[0]}`;
  const requirements = (text: string) => [...text.matchAll(/^### Requirement: (.+)\n([\s\S]*?)(?=^### Requirement: |$(?![\s\S]))/gm)];
  for (const capability of readdirSync(root)) {
    const main = readFileSync(`openspec/specs/${capability}/spec.md`, "utf8");
    const deltaPath = `${changeRoot}/specs/${capability}/spec.md`;
    const delta = existsSync(deltaPath) ? readFileSync(deltaPath, "utf8") : "";
    const planned = requirements(delta);
    if (delta) expect(delta).toContain("## MODIFIED Requirements");
    expect(main).not.toMatch(/^## (ADDED|MODIFIED|REMOVED|RENAMED) Requirements/m);
    const historical = requirements(readFileSync(`${root}/${capability}/spec.md`, "utf8"));
    // Apply the explicit replacements in memory; do not modify main or archived evidence.
    let merged = main;
    for (const replacement of planned) {
      expect(historical.some(block => block[1] === replacement[1])).toBe(true);
      const current = requirements(main).find(block => block[1] === replacement[1])!;
      expect(current).toBeDefined();
      merged = merged.replace(current[0], replacement[0]);
      expect(requirements(merged).find(block => block[1] === replacement[1])?.[0].trim()).toBe(replacement[0].trim());
    }
    for (const block of historical) {
      const replacement = planned.find(candidate => candidate[1] === block[1]);
      const current = requirements(main).find(candidate => candidate[1] === block[1])?.[0].trim();
      const allowed = replacement
        ? existsSync(active) ? [block[0].trim(), replacement[0].trim()] : [replacement[0].trim()]
        : [block[0].trim()];
      expect(allowed).toContain(current);
      if (replacement) {
        // Requirement evolution must retain all previously specified scenario names.
        for (const scenario of block[0].matchAll(/^#### Scenario: (.+)$/gm)) expect(replacement[0]).toContain(scenario[0]);
      }
    }
  }
});
