import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

const SKILL_NAME_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_SKILL_NAME_LENGTH = 64;
const MAX_SKILL_DESCRIPTION_LENGTH = 1024;

export interface ParsedFrontmatter {
  hasFrontmatter: boolean;
  fields: Record<string, string>;
  body: string;
  error?: string;
}

export interface SkillValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  missingReferences: string[];
  referencedFiles: string[];
  parsedName?: string;
  parsedDescription?: string;
}

export function isSkillFilePath(filePath: string): boolean {
  return basename(filePath) === "SKILL.md";
}

function unquoteYamlScalar(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Lightweight YAML frontmatter parser supporting single-line scalars and
 * folded/literal block scalars (`>`, `>-`, `|`, `|-`) commonly used in SKILL.md.
 */
export function parseFrontmatter(markdown: string): ParsedFrontmatter {
  const normalized = markdown.replace(/^\uFEFF/, "");
  const lines = normalized.split(/\r?\n/);

  if (lines.length === 0 || lines[0]?.trim() !== "---") {
    return {
      hasFrontmatter: false,
      fields: {},
      body: normalized,
      error: "Missing YAML frontmatter opening `---` on line 1.",
    };
  }

  let closingIndex = -1;
  for (let i = 1; i < lines.length; i++) {
    const trimmed = lines[i]!.trim();
    if (trimmed === "---" || trimmed === "...") {
      closingIndex = i;
      break;
    }
  }

  if (closingIndex === -1) {
    return {
      hasFrontmatter: false,
      fields: {},
      body: normalized,
      error: "Unterminated YAML frontmatter (missing closing `---`).",
    };
  }

  const fields: Record<string, string> = {};
  const fmLines = lines.slice(1, closingIndex);

  let i = 0;
  while (i < fmLines.length) {
    const line = fmLines[i]!;
    if (!line.trim() || line.trimStart().startsWith("#")) {
      i++;
      continue;
    }

    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) {
      i++;
      continue;
    }

    const key = match[1]!;
    const rawValue = match[2]!.trim();

    if (
      rawValue === ">" ||
      rawValue === ">-" ||
      rawValue === ">+" ||
      rawValue === "|" ||
      rawValue === "|-" ||
      rawValue === "|+" ||
      rawValue === ""
    ) {
      const isLiteral = rawValue.startsWith("|");
      const blockLines: string[] = [];
      let j = i + 1;
      while (j < fmLines.length) {
        const nextLine = fmLines[j]!;
        if (nextLine.trim() === "") {
          blockLines.push("");
          j++;
          continue;
        }
        if (/^[ \t]+/.test(nextLine)) {
          blockLines.push(nextLine.replace(/^[ \t]+/, ""));
          j++;
          continue;
        }
        break;
      }

      if (blockLines.length > 0) {
        const joined = isLiteral
          ? blockLines.join("\n").trim()
          : blockLines
              .map((l) => l.trim())
              .filter((l) => l.length > 0)
              .join(" ")
              .trim();
        fields[key] = joined;
      } else {
        fields[key] = "";
      }
      i = j;
      continue;
    }

    fields[key] = unquoteYamlScalar(rawValue);
    i++;
  }

  return {
    hasFrontmatter: true,
    fields,
    body: lines.slice(closingIndex + 1).join("\n"),
  };
}

/**
 * Extract unique relative `references/...` file paths referenced in SKILL.md body
 * (from Markdown links `[...](references/...)` or inline code `` `references/...` ``).
 */
export function extractReferenceLinks(markdownBody: string): string[] {
  const found = new Set<string>();
  const patterns = [
    /\]\(\s*(?:\.\/)?(references\/[^\s)#]+?)(?:#[^\s)]*)?\s*\)/g,
    /`(?:\.\/)?(references\/[^`\s#]+?)(?:#[^`\s]*)?`/g,
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(markdownBody)) !== null) {
      let candidate = match[1]!.replace(/[.,;:!?]+$/, "");
      candidate = candidate.split("\\").join("/");
      if (!candidate || candidate.endsWith("/")) continue;
      if (candidate.includes("..")) continue;
      if (candidate.includes("<") || candidate.includes(">") || candidate.includes("*")) continue;
      found.add(candidate);
    }
  }

  return [...found].sort();
}

export function validateSkillFile(
  skillFilePath: string,
  explicitContent?: string,
): SkillValidationResult {
  const resolvedPath = resolve(skillFilePath);
  const errors: string[] = [];
  const warnings: string[] = [];

  let content: string;
  if (explicitContent !== undefined) {
    content = explicitContent;
  } else {
    try {
      content = readFileSync(resolvedPath, "utf8");
    } catch (err) {
      return {
        valid: false,
        errors: [`Unable to read SKILL.md: ${err instanceof Error ? err.message : String(err)}`],
        warnings: [],
        missingReferences: [],
        referencedFiles: [],
      };
    }
  }

  const parsed = parseFrontmatter(content);
  if (!parsed.hasFrontmatter) {
    errors.push(parsed.error ?? "Missing YAML frontmatter.");
  }

  const name = parsed.fields.name?.trim();
  const description = parsed.fields.description?.trim();

  if (!name) {
    errors.push("Frontmatter is missing required `name` field.");
  } else {
    if (name.length > MAX_SKILL_NAME_LENGTH) {
      errors.push(`Skill \`name\` exceeds ${MAX_SKILL_NAME_LENGTH} characters (${name.length}).`);
    }
    if (!SKILL_NAME_REGEX.test(name)) {
      errors.push(
        `Skill \`name\` ("${name}") must use lowercase letters, numbers, and single hyphens only (no leading/trailing/consecutive hyphens).`,
      );
    }
    const parentDirName = basename(dirname(resolvedPath));
    if (parentDirName && parentDirName !== name) {
      warnings.push(
        `Skill \`name\` ("${name}") differs from parent directory ("${parentDirName}"); matching names are recommended for portability.`,
      );
    }
  }

  if (!description) {
    errors.push("Frontmatter is missing required `description` field.");
  } else if (description.length > MAX_SKILL_DESCRIPTION_LENGTH) {
    errors.push(
      `Skill \`description\` exceeds ${MAX_SKILL_DESCRIPTION_LENGTH} characters (${description.length}).`,
    );
  }

  const referencedFiles = extractReferenceLinks(parsed.body);
  const skillDir = dirname(resolvedPath);
  const missingReferences = referencedFiles.filter(
    (relPath) => !existsSync(resolve(skillDir, relPath)),
  );

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    missingReferences,
    referencedFiles,
    parsedName: name || undefined,
    parsedDescription: description || undefined,
  };
}
