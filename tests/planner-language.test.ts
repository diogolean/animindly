import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { inferCreationPlan, inferLanguage } from "../lib/planner";

describe("local plan language", () => {
  it("keeps multi-word speakers together and separates cast from topic", () => {
    for (const [prompt, expected] of [
      ["Monologue by Luna about stars and planets", ["Luna"]],
      ["Monólogo de Ana sobre a lua", ["Ana"]],
      ["Ada explains light and sound", ["Ada"]],
      ["Debate: Luna and Max discuss space", ["Luna", "Max"]],
      ["Ada Lovelace vs. Charles Babbage on computing", ["Ada Lovelace", "Charles Babbage"]],
      ["A conversation between Luna and Max about stars", ["Luna", "Max"]],
      ["Luna e Max conversam sobre o céu", ["Luna", "Max"]],
      ["Two characters discuss space", ["Character 1", "Character 2"]],
      ["Debate about space", ["Character 1", "Character 2"]],
    ] as const) {
      const plan = inferCreationPlan(prompt);
      assert.deepEqual(plan.characters.map(({ name }) => name), expected, prompt);
      assert.deepEqual(plan.scenarioRequest.characterNames, expected);
      assert.equal(plan.mode === "monologue", expected.length === 1);
    }
  });

  it("keeps an English debate in English and names the pair", () => {
    const prompt = "Socrates and Nietzsche debate wonder";
    assert.equal(inferLanguage(prompt), "en-US");
    const plan = inferCreationPlan(prompt);
    assert.equal(plan.language, "en-US");
    assert.equal(plan.mode, "debate");
    assert.deepEqual(plan.characters.map((character) => character.name), ["Socrates", "Nietzsche"]);
  });

  it("still hears Spanish and Portuguese from their own words", () => {
    assert.equal(inferLanguage("Una conversacion sobre la verdad"), "es-ES");
    assert.equal(inferLanguage("Sócrates e Nietzsche debatem sobre a verdade"), "pt-BR");
    const plan = inferCreationPlan("Sócrates e Nietzsche debatem sobre a verdade");
    assert.equal(plan.language, "pt-BR");
    assert.deepEqual(plan.characters.map((character) => character.name), ["Sócrates", "Nietzsche"]);
  });
});
