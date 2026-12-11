#!/usr/bin/env node
/**
 * Refuses to let secrets, private workspace links, or non-public registry URLs
 * into this repository. Scans tracked and untracked files (minus node_modules
 * and gitignored paths) and checks that every lockfile resolves packages from
 * the public npm registry. Exit 1 on any hit.
 */
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const PATTERNS = [
  { name: "Slack channel or user id", regex: /\b[CUW]0[A-Z0-9]{8,10}\b/g },
  { name: "Slack token", regex: /\bxox[abeoprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: "Slack app token", regex: /\bxapp-[A-Za-z0-9-]{10,}\b/g },
  { name: "Slack webhook", regex: /hooks\.slack\.com\/services\//gi },
  { name: "Slack workspace link", regex: /\b[\w-]+\.slack\.com\/(archives|files|team)\//gi },
  { name: "Private key block", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: "AWS access key", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  {
    name: "API token",
    regex: /\b(?:crsr_|ghp_|gho_|ghu_|ghs_|github_pat_|glpat-|sk-(?:ant-|proj-)?|[sr]k_(?:live|test)_|lin_api_|ntn_|AIza)[A-Za-z0-9_-]{16,}/g,
  },
  { name: "xAI API key", regex: /\bxai-[A-Za-z0-9]{32,}/g },
  { name: "Grok API key", regex: /\bgrok_[0-9A-Fa-f]{32}_[0-9A-Fa-f]{64}\b/g },
  { name: "JSON Web Token", regex: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { name: "Generic API key assignment", regex: /(api[_-]?key|secret|token)\s*[:=]\s*["'][A-Za-z0-9_\-]{24,}["']/gi },
  // Short placeholders such as https://user:secret@host stay allowed.
  { name: "Credential in URL", regex: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/?#@:]*:[A-Za-z0-9_\-.~%]{16,}@/gi },
  { name: "Token in URL query", regex: /[?&](access_token|auth|key|token|api_key)=[A-Za-z0-9_\-.~%]{16,}/gi },
  { name: "Notion link", regex: /notion\.(so|site|com)\//gi },
  { name: "Linear link", regex: /linear\.app\//gi },
];

export const NPM_REGISTRY_HOST = "registry.npmjs.org";

const BASE64_DATA_URI = /data:[a-z0-9.+-]+\/[a-z0-9.+-]+(?:;[a-z0-9.+_-]+=[a-z0-9.+_-]+)*;base64,[A-Za-z0-9+/=]+/gi;

function firstMatch(regex, text) {
  regex.lastIndex = 0;
  return regex.exec(text);
}

/** Strips inline base64 data URIs (fonts/images) while preserving line numbers. */
export function stripBase64DataUris(text) {
  return text.replace(BASE64_DATA_URI, (match) => "data:stripped" + "\n".repeat((match.match(/\n/g) ?? []).length));
}

/** Every `resolved` URL in a lockfile that is not https on the public npm registry. */
export function foreignResolvedUrls(lockfileText) {
  const foreign = [];
  const visit = (value) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value !== null && typeof value === "object") {
      for (const [key, nested] of Object.entries(value)) {
        if (key === "resolved" && typeof nested === "string") {
          // Workspace links resolve to a relative path, not a URL.
          if (nested.includes(":") && !isPublicRegistryUrl(nested)) {
            foreign.push(nested);
          }
        } else {
          visit(nested);
        }
      }
    }
  };
  visit(JSON.parse(lockfileText));
  return foreign;
}

function isPublicRegistryUrl(value) {
  if (!URL.canParse(value)) {
    return false;
  }
  const url = new URL(value);
  return url.protocol === "https:" && url.host === NPM_REGISTRY_HOST && !url.username && !url.password;
}

/** Returns the scanned files and one hit per pattern per file path or file. */
export function sweep({ cwd = process.cwd() } = {}) {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd, encoding: "utf8" })
    .split("\n")
    .filter((f) => f && !f.startsWith("node_modules/"));

  const hits = [];
  for (const file of files) {
    for (const { name, regex } of PATTERNS) {
      const match = firstMatch(regex, file);
      if (match !== null) {
        hits.push({ file, line: 0, name: `${name} in file path`, match: match[0] });
      }
    }

    let rawText;
    try {
      rawText = readFileSync(join(cwd, file), "utf8");
    } catch {
      continue;
    }
    const text = stripBase64DataUris(rawText);
    for (const { name, regex } of PATTERNS) {
      const match = firstMatch(regex, text);
      if (match !== null) {
        const line = text.slice(0, match.index).split("\n").length;
        hits.push({ file, line, name, match: match[0] });
      }
    }

    if (file === "package-lock.json" || file.endsWith("/package-lock.json")) {
      let foreign;
      try {
        foreign = foreignResolvedUrls(rawText);
      } catch {
        hits.push({ file, line: 0, name: "Lockfile is not valid JSON", match: "" });
        continue;
      }
      for (const url of foreign) {
        const line = rawText.slice(0, rawText.indexOf(url)).split("\n").length;
        hits.push({ file, line, name: `Package not resolved from https://${NPM_REGISTRY_HOST}`, match: url });
      }
    }
  }
  return { files, hits };
}

function main() {
  const { files, hits } = sweep();
  for (const { file, line, name, match } of hits) {
    console.error(`${file}:${line}: ${name}: ${match}`);
  }
  if (hits.length > 0) {
    console.error(`\nsafety sweep: ${hits.length} hit(s). Remove them before committing.`);
    return 1;
  }
  console.log(`safety sweep: ${files.length} files clean`);
  return 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
