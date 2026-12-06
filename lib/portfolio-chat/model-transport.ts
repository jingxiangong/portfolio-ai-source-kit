import { lookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isPublicIpv4 } from "../knowledge/public-ipv4.mjs";

const requestTimeoutMs = 45_000;
const maxRequestBytes = 2 * 1024 * 1024;
const maxResponseBytes = 1024 * 1024;

type ResolveIpv4 = (host: string, options: { family: 4; all: true }) => Promise<{ address: string; family: number }[]>;

export async function resolveModelIpv4(host: string, resolve: ResolveIpv4 = lookup) {
  const addresses = await resolve(host, { family: 4, all: true });
  if (!addresses.length || addresses.some(({ address, family }) => family !== 4 || !isPublicIpv4(address))) {
    throw new Error("The model endpoint must resolve to public IPv4 addresses");
  }
  return addresses[0].address;
}

async function abortable<T>(pending: Promise<T>, signal: AbortSignal): Promise<T> {
  let abort: (() => void) | undefined;
  try {
    const cancelled = new Promise<never>((_resolve, reject) => {
      abort = () => reject(signal.reason);
      if (signal.aborted) abort();
      else signal.addEventListener("abort", abort, { once: true });
    });
    return await Promise.race([cancelled, pending]);
  } finally {
    if (abort) signal.removeEventListener("abort", abort);
  }
}

function withoutRedirect(status: number) {
  if (status >= 300 && status < 400) throw new Error("Model endpoint redirects are not allowed");
}

function postToModel(endpoint: URL, address: string, authorization: string | null, body: string, signal: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    // Dial the checked address directly and retain the configured name for TLS and HTTP.
    const outgoing = httpsRequest(endpoint, {
      method: "POST", agent: false, family: 4, signal,
      lookup: (_host, _options, done) => done(null, address, 4),
      servername: endpoint.hostname, rejectUnauthorized: true,
      headers: {
        ...(authorization ? { authorization } : {}),
        accept: "application/json", "accept-encoding": "identity", "content-type": "application/json",
        "content-length": Buffer.byteLength(body),
      },
    }, incoming => {
      const status = incoming.statusCode ?? 502;
      try {
        withoutRedirect(status);
        if (status < 200 || status > 599) throw new Error("Invalid model response status");
        if (incoming.headers["content-encoding"] && incoming.headers["content-encoding"] !== "identity") {
          throw new Error("The model endpoint did not honor identity encoding");
        }
        if (Number(incoming.headers["content-length"]) > maxResponseBytes) {
          throw new Error("The model response size limit was exceeded");
        }
      } catch (error) {
        incoming.destroy();
        reject(error);
        return;
      }

      const chunks: Buffer[] = [];
      let bytes = 0;
      incoming.on("error", reject);
      incoming.on("data", (chunk: Buffer) => {
        bytes += chunk.length;
        if (bytes > maxResponseBytes) incoming.destroy(new Error("The model response size limit was exceeded"));
        else chunks.push(chunk);
      });
      incoming.on("end", () => {
        try {
          const contentType = incoming.headers["content-type"] ?? "application/json";
          const data = status === 204 || status === 205 ? null : new Uint8Array(Buffer.concat(chunks));
          resolve(new Response(data, { status, headers: { "content-type": contentType } }));
        } catch (error) { reject(error); }
      });
    });
    outgoing.on("error", reject);
    outgoing.end(body);
  });
}

export function createGuardedModelFetch(base: URL, fixtureFetch?: typeof fetch): typeof fetch {
  const endpoint = new URL(base);
  endpoint.pathname = `${endpoint.pathname.replace(/\/+$/u, "")}/chat/completions`;
  return async (input, options) => {
    const request = new Request(input, options);
    if (request.url !== endpoint.href || request.method !== "POST") throw new Error("Unexpected model request destination");
    if (fixtureFetch) {
      const response = await fixtureFetch(input, { ...options, redirect: "error" });
      withoutRedirect(response.status);
      return response;
    }

    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(requestTimeoutMs)]);
    signal.throwIfAborted();
    const body = await request.text();
    if (Buffer.byteLength(body) > maxRequestBytes) throw new Error("The model request size limit was exceeded");
    const address = await abortable(resolveModelIpv4(endpoint.hostname), signal);
    signal.throwIfAborted();
    return postToModel(endpoint, address, request.headers.get("authorization"), body, signal);
  };
}
