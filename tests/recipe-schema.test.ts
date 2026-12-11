import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RECIPE_PATH = path.join(REPO_ROOT, "grok-bot/questionnaires/recipe.json");
const CARD_PATH = path.join(REPO_ROOT, "grok-bot/questionnaires/template-card.svg");

const VALID_AVATAR_SHAPES = new Set([
  "blob",
  "pebble",
  "bean",
  "egg",
  "squircle",
  "tablet",
  "capsule",
  "cylinder",
  "hex",
  "gem",
  "crystal",
  "wedge",
  "shield",
  "dome",
  "arch",
  "cloud",
  "teardrop",
  "leaf",
  "square",
  "sparkle",
  "clover",
  "flower",
  "heart",
  "house",
  "star",
]);

const VALID_AVATAR_COLORS = new Set([
  "black",
  "brown",
  "red",
  "orange",
  "yellow",
  "green",
  "cyan",
  "blue",
  "violet",
  "magenta",
  "gray",
]);

test("grok-bot/questionnaires/recipe.json matches the Grok Bot template schema", () => {
  const raw = fs.readFileSync(RECIPE_PATH, "utf8");
  assert.ok(Buffer.byteLength(raw, "utf8") < 512 * 1024, "recipe stays compact");

  const recipe = JSON.parse(raw) as {
    profile: { name: string; description: string; avatarColor?: string; avatarShape?: string };
    memory: Array<{ kind?: string; content: string }>;
    skills: Array<{ name: string; description: string; content: string }>;
    routines: Array<{ name: string; slug: string; description: string; content: string }>;
    plugins: Array<{ name: string; pluginId: string }>;
    gettingStarted?: { skill: string };
  };

  assert.ok(recipe.profile.name.trim().length > 0);
  assert.ok(recipe.profile.description.trim().length > 0);
  if (recipe.profile.avatarShape !== undefined) {
    assert.ok(
      VALID_AVATAR_SHAPES.has(recipe.profile.avatarShape),
      `invalid avatarShape: ${recipe.profile.avatarShape}`,
    );
  }
  if (recipe.profile.avatarColor !== undefined) {
    assert.ok(
      VALID_AVATAR_COLORS.has(recipe.profile.avatarColor),
      `invalid avatarColor: ${recipe.profile.avatarColor}`,
    );
  }

  assert.ok(Array.isArray(recipe.memory) && recipe.memory.length > 0);
  for (const item of recipe.memory) {
    assert.ok(item.kind === "profile" || item.kind === "log");
    assert.ok(item.content.trim().length > 0);
  }

  assert.ok(Array.isArray(recipe.skills) && recipe.skills.length > 0);
  const skillNames = new Set<string>();
  for (const skill of recipe.skills) {
    assert.ok(skill.name.trim().length > 0);
    assert.ok(skill.description.trim().length > 0);
    assert.ok(skill.content.trim().length > 0);
    assert.ok(!skillNames.has(skill.name), `duplicate skill name: ${skill.name}`);
    skillNames.add(skill.name);
  }

  assert.ok(Array.isArray(recipe.routines) && recipe.routines.length > 0);
  const slugs = new Set<string>();
  for (const routine of recipe.routines) {
    assert.ok(routine.name.trim().length > 0);
    assert.ok(routine.slug.trim().length > 0);
    assert.ok(routine.description.trim().length > 0);
    assert.ok(routine.content.trim().length > 0);
    assert.ok(!slugs.has(routine.slug), `duplicate routine slug: ${routine.slug}`);
    slugs.add(routine.slug);
  }

  assert.ok(Array.isArray(recipe.plugins));

  if (recipe.gettingStarted !== undefined) {
    assert.ok(
      skillNames.has(recipe.gettingStarted.skill),
      `gettingStarted.skill must name one of this recipe's skills: ${recipe.gettingStarted.skill}`,
    );
  }
});

test("grok-bot/questionnaires/template-card.svg exists and references the live share ID", () => {
  const svg = fs.readFileSync(CARD_PATH, "utf8");
  assert.ok(svg.includes("Security Questionnaires Bot"));
  assert.ok(svg.includes("x.ai/bot/oLdIX1ZstlPm23zFQy7FE"));
  assert.ok(!svg.includes("<script"), "SVG must stay GitHub-safe without scripts");
});
