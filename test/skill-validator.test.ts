import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  extractReferenceLinks,
  isSkillFilePath,
  parseFrontmatter,
  validateSkillFile,
} from "../src/skill-validator.ts";

test("parseFrontmatter parses single-line, quoted, and folded/literal block scalars", () => {
  const parsed = parseFrontmatter(
    [
      "---",
      'name: "my-skill"',
      "description: >-",
      "  Extract tables from PDFs.",
      "  Use when processing invoices.",
      "---",
      "# Body",
    ].join("\n"),
  );

  assert.equal(parsed.hasFrontmatter, true);
  assert.equal(parsed.fields.name, "my-skill");
  assert.equal(parsed.fields.description, "Extract tables from PDFs. Use when processing invoices.");
  assert.equal(parsed.body.trim(), "# Body");
});

test("extractReferenceLinks finds unique relative references/ paths and ignores placeholders/traversal", () => {
  const links = extractReferenceLinks(
    [
      "Read [rollback guide](references/rollback.md#step-2) when rolling back.",
      "See `references/error-codes.md` and `./references/sub/timeouts.md`.",
      "Ignore `references/<topic>.md` and `references/../secret.md`.",
    ].join("\n"),
  );

  assert.deepEqual(links, [
    "references/error-codes.md",
    "references/rollback.md",
    "references/sub/timeouts.md",
  ]);
});

test("validateSkillFile detects frontmatter errors, dir-name mismatch warnings, and missing references", () => {
  const root = mkdtempSync(join(tmpdir(), "pi-learn-validator-"));
  try {
    assert.equal(isSkillFilePath("/a/b/SKILL.md"), true);
    assert.equal(isSkillFilePath("/a/b/AGENTS.md"), false);

    // Valid skill with existing and missing references
    const skillDir = join(root, "db-ops");
    mkdirSync(join(skillDir, "references"), { recursive: true });
    writeFileSync(join(skillDir, "references", "retry.md"), "# Retry\n", "utf8");
    const skillPath = join(skillDir, "SKILL.md");
    writeFileSync(
      skillPath,
      [
        "---",
        "name: db-ops",
        "description: Database operations runbook. Use for migrations and lock debugging.",
        "---",
        "",
        "See `references/retry.md` and [locks](references/locks.md).",
      ].join("\n"),
      "utf8",
    );

    const result = validateSkillFile(skillPath);
    assert.equal(result.valid, true);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(result.missingReferences, ["references/locks.md"]);

    // Invalid skill: bad name, dir mismatch, missing description
    const badDir = join(root, "other-dir");
    mkdirSync(badDir, { recursive: true });
    const badPath = join(badDir, "SKILL.md");
    writeFileSync(badPath, "---\nname: Bad--Name\n---\n# Bad\n", "utf8");

    const badResult = validateSkillFile(badPath);
    assert.equal(badResult.valid, false);
    assert.ok(badResult.errors.some((e) => e.includes("lowercase letters")));
    assert.ok(badResult.errors.some((e) => e.includes("description")));
    assert.ok(badResult.warnings.some((w) => w.includes("parent directory")));

    // Missing frontmatter entirely
    const noFmPath = join(badDir, "SKILL.md");
    writeFileSync(noFmPath, "# Just markdown\n", "utf8");
    const noFmResult = validateSkillFile(noFmPath);
    assert.equal(noFmResult.valid, false);
    assert.ok(noFmResult.errors.some((e) => e.includes("frontmatter")));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
