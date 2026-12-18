// Interaction model generator: adds the fire and mix slot values to the committed rain models.
// `bun apps/server/src/alexa/interaction-model.ts` rewrites the files; run `bun run format` after.
import {
  type FireNameKey,
  fireKeys,
  fireNames,
  fireSlotId,
} from "./vocabulary";

export const LOCALES = { "en-US": "en", "en-GB": "en", "pt-BR": "pt" } as const;
export type Locale = keyof typeof LOCALES;

type SlotValue = { id: string; name: { value: string; synonyms?: string[] } };
type Model = {
  interactionModel: {
    languageModel: { types: { name: string; values: SlotValue[] }[] };
  };
};

const FIRE_SLOT = /^(fire|mix)-/;
export const modelPath = (locale: Locale) =>
  new URL(
    `../../../../alexa/skill-package/interactionModels/custom/${locale}.json`,
    import.meta.url,
  );

function slotValue(key: FireNameKey, language: "en" | "pt"): SlotValue {
  const [value, ...synonyms] = fireNames[key][language];
  return { id: fireSlotId(key), name: { value, synonyms } };
}

// The rain values stay as committed; only fire and mix values are (re)generated.
export function withFireVocabulary(base: Model, locale: Locale): Model {
  const model = structuredClone(base);
  const preset = model.interactionModel.languageModel.types.find(
    (type) => type.name === "PRESET",
  );
  if (!preset) throw new Error("PRESET slot type missing");
  preset.values = [
    ...preset.values.filter((v) => !FIRE_SLOT.test(v.id)),
    ...fireKeys.map((key) => slotValue(key, LOCALES[locale])),
  ];
  return model;
}

if (import.meta.main) {
  for (const locale of Object.keys(LOCALES) as Locale[]) {
    const file = Bun.file(modelPath(locale));
    const model = withFireVocabulary(await file.json(), locale);
    await Bun.write(file, `${JSON.stringify(model, null, 2)}\n`);
  }
}
