import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PORTRAITS, READY_CAST_IDS, portraitById, readyCast } from "../lib/catalog";
import { MOCK_SHEETS, mockSheet } from "../lib/quote-sheets";
import { fixturePersona, sheetForScreen } from "../lib/persona-sheet";
import { inferCreationPlan } from "../lib/planner";

const WIKI = /^https:\/\/(?:[a-z0-9-]+\.)?wiki(?:pedia|quote|source)\.org\/wiki\/\S+$/;

describe("ready historical cast", () => {
  it("lists Newton, Curie, Tesla, Darwin, and Socrates as public-domain portraits that are not generated yet", () => {
    assert.deepEqual([...READY_CAST_IDS], ["newton", "curie", "tesla", "darwin", "socrates"]);
    assert.equal(readyCast().length, 5);
    for (const id of READY_CAST_IDS) {
      const portrait = portraitById(id);
      assert.ok(portrait, id);
      assert.equal(portrait?.generated, false);
      assert.equal(portrait?.attribution.license, "Domínio público");
      assert.match(portrait?.attribution.sourceUrl ?? "", /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      assert.equal(portrait?.sheetKey, id);
    }
    assert.equal(PORTRAITS.some((portrait) => portrait.id === "curie" && portrait.file === "Marie_Curie_c1920.jpg"), true);
    assert.equal(PORTRAITS.some((portrait) => portrait.id === "tesla" && portrait.file === "Tesla_circa_1890.jpeg"), true);
    assert.equal(PORTRAITS.some((portrait) => portrait.id === "socrates" && portrait.file === "Luca_Giordano_-_Socrates.jpg"), true);
  });

  it("keeps about ten verified Wikiquote lines on each ready sheet and invents none", () => {
    for (const id of READY_CAST_IDS) {
      const portrait = portraitById(id);
      const sheet = mockSheet(portrait?.name ?? id);
      assert.ok(sheet, id);
      assert.ok((sheet?.quotes.length ?? 0) >= 10, id);
      assert.match(sheet?.wikiquote ?? "", WIKI);
      const screen = sheetForScreen(fixturePersona(portrait?.name ?? id));
      assert.equal(screen?.found, true);
      assert.ok((screen?.quotes.length ?? 0) >= 10, id);
      for (const quote of sheet?.quotes ?? []) {
        assert.equal(quote.text.length > 0 && quote.text.length <= 500, true, quote.id);
        assert.equal(quote.source.length > 0, true);
        assert.match(quote.url, WIKI);
      }
      for (const role of Object.values(sheet?.roles ?? {})) {
        assert.equal(sheet?.quotes.some((quote) => quote.id === role), true, `${id} ${role}`);
      }
    }
    assert.equal(MOCK_SHEETS.newton.quotes.length >= 10, true);
    assert.equal(fixturePersona("Albert Einstein").found, false);
  });

  it("attaches the saved sheet when the planner sees a ready name", () => {
    const plan = inferCreationPlan("Debate: Isaac Newton and Marie Curie discuss gravity", "en-US");
    assert.deepEqual(plan.characters.map((character) => character.name), ["Isaac Newton", "Marie Curie"]);
    assert.deepEqual(plan.personaSheets?.map((sheet) => sheet.name), ["Isaac Newton", "Marie Curie"]);
    assert.equal(plan.characters[1]?.gender, "female");
    const solo = inferCreationPlan("Socrates explains wonder", "en-US");
    assert.equal(solo.personaSheets?.[0]?.name, "Sócrates");
  });
});
