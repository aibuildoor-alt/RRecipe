// Cloudflare Pages Function: POST /api/recipe
// Turns a plain-words recipe into TM7 manual-mode settings using Claude.
// Needs the secret ANTHROPIC_API_KEY set in the Cloudflare Pages project.

import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";

const MAX_TEXT = 4000; // longest recipe text accepted, to keep costs predictable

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

const SYSTEM = `You turn recipes into manual-mode settings for a Thermomix / Bimby TM7 kitchen robot.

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
"accessory" is "" or e.g. "Butterfly whisk", "Varoma", "Simmering basket". "warnings" lists only real safety or capacity problems, otherwise it is empty.
If the request is not about food, set the title to a short explanation and leave the lists empty.
Write all text in the language the user asks for.`;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });

export async function onRequestPost({ request, env }) {
  if (!env.ANTHROPIC_API_KEY) {
    return json({ error: "The site isn't set up yet: the ANTHROPIC_API_KEY secret is missing in Cloudflare." }, 500);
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

  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

  try {
    const message = await client.beta.messages.parse({
      model: "claude-opus-5-5",
      max_tokens: 16000,
      system: SYSTEM,
      output_config: { effort: "medium", format: betaZodOutputFormat(Recipe) },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: prompt }],
    });

    if (message.stop_reason === "refusal") {
      return json({ error: "Claude couldn't help with that request." }, 422);
    }
    if (!message.parsed_output) {
      return json({ error: "The answer came back in the wrong shape. Try again." }, 502);
    }
    return json(message.parsed_output);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      return json({ error: "Too many requests right now. Wait a minute and try again." }, 429);
    }
    if (err instanceof Anthropic.AuthenticationError) {
      return json({ error: "The site's Claude API key is not valid." }, 500);
    }
    if (err instanceof Anthropic.APIError) {
      return json({ error: `Claude API error (${err.status ?? "network"}). Try again.` }, 502);
    }
    return json({ error: "Something went wrong. Try again." }, 500);
  }
}
