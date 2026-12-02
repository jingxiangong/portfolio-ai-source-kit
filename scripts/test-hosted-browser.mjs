import assert from "node:assert/strict";
import { launchBrowser, withAnonymousPortfolioPage } from "./portfolio-knowledge/anonymous-browser.mjs";

assert.equal(process.platform, "linux", "Run the Hosted browser check on Linux");
assert.ok(process.env.VERCEL);
assert.ok(!process.env.PUPPETEER_EXECUTABLE_PATH, "Use the same browser as the Vercel build");
const browser = await launchBrowser();
try {
  const version = await browser.version();
  assert.match(version, /^(?:Headless)?Chrome\/158\.0\.8127\.107$/u);
  const origin = "https://portfolio.example";
  const title = await withAnonymousPortfolioPage(
    browser, origin, origin + "/", page => page.$eval("main", main => main.textContent),
    "hosted", async () => ({
      status: 200, contentType: "text/html",
      body: "<main>Loading</main><script>document.querySelector('main').textContent='Rendered portfolio';</script>",
    }), { requireHtml: true },
  );
  assert.equal(title, "Rendered portfolio");
  console.log(`Hosted capture rendered the fixture with ${version}.`);
} finally {
  await browser.close();
}
