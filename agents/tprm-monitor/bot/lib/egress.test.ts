import assert from "node:assert/strict";
import { test } from "node:test";
import agent from "../agent.js";
import { CISA_KEV_MIRROR_JSON, CISA_KEV_OFFICIAL_JSON } from "./vuln-feeds.js";

test("hosting.egressDomains lists the host of every live feed the tools call", () => {
  const declared = agent.hosting?.egressDomains ?? [];
  for (const url of [CISA_KEV_MIRROR_JSON, CISA_KEV_OFFICIAL_JSON]) {
    const { hostname } = new URL(url);
    assert.ok(declared.includes(hostname), `${hostname} is missing from hosting.egressDomains`);
  }
});
