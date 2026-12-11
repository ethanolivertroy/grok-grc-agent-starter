import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RECIPE_PATH = path.join(REPO_ROOT, "grok-bot/questionnaires/recipe.json");
const SCHEMA_PATH = path.join(REPO_ROOT, "grok-bot/questionnaires/recipe.schema.json");
const CARD_PATH = path.join(REPO_ROOT, "grok-bot/questionnaires/template-card.svg");

type RecipeSchema = {
  $schema: string;
  required: string[];
  properties: {
    profile: {
      required: string[];
      properties: {
        avatarColor: { enum: string[] };
        avatarShape: { enum: string[] };
      };
    };
    memory: {
      items: {
        required: string[];
        properties: { kind: { enum: string[] } };
      };
    };
    skills: { items: { required: string[] } };
    routines: { items: { required: string[] } };
    plugins: { items: { required: string[] } };
    gettingStarted: { required: string[] };
  };
};

test("grok-bot/questionnaires/recipe.json conforms to recipe.schema.json", () => {
  const schema = JSON.parse(fs.readFileSync(SCHEMA_PATH, "utf8")) as RecipeSchema;
  assert.equal(schema.$schema, "https://json-schema.org/draft/2020-12/schema");

  const validShapes = new Set(schema.properties.profile.properties.avatarShape.enum);
  const validColors = new Set(schema.properties.profile.properties.avatarColor.enum);
  const validMemoryKinds = new Set(schema.properties.memory.items.properties.kind.enum);

  const raw = fs.readFileSync(RECIPE_PATH, "utf8");
  assert.ok(Buffer.byteLength(raw, "utf8") < 512 * 1024, "recipe stays compact");

  const recipe = JSON.parse(raw) as Record<string, unknown>;
  const allowedTopLevel = new Set(Object.keys(schema.properties));
  for (const key of Object.keys(recipe)) {
    assert.ok(allowedTopLevel.has(key), `unexpected top-level key: ${key}`);
  }
  for (const req of schema.required) {
    assert.ok(req in recipe, `missing required top-level key: ${req}`);
  }

  const profile = recipe.profile as {
    name: string;
    description: string;
    avatarColor?: string;
    avatarShape?: string;
  };
  assert.ok(profile.name.trim().length > 0);
  assert.ok(profile.description.trim().length > 0);
  if (profile.avatarShape !== undefined) {
    assert.ok(validShapes.has(profile.avatarShape), `invalid avatarShape: ${profile.avatarShape}`);
  }
  if (profile.avatarColor !== undefined) {
    assert.ok(validColors.has(profile.avatarColor), `invalid avatarColor: ${profile.avatarColor}`);
  }

  const memory = recipe.memory as Array<{ kind?: string; content: string }>;
  assert.ok(Array.isArray(memory) && memory.length > 0);
  for (const item of memory) {
    if (item.kind !== undefined) {
      assert.ok(validMemoryKinds.has(item.kind), `invalid memory kind: ${item.kind}`);
    }
    assert.ok(item.content.trim().length > 0);
  }

  const skills = recipe.skills as Array<{ name: string; description: string; content: string }>;
  assert.ok(Array.isArray(skills) && skills.length > 0);
  const skillNames = new Set<string>();
  for (const skill of skills) {
    for (const req of schema.properties.skills.items.required) {
      assert.ok(typeof (skill as Record<string, unknown>)[req] === "string");
      assert.ok(((skill as Record<string, string>)[req] ?? "").trim().length > 0);
    }
    assert.ok(!skillNames.has(skill.name), `duplicate skill name: ${skill.name}`);
    skillNames.add(skill.name);
  }

  const routines = recipe.routines as Array<{
    name: string;
    slug: string;
    description: string;
    content: string;
  }>;
  assert.ok(Array.isArray(routines) && routines.length > 0);
  const slugs = new Set<string>();
  for (const routine of routines) {
    for (const req of schema.properties.routines.items.required) {
      assert.ok(typeof (routine as Record<string, unknown>)[req] === "string");
      assert.ok(((routine as Record<string, string>)[req] ?? "").trim().length > 0);
    }
    assert.ok(!slugs.has(routine.slug), `duplicate routine slug: ${routine.slug}`);
    slugs.add(routine.slug);
  }

  assert.ok(Array.isArray(recipe.plugins));

  const gettingStarted = recipe.gettingStarted as { skill: string } | undefined;
  if (gettingStarted !== undefined) {
    assert.ok(
      skillNames.has(gettingStarted.skill),
      `gettingStarted.skill must name one of this recipe's skills: ${gettingStarted.skill}`,
    );
  }
});

test("grok-bot/questionnaires/template-card.svg exists and references the live share ID", () => {
  const svg = fs.readFileSync(CARD_PATH, "utf8");
  assert.ok(svg.includes("Security Questionnaires Bot"));
  assert.ok(svg.includes("x.ai/bot/oLdIX1ZstlPm23zFQy7FE"));
  assert.ok(!svg.includes("<script"), "SVG must stay GitHub-safe without scripts");
});
