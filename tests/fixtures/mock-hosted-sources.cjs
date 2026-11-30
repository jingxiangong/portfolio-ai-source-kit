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
const revision = process.env.TEST_HOSTED_CAPTURE_REVISION;
if (revision) {
  const home = revision === "initial" ? "Orbit Studio builds weekend exhibits." : "Orbit Studio builds traveling exhibits.";
  pages.set("/", ["Orbit Studio", home, '<a href="/lab/orbit">Orbit Garden</a><a href="/members">Members</a><a href="/excluded/topic">Excluded notes</a><a href="/no-follow">Open notes</a>']);
  pages.set("/lab/orbit", pages.get("/work/orbit"));
  pages.set("/members", ["Private fixture title", "Private fixture sentinel", '<input type="password">']);
  pages.set("/excluded/topic", ["Private fixture title", "Private fixture sentinel"]);
  pages.set("/no-follow", ["Open notes", "This note is public.", '<a href="/hidden-link">Do not follow</a>']);
  pages.set(revision === "initial" ? "/blog/notes" : "/blog/new", ["Field Notes", revision === "initial" ? "Lanterns line the old trail." : "Garden benches arrived on Thursday."]);
}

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
  let body = page
    ? `<!doctype html><html lang="en"><meta charset="utf-8"><title>${page[0]}</title><main><section id="notes"><h1>${page[0]}</h1><p>${page[1]}</p></section>${page[2] ?? ""}</main></html>`
    : "";
  let statusCode = page ? 200 : 404;
  const headers = { "content-type": "text/html" };
  if (url.pathname === "/drafts") headers["x-robots-tag"] = "noindex";
  if (url.pathname === "/no-follow") headers["x-robots-tag"] = "nofollow";
  if (revision && url.pathname === "/robots.txt") {
    statusCode = revision === "unavailable" ? 503 : 302;
    headers.location = revision === "blocked-redirect" ? "https://outside.fixture.example/robots.txt?token=fixture-secret" : "/crawler-rules.txt";
  }
  if (revision && url.pathname === "/crawler-rules.txt") {
    statusCode = 200;
    headers["content-type"] = "text/plain";
    body = `User-agent: PortfolioAI\n${revision === "initial" ? "Disallow: /excluded/\n" : ""}Sitemap: ${origin}/posts.xml\n`;
  }
  if (revision && url.pathname === "/posts.xml") {
    statusCode = 200;
    headers["content-type"] = "application/xml";
    const blog = revision === "initial" ? "/blog/notes" : "/blog/new";
    body = `<urlset><url><loc>${origin}${blog}</loc></url><url><loc>${origin}/drafts</loc></url></urlset>`;
  }
  const response = Readable.from([Buffer.from(body)]);
  response.statusCode = statusCode;
  response.headers = headers;
  process.nextTick(onResponse, response);
  return new EventEmitter();
};

syncBuiltinESMExports();
