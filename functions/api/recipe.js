// Cloudflare Pages Function: POST /api/recipe
// Turns a plain-words recipe into TM7 manual-mode settings using Cloudflare Workers AI.
// Needs a Workers AI binding named AI on the Pages project (Settings > Bindings).
// Free plan: 10,000 neurons a day; one recipe uses roughly 300, so about 30 recipes a day.

import { z } from "zod";

const MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
const MAX_TEXT = 4000; // longest recipe text accepted

const Step = z.object({
  action: z.string(),
  add: z.array(z.string()),
  time: z.string(),
  temp: z.string(),
  speed: z.string(),
  reverse: z.boolean(),
  accessory: z.string(),
  cup: z.string(),
  note: z.string(),
});

const Recipe = z.object({
  title: z.string(),
  servings: z.number(),
  ingredients: z.array(z.string()).min(1),
  steps: z.array(Step).min(1),
  tips: z.array(z.string()),
  warnings: z.array(z.string()),
});

const { $schema, ...SCHEMA } = z.toJSONSchema(Recipe);

const SYSTEM = `You turn recipes into manual-mode settings for a Thermomix / Bimby TM7 kitchen robot. Reply only with JSON matching the schema.

Machine facts to respect:
- Bowl 2.2 litres maximum; keep hot liquids well under that, especially when blending.
- Manual temperatures from 37 °C to 120 °C, or "Varoma" for steaming with the Varoma tray. Higher browning temperatures exist only in the built-in browning mode: if you need it, put "Browning mode" in temp and explain in the note. Use "—" for no heat.
- Speeds: "Spoon" (gentle stir), 0.5 to 10 in 0.5 steps, and "Turbo" (short pulses). When blending hot food, raise gradually, written like "5 → 10".
- Reverse turns the blade backwards so it stirs without cutting: use it for risotto, stews, sauces with pieces, anything that must stay whole. With reverse, keep the speed between Spoon and 2.
- Butterfly whisk: maximum speed 4, never together with the spatula; good for whipping and emulsions.
- Measuring cup on the lid when blending; off, or the simmering basket on the lid, when reducing or sautéing so steam escapes.
- Dough: put "Dough mode" in speed, with a time and no heat.
- Write times like "10 sec", "3 min", "1 min 30 sec".

Be realistic: chop first, sauté at 120 °C speed 1, simmer at 98–100 °C. Start a new step whenever the settings change. Scale amounts to the servings, in grams where sensible.
"add" lists what goes into the bowl in that step. "accessory" is "" or e.g. "Butterfly whisk", "Varoma", "Simmering basket". "cup" says what goes on the lid. "note" is one short practical tip or "".
"warnings" lists only real safety or capacity problems, otherwise it is empty.
"ingredients" must list every ingredient with its amount, and "steps" must contain every step of the recipe, usually 4 to 10. Never leave them empty. If the user only names a dish, use a typical recipe for it.
Write all text in the language the user asks for.

Example of a complete answer for "leek and potato soup", 4 servings:
${JSON.stringify({
  title: "Leek and potato soup",
  servings: 4,
  ingredients: ["1 onion, halved", "2 leeks, white part, in chunks", "30 g olive oil", "500 g potatoes, in chunks", "800 g water", "1 stock cube", "Black pepper to taste"],
  steps: [
    { action: "Chop the onion and leeks", add: ["onion", "leeks"], time: "5 sec", temp: "—", speed: "5", reverse: false, accessory: "", cup: "On", note: "Scrape down the sides afterwards." },
    { action: "Sauté", add: ["olive oil"], time: "5 min", temp: "120 °C", speed: "1", reverse: false, accessory: "", cup: "Off", note: "" },
    { action: "Cook the soup", add: ["potatoes", "water", "stock cube"], time: "25 min", temp: "100 °C", speed: "1", reverse: true, accessory: "", cup: "Simmering basket on lid", note: "Reverse keeps the potatoes whole while they cook." },
    { action: "Blend until smooth", add: ["pepper"], time: "1 min", temp: "—", speed: "5 → 10", reverse: false, accessory: "", cup: "On", note: "Raise the speed gradually." },
  ],
  tips: ["For a richer soup, blend in 50 g cream at speed 4 for 10 sec."],
  warnings: [],
})}`;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

export async function onRequestPost({ request, env }) {
  if (!env.AI) {
    return json({ error: "The site isn't set up yet: add a Workers AI binding named AI in Cloudflare, then redeploy.", code: "setup" }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Bad request.", code: "bad" }, 400);
  }

  const lang = body.lang === "European Portuguese" ? "European Portuguese" : "English";
  const servings = Math.min(12, Math.max(1, parseInt(body.servings, 10) || 4));
  const recipe = String(body.recipe ?? "").trim();
  const adjust = String(body.adjust ?? "").trim();

  // In Portuguese, every value must use the Bimby's own words, including the machine terms.
  const langRule = lang === "European Portuguese"
    ? 'Write all text in European Portuguese (Portugal), including every value. Use the Bimby words: speed "Colher" (never "Spoon"), "Turbo", "Modo massa" (never "Dough mode"), temp "Varoma" or "Modo dourar" (never "Browning mode"); accessory "Borboleta" (never "Butterfly whisk"), "Cesto" (never "Simmering basket"), "Varoma"; cup "Colocado", "Retirado" or "Cesto sobre a tampa" (never "On", "Off" or English). Times like "10 seg", "3 min", "1 min 30 seg". No English words anywhere.'
    : 'Write all text in English.';

  let prompt;
  if (adjust) {
    const current = Recipe.safeParse(body.current);
    if (!current.success) return json({ error: "Nothing to adjust yet. Get settings for a recipe first.", code: "nothing" }, 400);
    if (adjust.length > MAX_TEXT) return json({ error: "That change request is too long.", code: "tooLong" }, 400);
    prompt = `${langRule}\n\nCurrent settings:\n${JSON.stringify(current.data)}\n\nChange requested by the user:\n"""${adjust}"""\n\nReturn the full updated recipe.`;
  } else {
    if (!recipe) return json({ error: "Describe a dish first.", code: "describe" }, 400);
    if (recipe.length > MAX_TEXT) return json({ error: `Please keep the recipe under ${MAX_TEXT} characters.`, code: "tooLong" }, 400);
    prompt = `Servings: ${servings}\n${langRule}\n\nThe user's recipe or idea:\n"""${recipe}"""`;
  }

  const messages = [
    { role: "system", content: SYSTEM },
    { role: "user", content: prompt },
  ];

  // The free model sometimes answers with empty lists; ask once more if it does.
  for (let attempt = 1; attempt <= 2; attempt++) {
    let out;
    try {
      out = await env.AI.run(MODEL, {
        messages,
        response_format: { type: "json_schema", json_schema: SCHEMA },
        max_tokens: 3000,
      });
    } catch (err) {
      const msg = String(err?.message || err);
      if (/neuron|daily|limit|quota|capacity|4006|3036/i.test(msg)) {
        return json({ error: "Today's free AI allowance is used up. Try again tomorrow.", code: "limit" }, 429);
      }
      if (attempt === 2) {
        return json({ error: "The AI service had a problem. Try again.", code: "ai" }, 502);
      }
      continue;
    }

    let data = out?.response;
    if (typeof data === "string") {
      try { data = JSON.parse(data); } catch { data = null; }
    }
    const parsed = Recipe.safeParse(data);
    if (parsed.success) return json(parsed.data);

    messages.push(
      { role: "assistant", content: typeof out?.response === "string" ? out.response : JSON.stringify(out?.response ?? {}) },
      { role: "user", content: "That answer is incomplete: the ingredients and steps are missing or empty. Reply again with the complete recipe: every ingredient with its amount and every step with time, temperature, speed and reverse." },
    );
  }

  return json({ error: "The AI didn't return a complete recipe. Try again, or describe the dish in more detail.", code: "incomplete" }, 502);
}
