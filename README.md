# RRecipe

Describe a dish in plain words and get manual-mode settings for a TM7 kitchen robot: time, temperature, speed and reverse for every step.

- `public/index.html`: the whole page (HTML, CSS and JS in one file).
- `functions/api/recipe.js`: a Cloudflare Pages Function that asks Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) and returns the steps as JSON. The machine rules the AI follows are in `SYSTEM` in that file.
- No `wrangler.toml`: all Cloudflare settings live in the dashboard.

## Deploy on Cloudflare Pages

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → pick this repo.
2. Build settings: framework preset **None**, build command `npm install`, build output directory `public`.
3. Your project → **Settings** → **Bindings** → **Add** → **Workers AI**. Variable name: `AI`. Save, then redeploy (**Deployments** → ⋯ → **Retry deployment**).

## Cost

Free. On the Workers Free plan, Workers AI gives 10,000 "neurons" a day, which is roughly 30 recipes. When they're used up, the site says so until the allowance resets at 00:00 UTC. It never charges you on the Free plan.

## Run locally

```
npm install
npm run dev
```

Then open http://localhost:8788. Without the AI binding the page loads, but asking for settings shows a setup message. To use the real AI locally, run `npx wrangler login`, then add `--ai AI` to the dev command. That uses the same daily allowance.
