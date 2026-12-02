import test from "node:test";
import assert from "node:assert/strict";
import { canSharePageContext } from "../../components/portfolio-chat/use-portfolio-selection";

test("native page context requires an explicitly published path and respects opt-outs", t => {
  const path = "/work/lantern";
  assert.equal(canSharePageContext(path), false);
  assert.equal(canSharePageContext(path, ["/"]), false);

  let privatePage = false;
  let robots: { name: string; content: string } | undefined;
  Object.defineProperty(globalThis, "document", {
    configurable: true,
    value: {
      querySelector: () => privatePage ? {} : null,
      querySelectorAll: (selector: string) => {
        if (!robots || !selector.includes(`meta[name="${robots.name}" i]`)) return [];
        const { content } = robots;
        return [{ getAttribute: (name: string) => name === "content" ? content : null }];
      },
    },
  });
  t.after(() => { Reflect.deleteProperty(globalThis, "document"); });

  assert.equal(canSharePageContext(path, [path]), true);
  for (const name of ["robots", "googlebot", "portfolioai"]) {
    robots = { name, content: "noindex, follow" };
    assert.equal(canSharePageContext(path, [path]), false, name);
  }
  robots = undefined;
  privatePage = true;
  assert.equal(canSharePageContext(path, [path]), false);
});
