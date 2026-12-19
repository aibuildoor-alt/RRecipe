# RRecipe

Describe a dish in plain words and get manual-mode settings for your kitchen robot (Thermomix / Bimby TM7 or Lidl Monsieur Cuisine Smart): time, temperature, speed and reverse for every step.

To add a robot: add an entry to `ROBOTS` in `functions/api/recipe.js` (its facts and Portuguese words) and to `ROBOTS` and the `#robot` menu in `public/index.html`.

- `public/index.html`: the whole page (HTML, CSS and JS in one file).
- `functions/api/recipe.js`: a Cloudflare Pages Function that asks Cloudflare Workers AI (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`) and returns the steps as JSON. The machine facts for each robot are in `ROBOTS` in that file.
- `wrangler.toml`: Cloudflare settings, including the Workers AI binding `AI`. Because it's here, the dashboard shows bindings as read-only.

## Deploy on Cloudflare Pages

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Pages** → **Connect to Git** → pick this repo.
2. Build settings: framework preset **None**, build command `npm install`. The output folder (`public`) and the AI binding come from `wrangler.toml`; nothing else to add.

## Cost

Free. On the Workers Free plan, Workers AI gives 10,000 "neurons" a day, which is roughly 30 recipes. When they're used up, the site says so until the allowance resets at 00:00 UTC. It never charges you on the Free plan.

## Run locally

```
npm install
npm run dev
```

The AI binding always runs on Cloudflare, so first sign in once with `npx wrangler login`. Then open http://localhost:8788. Local requests use the same daily allowance.
