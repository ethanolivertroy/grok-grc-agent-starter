import assert from "node:assert/strict";
import { test } from "node:test";
import { ageInDays, lookupDomain, parseRdap, registrableDomain } from "./rdap.js";

test("registrable domain reduction", () => {
  assert.equal(registrableDomain("mail.harborview-bank.example"), "harborview-bank.example");
  assert.equal(registrableDomain("www.example.co.uk"), "example.co.uk");
  assert.equal(registrableDomain("EXAMPLE.ORG."), "example.org");
});

test("parses registration and expiration events", () => {
  const lookup = parseRdap(
    "example-registry.test",
    {
      ldhName: "example-registry.test",
      status: ["active"],
      events: [
        { eventAction: "registration", eventDate: "2019-04-02T10:00:00Z" },
        { eventAction: "expiration", eventDate: "2027-04-02T10:00:00Z" },
      ],
      entities: [{ roles: ["registrar"], vcardArray: ["vcard", [["fn", {}, "text", "Demo Registrar"]]] }],
    },
    new Date("2026-04-02T00:00:00Z")
  );
  assert.equal(lookup.found, true);
  assert.equal(lookup.registeredOn, "2019-04-02");
  assert.equal(lookup.expiresOn, "2027-04-02");
  assert.equal(lookup.registrar, "Demo Registrar");
  assert.ok((lookup.ageDays ?? 0) >= 2555);
});

test("404 is reported as not found, not as an error", async () => {
  const lookup = await lookupDomain("harborview-bank.example", (async () =>
    new Response("", { status: 404 })) as typeof fetch);
  assert.equal(lookup.found, false);
  assert.match(lookup.note ?? "", /No RDAP record/);
});

test("network failure is reported in note", async () => {
  const lookup = await lookupDomain("harborview-bank.example", (async () => {
    throw new Error("boom");
  }) as typeof fetch);
  assert.equal(lookup.found, false);
  assert.match(lookup.note ?? "", /boom/);
});

test("age in days never goes negative", () => {
  assert.equal(ageInDays("2999-01-01T00:00:00Z", new Date("2026-01-01T00:00:00Z")), 0);
});

function recording(...replies: Response[]) {
  const urls: string[] = [];
  const fetchImpl = (async (url: string | URL | Request) => {
    urls.push(String(url));
    const reply = replies.shift();
    assert.ok(reply !== undefined, `unexpected request to ${String(url)}`);
    return reply;
  }) as typeof fetch;
  return { urls, fetchImpl };
}

test("input that is not a domain name never reaches the URL", async () => {
  for (const input of ["%2e%2e/%2e%2e/entity/abc-arin?x.com", "evil.com?x=1#frag", "a/../b.com", "1.1.1.1", "localhost"]) {
    const { urls, fetchImpl } = recording();
    const lookup = await lookupDomain(input, fetchImpl);
    assert.equal(lookup.found, false, input);
    assert.equal(lookup.note, "Not a valid domain name.", input);
    assert.deepEqual(urls, [], input);
  }
});

test("follows the bootstrap redirect to the registry over https", async () => {
  const { urls, fetchImpl } = recording(
    new Response(null, { status: 302, headers: { location: "https://rdap.verisign.com/com/v1/domain/harborview-bank.com" } }),
    Response.json({ events: [{ eventAction: "registration", eventDate: "2019-04-02T10:00:00Z" }] })
  );
  const lookup = await lookupDomain("Mail.Harborview-Bank.com", fetchImpl);
  assert.equal(lookup.found, true);
  assert.equal(lookup.registeredOn, "2019-04-02");
  assert.equal(lookup.source, "https://rdap.org/domain/harborview-bank.com");
  assert.deepEqual(urls, [
    "https://rdap.org/domain/harborview-bank.com",
    "https://rdap.verisign.com/com/v1/domain/harborview-bank.com",
  ]);
});

test("an internationalized name is looked up by its ASCII form", async () => {
  const { urls, fetchImpl } = recording(new Response("", { status: 404 }));
  await lookupDomain("bücher.de", fetchImpl);
  assert.deepEqual(urls, ["https://rdap.org/domain/xn--bcher-kva.de"]);
});

test("a redirect to a plain-http registry is refused, not followed", async () => {
  const { urls, fetchImpl } = recording(
    new Response(null, { status: 302, headers: { location: "http://rdap.cctld.kg/domain/nic.kg" } })
  );
  const lookup = await lookupDomain("nic.kg", fetchImpl);
  assert.equal(lookup.found, false);
  assert.match(lookup.note ?? "", /refused a non-https URL \(http:\/\/rdap\.cctld\.kg\)/);
  assert.deepEqual(urls, ["https://rdap.org/domain/nic.kg"]);
});

test("an oversized or non-JSON registry reply is reported without its contents", async () => {
  const big = recording(new Response("{}", { headers: { "content-length": String(64 * 1024 * 1024) } }));
  const tooBig = await lookupDomain("harborview-bank.com", big.fetchImpl);
  assert.equal(tooBig.found, false);
  assert.match(tooBig.note ?? "", /larger than 2097152 bytes/);
  const page = recording(new Response("ROLE=prod-admin\nAKIA_CANARY\n"));
  const notJson = await lookupDomain("harborview-bank.com", page.fetchImpl);
  assert.equal(notJson.note, "RDAP lookup failed: response is not valid JSON");
});
