import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { foreignResolvedUrls, sweep } from "./safety-sweep.mjs";

const SCRIPT = fileURLToPath(new URL("safety-sweep.mjs", import.meta.url));
const root = mkdtempSync(join(tmpdir(), "safety-sweep-test-"));
after(() => rmSync(root, { recursive: true, force: true }));

writeFileSync(join(root, "gitconfig"), "");
Object.assign(process.env, { GIT_CONFIG_GLOBAL: join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" });

// Planted values are split so this file never matches the sweep itself.
const j = (...parts) => parts.join("");

/** A git repo with the given files, tracked or untracked. */
function repo(files) {
  const dir = mkdtempSync(join(root, "repo-"));
  execFileSync("git", ["init", "--quiet"], { cwd: dir });
  for (const [name, text] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

function cli(cwd) {
  return spawnSync(process.execPath, [SCRIPT], { cwd, encoding: "utf8" });
}

const PLANTED = [
  ["API token", j("crsr", "_", "A1b2".repeat(8))],
  ["xAI API key", j("xai", "-", "A1b2".repeat(10))],
  ["API token", j("ghp", "_", "A1b2".repeat(9))],
  ["API token", j("github", "_pat_", "A1b2".repeat(8))],
  ["JSON Web Token", j("eyJ", "hbGciOiJIUzI1NiJ9.", "eyJ", "zdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop")],
  ["Slack webhook", j("https://hooks.", "slack.com/services/T1/B1/abc")],
  ["Slack workspace link", j("https://acme.", "slack.com/archives/C1/p1700000000")],
  ["Linear link", j("https://linear", ".app/team/issue/GRC-12")],
  ["Notion link", j("https://www.notion", ".so/workspace/doc-123")],
  ["Credential in URL", j("https://x-access-token:", "a1b2".repeat(8), "@github.com/org/repo.git")],
  ["Token in URL query", j("https://github.com/org/repo.git?access_", "token=", "a1b2".repeat(8))],
  ["Slack channel or user id", j("W0", "123ABCDE9")],
];

test("a repo without planted values is clean", () => {
  const result = cli(repo({ "README.md": "Meridian Software, https://cursor.com/docs and https://user:secret@example.com/\n" }));
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /files clean/);
});

test("ignores random base64 substrings inside inline data URIs while still scanning HTML text", () => {
  const cleanHtml = `<style>@font-face{src:url(data:font/woff;base64,AAA/${j("W0", "GQ6UXSBR")}+BBB)}</style><p>Hello</p>\n`;
  assert.equal(cli(repo({ "deck.html": cleanHtml })).status, 0);

  const dirtyHtml = `<style>@font-face{src:url(data:font/woff;base64,AAAA)}</style><p>${j("W0", "123ABCDE9")}</p>\n`;
  const result = cli(repo({ "deck.html": dirtyHtml }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /deck\.html:1: Slack channel or user id/);
});

for (const [name, value] of PLANTED) {
  test(`exits 1 on ${name}: ${value.slice(0, 24)}...`, () => {
    const result = cli(repo({ "notes.md": `intro\n${value}\n` }));
    assert.equal(result.status, 1);
    assert.match(result.stderr, new RegExp(`notes\\.md:2: ${name}:`));
  });
}

function lockfile(resolved) {
  return JSON.stringify(
    {
      name: "demo",
      lockfileVersion: 3,
      packages: {
        "": { name: "demo", workspaces: ["agents/*"] },
        "node_modules/agent-one": { resolved: "agents/agent-one", link: true },
        "node_modules/left-pad": { version: "1.3.0", resolved },
      },
    },
    null,
    2,
  );
}

test("scans package-lock.json and accepts packages from the public npm registry", () => {
  const result = cli(repo({ "package-lock.json": lockfile("https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz") }));
  assert.equal(result.status, 0, result.stderr);
});

test("exits 1 on a lockfile package resolved from another registry", () => {
  const result = cli(repo({ "package-lock.json": lockfile("https://npm.internal.example/left-pad/-/left-pad-1.3.0.tgz") }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /package-lock\.json:\d+: Package not resolved from https:\/\/registry\.npmjs\.org: https:\/\/npm\.internal\.example/);
});

test("exits 1 on a planted value inside package-lock.json", () => {
  const result = cli(repo({ "package-lock.json": lockfile(j("https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz?access_", "token=", "a1b2".repeat(8))) }));
  assert.equal(result.status, 1);
  assert.match(result.stderr, /package-lock\.json:\d+: Token in URL query/);
});

test("foreignResolvedUrls rejects plain http, other hosts, and userinfo, but not workspace links", () => {
  const lock = JSON.stringify({
    packages: {
      "node_modules/a": { resolved: "https://registry.npmjs.org/a/-/a-1.0.0.tgz" },
      "node_modules/b": { resolved: "http://registry.npmjs.org/b/-/b-1.0.0.tgz" },
      "node_modules/c": { resolved: "https://registry.npmjs.org.evil.example/c/-/c-1.0.0.tgz" },
      "node_modules/d": { resolved: "https://user:pass@registry.npmjs.org/d/-/d-1.0.0.tgz" },
      "node_modules/e": { resolved: "agents/e", link: true },
      "node_modules/f": { resolved: "git+ssh://git@github.com/org/f.git#abc" },
    },
  });
  assert.deepEqual(foreignResolvedUrls(lock), [
    "http://registry.npmjs.org/b/-/b-1.0.0.tgz",
    "https://registry.npmjs.org.evil.example/c/-/c-1.0.0.tgz",
    "https://user:pass@registry.npmjs.org/d/-/d-1.0.0.tgz",
    "git+ssh://git@github.com/org/f.git#abc",
  ]);
});

test("sweep returns every hit for a directory", () => {
  const dir = repo({ "a.md": PLANTED[0][1], "b.md": PLANTED[7][1] });
  const { files, hits } = sweep({ cwd: dir });
  assert.deepEqual(files.sort(), ["a.md", "b.md"]);
  assert.deepEqual(
    hits.map((h) => `${h.file}:${h.name}`),
    ["a.md:API token", "b.md:Linear link"],
  );
});
