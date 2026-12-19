# RRecipe

Describe a dish in plain words and get manual-mode settings for a TM7 kitchen robot: time, temperature, speed and reverse for every step.

- `public/index.html`: the whole page (HTML, CSS and JS in one file).
- `functions/api/recipe.js`: a Cloudflare Pages Function that asks Claude (`claude-opus-5-5`) and returns the steps as JSON. The machine rules Claude follows are in `SYSTEM` in that file.
- No `wrangler.toml`: all Cloudflare settings live in the dashboard, so variables and secrets stay editable there.

## Deploy on Cloudflare Pages

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → pick this repo.
2. Build settings: framework preset **None**, build command `npm install`, build output directory `public`.
3. After the first deploy: **Settings** → **Variables and Secrets** → add `ANTHROPIC_API_KEY` as a **Secret** (Production), then redeploy.
   Get a key at https://platform.claude.com → API keys. Each request is billed to that account.

## Costs and limits

Anyone who has the site's address can use it, and every request spends API credit. The function rejects recipes over 4000 characters. To limit use further, add a rate-limiting rule in Cloudflare (**Security** → **WAF** → **Rate limiting rules**) for the path `/api/recipe`, and set a monthly spend limit in the Claude Console.

## Run locally

```
npm install
echo ANTHROPIC_API_KEY=your-key > .dev.vars
npm run dev
```

Then open http://localhost:8788. `.dev.vars` is ignored by Git.
