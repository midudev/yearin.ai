import { expect, test } from "bun:test";
import { demoStats } from "../site/demo.ts";
import { cardFacts, cardLists } from "../src/video/card.ts";

test("the share images list the top five agents", () => {
  const s = demoStats();
  s.agents = Array.from({ length: 7 }, (_, i) => ({ ...s.agents[0], id: "a" + i, name: "Agent " + i, tokens: 7000 - i }));
  const [agents, ...others] = cardLists(s);
  expect(agents.rows.map((r) => r.name)).toEqual(["Agent 0", "Agent 1", "Agent 2", "Agent 3", "Agent 4"]);
  expect(agents.note).toBe("7 used");
  expect(others).toEqual([]);
});

test("with one agent the share images add the top models, if there are any", () => {
  const s = demoStats();
  s.agents = s.agents.slice(0, 1);
  expect(cardLists(s).map((l) => [l.title, l.rows.length])).toEqual([["My agent", 1], ["Top models", 3]]);
  s.models = []; // public recaps don't carry them
  expect(cardLists(s).length).toBe(1);
});

test("the share images always have six facts and hide the API value when asked", () => {
  const s = demoStats();
  expect(cardFacts(s, { showCost: true })).toContainEqual(["API value", "$2,418"]);
  expect(cardFacts(s, { showCost: false }).flat().join()).not.toMatch(/\$|API/);
  Object.assign(s.totals, { linesAdded: 0, cost: 0 });
  s.streak.longest = 1;
  for (const showCost of [true, false]) expect(cardFacts(s, { showCost }).length).toBe(6);
});
