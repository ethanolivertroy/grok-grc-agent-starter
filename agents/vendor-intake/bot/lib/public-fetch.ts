/**
 * Outbound HTTP for the public feeds and RDAP. Redirects are followed one
 * hop at a time so every hop can be checked: https only, a public DNS name
 * (never an IP literal, localhost, or a single label), at most five hops.
 * Bodies are read up to a byte cap, and a body that is not JSON is reported
 * without quoting it. A spoofed or misbehaving server then cannot steer the
 * request to an internal address, fill memory, or echo an internal page into
 * the tool output.
 */

export class PublicFetchError extends Error {}

const MAX_REDIRECTS = 5;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export function checkPublicHttpsUrl(url: URL): void {
  if (url.protocol !== "https:") {
    throw new PublicFetchError(`refused a non-https URL (${url.protocol}//${url.host})`);
  }
  if (url.username !== "" || url.password !== "") {
    throw new PublicFetchError(`refused a URL with credentials (${url.host})`);
  }
  const host = url.hostname.replace(/\.$/, "");
  const ipLiteral = host.startsWith("[") || /^[\d.]+$/.test(host);
  if (ipLiteral || host === "localhost" || host.endsWith(".localhost") || !host.includes(".")) {
    throw new PublicFetchError(`refused a URL that is not a public DNS name (${url.host})`);
  }
}

export type PublicJsonOptions = {
  headers: Record<string, string>;
  timeoutMs: number;
  maxBytes: number;
  fetchImpl?: typeof fetch;
};

/** `body` is set only for a 2xx response; other statuses come back without one. */
export type PublicJsonResult = { status: number; body?: unknown };

export async function fetchPublicJson(url: string, options: PublicJsonOptions): Promise<PublicJsonResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const signal = AbortSignal.timeout(options.timeoutMs);
  let current = new URL(url);
  for (let hop = 0; ; hop += 1) {
    checkPublicHttpsUrl(current);
    const response = await fetchImpl(current.href, { headers: options.headers, redirect: "manual", signal });
    if (REDIRECT_STATUSES.has(response.status)) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (location === null) {
        throw new PublicFetchError(`HTTP ${response.status} without a Location header`);
      }
      if (hop >= MAX_REDIRECTS) {
        throw new PublicFetchError(`more than ${MAX_REDIRECTS} redirects`);
      }
      current = new URL(location, current);
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel();
      return { status: response.status };
    }
    return { status: response.status, body: parseJson(await readCapped(response, options.maxBytes)) };
  }
}

async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const tooLarge = () => new PublicFetchError(`response is larger than ${maxBytes} bytes`);
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw tooLarge();
  }
  if (response.body === null) {
    return "";
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new PublicFetchError("response is not valid JSON");
  }
}
