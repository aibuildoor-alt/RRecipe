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
  ingredients: z.array(z.string()),
  steps: z.array(Step),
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
If the request is not about food, set the title to a short explanation and leave the lists empty.
Write all text in the language the user asks for.`;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

export async function onRequestPost({ request, env }) {
  if (!env.AI) {
    return json({ error: "The site isn't set up yet: add a Workers AI binding named AI in Cloudflare, then redeploy." }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Bad request." }, 400);
  }

  const lang = body.lang === "European Portuguese" ? "European Portuguese" : "English";
  const servings = Math.min(12, Math.max(1, parseInt(body.servings, 10) || 4));
  const recipe = String(body.recipe ?? "").trim();
  const adjust = String(body.adjust ?? "").trim();

  let prompt;
  if (adjust) {
    const current = Recipe.safeParse(body.current);
    if (!current.success) return json({ error: "Nothing to adjust yet. Get settings for a recipe first." }, 400);
    if (adjust.length > MAX_TEXT) return json({ error: "That change request is too long." }, 400);
    prompt = `Write all text in ${lang}.\n\nCurrent settings:\n${JSON.stringify(current.data)}\n\nChange requested by the user:\n"""${adjust}"""\n\nReturn the full updated recipe.`;
  } else {
    if (!recipe) return json({ error: "Describe a dish first." }, 400);
    if (recipe.length > MAX_TEXT) return json({ error: `Please keep the recipe under ${MAX_TEXT} characters.` }, 400);
    prompt = `Servings: ${servings}\nWrite all text in ${lang}.\n\nThe user's recipe or idea:\n"""${recipe}"""`;
  }

  let out;
  try {
    out = await env.AI.run(MODEL, {
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_schema", json_schema: SCHEMA },
      max_tokens: 3000,
    });
  } catch (err) {
    const msg = String(err?.message || err);
    if (/neuron|daily|limit|quota|capacity|4006|3036/i.test(msg)) {
      return json({ error: "Today's free AI allowance is used up. Try again tomorrow." }, 429);
    }
    if (/JSON Mode/i.test(msg)) {
      return json({ error: "The AI couldn't format an answer for that. Try describing it differently." }, 502);
    }
    return json({ error: "The AI service had a problem. Try again." }, 502);
  }

  let data = out?.response;
  if (typeof data === "string") {
    try { data = JSON.parse(data); } catch { data = null; }
  }
  const parsed = Recipe.safeParse(data);
  if (!parsed.success) {
    return json({ error: "The answer came back in the wrong shape. Try again." }, 502);
  }
  return json(parsed.data);
}
