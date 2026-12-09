import { test } from "node:test";
import assert from "node:assert/strict";

const g = globalThis as any;

// Minimal stand-ins for Foundry's field classes, with the same inheritance the real ones have.
class DataField {
  constructor(public options: Record<string, unknown> = {}) {}
  get label() {
    return this.options.label;
  }
  get choices() {
    return this.options.choices;
  }
}
class StringField extends DataField {}
class HTMLField extends StringField {}
class FilePathField extends StringField {}
class DocumentIdField extends StringField {}
class SchemaField extends DataField {
  constructor(
    public fields: Record<string, DataField>,
    options: Record<string, unknown> = {},
  ) {
    super(options);
  }
}
g.foundry = {
  data: { fields: { StringField, HTMLField, FilePathField, DocumentIdField, SchemaField } },
  utils: { getProperty: () => undefined },
};
g.game = { i18n: { localize: (k: string) => ({ "X.Appearance": "Appearance" })[k] ?? k } };
g.CONFIG = { Item: { typeLabels: { weapon: "X.Weapon", equipment: "X.Equipment" } } };
g.DOMParser = class {
  parseFromString(html: string) {
    const text = html
      .replace(/<section class="secret">[\s\S]*?<\/section>/g, "")
      .replace(/<[^>]+>/g, " ");
    return { querySelectorAll: () => [], body: { textContent: text } };
  }
};

const { sheetTextLines, inventoryLine, sheetNotes } = await import("../src/actors/sheet");

const schema = new SchemaField({
  details: new SchemaField({
    appearance: new StringField({ label: "X.Appearance" }),
    biography: new SchemaField({ value: new HTMLField() }, { label: "Biography" }),
    ability: new StringField({ label: "Spellcasting Ability" }),
    background: new DocumentIdField({ label: "Background" }),
    portrait: new FilePathField({ label: "Picture" }),
    size: new StringField({ label: "Size", choices: { med: "Medium" } }),
    damage: new StringField({ label: "Damage" }),
    unlabelled: new StringField(),
  }),
});
const lily = {
  name: "Lily Nightshade",
  system: {
    schema,
    details: {
      appearance: "Red skin, curling horns, a long tail.",
      biography: {
        value: '<p>Born to warlocks.</p><section class="secret">The patron is Orcus.</section>',
      },
      ability: "cha",
      background: "Abcdefgh12345678",
      portrait: "worlds/x/lily.webp",
      size: "med",
      damage: "1d8 + @mod",
      unlabelled: "Something nobody named.",
    },
  },
  items: [
    { name: "Rope", type: "loot", system: { quantity: 1 } },
    { name: "Dagger", type: "weapon", system: { quantity: 1, equipped: true } },
    { name: "Eldritch Blast", type: "spell", system: {} },
    { name: "Studded Leather", type: "equipment", system: { quantity: 1, equipped: true } },
  ],
};

test("the sheet reader keeps what a person wrote and drops codes, ids, paths, formulas and secrets", () => {
  const lines = sheetTextLines(lily);
  assert.deepEqual(lines, [
    "Appearance: Red skin, curling horns, a long tail.",
    "Biography: Born to warlocks.",
  ]);
});

test("inventory lists equipped gear first and leaves out non-physical entries", () => {
  assert.equal(
    inventoryLine(lily),
    "Inventory: Dagger (X.Weapon, equipped); Studded Leather (X.Equipment, equipped); Rope (loot)",
  );
  assert.match(String(sheetNotes(lily)), /^Name: Lily Nightshade\nAppearance:/);
  assert.equal(sheetNotes({ name: "Blank", system: {}, items: [] }), null);
});

test("a starting picture goes to the image API only for a model that accepts one", async () => {
  const settings: Record<string, unknown> = {
    "noodlr.openrouterApiKey": "k",
    "noodlr.portrait.provider": "openrouter",
    "noodlr.portrait.model": "img/ref-ok",
    "noodlr.portrait.expandPrompt": false,
    "noodlr.portrait.positive": "painterly portrait",
    "noodlr.portrait.negative": "",
    "noodlr.portrait.size": "",
    "noodlr.portrait.seed": -1,
  };
  g.game.settings = { get: (m: string, k: string) => settings[`${m}.${k}`] ?? "" };
  const bodies: any[] = [];
  g.fetch = async (url: string, init?: any) => {
    if (url.endsWith("/images/models")) {
      return new Response(
        JSON.stringify({
          data: [
            { id: "img/ref-ok", supported_parameters: { input_references: { type: "range" } } },
            { id: "img/no-ref", supported_parameters: { aspect_ratio: { values: ["1:1"] } } },
            {
              id: "img/alpha",
              supported_parameters: {
                background: { values: ["auto", "transparent", "opaque"] },
                output_format: { values: ["png", "jpeg"] },
              },
            },
          ],
        }),
      );
    }
    bodies.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ data: [{ b64_json: "AAAA" }] }));
  };
  const { generateSceneImage } = await import("../src/media/image");
  const ref = "data:image/webp;base64,UklG";

  const a = await generateSceneImage("Lily", { kind: "portrait", references: [ref] });
  assert.equal(a.usedReference, true);
  assert.deepEqual(bodies[0].input_references, [{ type: "image_url", image_url: { url: ref } }]);
  assert.match(bodies[0].prompt, /^Use the reference image as the starting point/);

  settings["noodlr.portrait.model"] = "img/no-ref";
  const b = await generateSceneImage("Lily", { kind: "portrait", references: [ref] });
  assert.equal(b.usedReference, false);
  assert.equal(bodies[1].input_references, undefined);
  assert.equal(bodies[1].prompt, "painterly portrait, Lily");

  // Tokens: real transparency from a model that offers it, nothing asked of one that doesn't.
  Object.assign(settings, {
    "noodlr.token.provider": "openrouter",
    "noodlr.token.model": "img/alpha",
    "noodlr.token.expandPrompt": false,
    "noodlr.token.positive": "top-down token",
    "noodlr.token.size": "",
    "noodlr.token.seed": -1,
  });
  const c = await generateSceneImage("a dire wolf", { kind: "token" });
  assert.equal(c.transparent, true);
  assert.equal(bodies[2].background, "transparent");
  assert.equal(bodies[2].output_format, "png");
  assert.match(bodies[2].prompt, /^top-down token, a dire wolf\. The creature alone, isolated/);

  settings["noodlr.token.model"] = "img/no-ref";
  const d = await generateSceneImage("a dire wolf", { kind: "token" });
  assert.equal(d.transparent, false);
  assert.equal(bodies[3].background, undefined);
  assert.equal(bodies[3].prompt, "top-down token, a dire wolf", "no checkerboard-inviting text");

  // Portraits never ask for transparency, even on a model that offers it.
  settings["noodlr.portrait.model"] = "img/alpha";
  await generateSceneImage("Lily", { kind: "portrait" });
  assert.equal(bodies[4].background, undefined);
});
