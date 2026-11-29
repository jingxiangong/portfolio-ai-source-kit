const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { appendFileSync } = require("node:fs");
const { Readable } = require("node:stream");
const { syncBuiltinESMExports } = require("node:module");
const dns = require("node:dns/promises");
const https = require("node:https");

const origin = "https://orbit.fixture.example";
const pages = new Map([
  ["/", ["Orbit Studio", "Orbit Studio builds weekend exhibits."]],
  ["/work/orbit", ["Orbit Garden", "The Orbit Garden team tested seating with twelve visitors."]],
  ["/drafts", ["Private fixture title", "Private fixture sentinel should never be indexed."]],
]);

dns.lookup = async (host, { family, all }) => {
  assert.equal(host, new URL(origin).hostname);
  assert.equal(family, 4);
  assert.equal(all, true);
  return [{ address: "93.184.215.14", family: 4 }];
};

https.get = (url, options, onResponse) => {
  assert.equal(url.origin, origin);
  assert.equal(options.family, 4);
  const page = pages.get(url.pathname);
  appendFileSync(process.env.TEST_HOSTED_CAPTURE_LOG, url.pathname + "\n");
  const body = page
    ? `<!doctype html><html lang="en"><meta charset="utf-8"><title>${page[0]}</title><main><section id="notes"><h1>${page[0]}</h1><p>${page[1]}</p></section></main></html>`
    : "";
  const response = Readable.from([Buffer.from(body)]);
  response.statusCode = page ? 200 : 404;
  response.headers = { "content-type": "text/html" };
  if (url.pathname === "/drafts") response.headers["x-robots-tag"] = "noindex";
  process.nextTick(onResponse, response);
  return new EventEmitter();
};

syncBuiltinESMExports();
