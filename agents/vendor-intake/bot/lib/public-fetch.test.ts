import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { test } from "node:test";
import { checkPublicHttpsUrl, fetchPublicJson, PublicFetchError } from "./public-fetch.js";

const OPTIONS = { headers: {}, timeoutMs: 5_000, maxBytes: 1024 };

/** Replies in order; records each URL and the redirect mode it was asked for. */
function scripted(...replies: Response[]) {
  const seen: Array<{ url: string; redirect?: RequestRedirect }> = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    seen.push({ url: String(url), redirect: init?.redirect });
    const reply = replies.shift();
    assert.ok(reply !== undefined, `unexpected request to ${String(url)}`);
    return reply;
  }) as typeof fetch;
  return { seen, fetchImpl };
}

const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

test("only https URLs on public DNS names pass the check", () => {
  checkPublicHttpsUrl(new URL("https://rdap.verisign.com/com/v1/domain/example.com"));
  for (const url of [
    "http://rdap.cctld.kg/domain/nic.kg",
    "https://127.0.0.1/latest/meta-data/",
    "https://2130706433/",
    "https://[::1]/",
    "https://localhost/",
    "https://localhost./",
    "https://api.localhost/",
    "https://intranet/",
    "https://user:secret@rdap.org/",
    "file:///etc/passwd",
  ]) {
    assert.throws(() => checkPublicHttpsUrl(new URL(url)), PublicFetchError, url);
  }
});

test("follows https redirects by hand and parses the final JSON", async () => {
  const { seen, fetchImpl } = scripted(
    redirect("https://rdap.verisign.com/com/v1/domain/example.com"),
    redirect("/com/v1/domain/example.com?again=1"),
    Response.json({ ldhName: "EXAMPLE.COM" })
  );
  const result = await fetchPublicJson("https://rdap.org/domain/example.com", { ...OPTIONS, fetchImpl });
  assert.deepEqual(result, { status: 200, body: { ldhName: "EXAMPLE.COM" } });
  assert.deepEqual(seen, [
    { url: "https://rdap.org/domain/example.com", redirect: "manual" },
    { url: "https://rdap.verisign.com/com/v1/domain/example.com", redirect: "manual" },
    { url: "https://rdap.verisign.com/com/v1/domain/example.com?again=1", redirect: "manual" },
  ]);
});

test("refuses a redirect to plain http, an IP literal, or localhost before requesting it", async () => {
  for (const location of ["http://rdap.cctld.kg/domain/nic.kg", "https://169.254.169.254/latest/", "https://localhost:8443/"]) {
    const { seen, fetchImpl } = scripted(redirect(location));
    await assert.rejects(fetchPublicJson("https://rdap.org/domain/nic.kg", { ...OPTIONS, fetchImpl }), PublicFetchError);
    assert.equal(seen.length, 1, location);
  }
});

test("stops after five redirects", async () => {
  const hops = Array.from({ length: 6 }, (_, i) => redirect(`https://hop${i}.example.org/`));
  const { seen, fetchImpl } = scripted(...hops);
  await assert.rejects(
    fetchPublicJson("https://rdap.org/domain/example.com", { ...OPTIONS, fetchImpl }),
    /more than 5 redirects/
  );
  assert.equal(seen.length, 6);
});

test("caps the body, streamed or declared, and never quotes a body that is not JSON", async () => {
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      controller.enqueue(new Uint8Array(512).fill(0x61));
    },
  });
  const streamed = scripted(new Response(stream));
  await assert.rejects(
    fetchPublicJson("https://api.first.org/data/v1/epss", { ...OPTIONS, fetchImpl: streamed.fetchImpl }),
    /larger than 1024 bytes/
  );
  const declared = scripted(new Response("{}", { headers: { "content-length": "999999999" } }));
  await assert.rejects(
    fetchPublicJson("https://api.first.org/data/v1/epss", { ...OPTIONS, fetchImpl: declared.fetchImpl }),
    /larger than 1024 bytes/
  );
  const page = scripted(new Response("ROLE=prod-admin\nAKIA_CANARY\n"));
  await assert.rejects(
    fetchPublicJson("https://rdap.org/domain/example.com", { ...OPTIONS, fetchImpl: page.fetchImpl }),
    (error: Error) => error.message === "response is not valid JSON"
  );
});

test("a non-2xx status comes back without a body", async () => {
  const { fetchImpl } = scripted(new Response("gone", { status: 404 }));
  assert.deepEqual(await fetchPublicJson("https://rdap.org/domain/example.com", { ...OPTIONS, fetchImpl }), { status: 404 });
});

function listen(server: Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve((server.address() as { port: number }).port)));
}

test("with the real fetch, a spoofed redirect to an internal address is never followed", async () => {
  const internalHits: string[] = [];
  const internal = createServer((request, response) => {
    internalHits.push(request.url ?? "");
    response.end("ROLE=prod-admin\n");
  });
  const internalPort = await listen(internal);
  const spoofed = createServer((_request, response) => {
    response.writeHead(302, { location: `http://127.0.0.1:${internalPort}/latest/meta-data/` });
    response.end();
  });
  const spoofedPort = await listen(spoofed);
  try {
    // Stand-in for an on-path attacker answering the plaintext hop in place of the registry.
    const onPath = ((input: string | URL | Request, init?: RequestInit) =>
      fetch(String(input).replace("https://rdap.org", `http://127.0.0.1:${spoofedPort}`), init)) as typeof fetch;
    await assert.rejects(
      fetchPublicJson("https://rdap.org/domain/victim.kg", { ...OPTIONS, fetchImpl: onPath }),
      /refused a non-https URL/
    );
    assert.deepEqual(internalHits, []);
  } finally {
    internal.close();
    spoofed.close();
  }
});
