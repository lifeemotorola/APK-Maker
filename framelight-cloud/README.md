# Framelight Cloud

Backend for **Framelight Studio** (the Android AI video app in `../android-framelight`).
It generates long videos the only way current AI video models support them: scene by
scene — each scene is a short AI-generated clip — and joins them into a single MP4.

- **Generation**: `xai/grok-imagine-video` via Workers AI through **AI Gateway Unified
  Billing** (Cloudflare holds the provider keys; you buy credits in your AI Gateway).
  Clips are 1–15 seconds, 480p or 720p, aspect ratios 16:9 / 9:16 / 1:1 (and others the
  model supports). 720p is what the app requests by default.
- **Orchestration**: a Workflow (`VideoWorkflow`) generates every scene durably, reports
  progress to KV after each scene, then hands off to an FFmpeg container.
- **Assembly**: a Container (`FFmpegContainer`, `renderer/`) pulls the clips from R2 over
  the S3 API, normalizes them (H.264 / yuv420p / 1280x720 or matching the ratio / 30 fps /
  AAC 48 kHz) and concatenates them into one MP4 with a poster frame. Normal Workers
  cannot run FFmpeg, which is why the container exists.
- **Storage**: R2 (`framelight-videos` bucket — final `jobs/<id>/final.mp4`, poster and
  short-lived intermediate clips, which are deleted after assembly). Job records and the
  budget ledger live in KV (`STUDIO_KV`).
- **Cost control**: the app shows an estimate and requires explicit confirmation. The
  backend reserves the estimate against `MONTHLY_BUDGET_USD` in KV before enqueuing
  anything, refuses new jobs once the cap is reached, and caps paid model retries at one
  per scene. **This is an application-level guard, not a provider hard stop** — also set a
  cost limit on the AI Gateway itself in the dashboard.

## What this is and is not

- A single scene is AI-generated video. A 10-minute video is many scenes generated back
  to back and joined — there will be cuts between scenes and no guarantee of visual
  continuity of characters or worlds between them.
- Quality, generation speed and provider pricing are properties of the underlying model
  and of your AI Gateway credits — not of this code. At the catalog price of
  $0.07/second (720p), 10 minutes of clips is about **$42** in credits before
  infrastructure (R2, Containers, Workflows, KV) and before re-rolls of unusable scenes.
- Nothing here has been run against a live, billed Cloudflare account yet. Treat the
  first deploy as a staging run and watch the dashboard.

## Prerequisites

1. A Cloudflare account with the **Workers Paid** plan (Workflows and Containers are
   not free-tier features).
2. **AI Gateway**: dashboard -> AI -> AI Gateway -> create one named `framelight`
   (or set your own id in `wrangler.toml` `AI_GATEWAY_ID`) and enable **Unified Billing**
   with enough credits (≈$42+ per 10-minute video at 720p).
3. **Docker Desktop** (or compatible) running locally — the container image is built at
   deploy time.
4. Node.js 20+.

## Setup

```bash
cd framelight-cloud
npm install

# 1. R2 bucket for outputs
npx wrangler r2 bucket create framelight-videos

# 2. KV namespace for job records and the budget ledger
npx wrangler kv namespace create STUDIO_KV
#   -> copy the printed id into wrangler.toml  ([[kv_namespaces]] id = "...")

# 3. Secrets: the app's API key (make it long and random) ...
npx wrangler secret put STUDIO_API_KEY
# 4. ... and an R2 S3 API token for the container to read/write the bucket
#    (dashboard -> R2 -> Manage R2 API Tokens -> Create token, Admin Read & Write,
#    scoped to framelight-videos)
npx wrangler secret put R2_ACCESS_KEY_ID
npx wrangler secret put R2_SECRET_ACCESS_KEY
npx wrangler secret put R2_ENDPOINT        # https://<account-id>.r2.cloudflarestorage.com
npx wrangler secret put R2_BUCKET          # framelight-videos
```

The container never receives the AI provider keys (they stay inside the AI Gateway) and
the Android app never receives any Cloudflare credential — only the `STUDIO_API_KEY` it
sends as a bearer token to your own Worker URL.

## Deploy

```bash
docker info          # must succeed while deploying the container image
npx wrangler deploy
```

Wrangler builds `renderer/Dockerfile`, pushes the image and publishes the Worker. Note
the URL it prints (e.g. `https://framelight-cloud.<you>.workers.dev`).

Sanity check:

```bash
curl -s https://framelight-cloud.<you>.workers.dev/health
# {"ok":true,"configured":true,"missing":[],"model":"xai/grok-imagine-video","rateUsdPerSecond":0.07}
```

`ok:false` and a `missing` list tells you exactly which binding or secret is absent.

Estimate (no charge):

```bash
curl -s -X POST https://framelight-cloud.<you>.workers.dev/api/estimate \
  -H "Authorization: Bearer $STUDIO_API_KEY" -H 'Content-Type: application/json' \
  -d '{"project":{"title":"Harbor test","ratio":"16:9","scenes":[{"prompt":"Drone over Monrovia at golden hour","duration":5}]}}'
```

Create (charges your AI Gateway credits): the JSON body must include
`"confirmEstimateUsd": <the estimate you showed>`:

```bash
curl -s -X POST https://framelight-cloud.<you>.workers.dev/api/projects \
  -H "Authorization: Bearer $STUDIO_API_KEY" -H 'Content-Type: application/json' \
  -d '{"project":{"title":"Harbor test","ratio":"16:9","scenes":[{"prompt":"Drone over Monrovia at golden hour","duration":5}]},"confirmEstimateUsd":0.35}'
```

Poll `GET /api/projects/<id>` for progress; when `status` is `complete`, call
`POST /api/projects/<id>/download` for a 10-minute one-time link to the MP4 and the
poster image.

## Point the Android app at it

Install `Framelight-Studio.apk` (built by `../android-framelight/build.sh`), open it,
and enter your Worker URL and API key once. They are stored only on the phone.

## Notes, limits and privacy

- Videos and posters stay in your R2 bucket until you delete them. Intermediate scene
  clips are deleted after assembly. Job records expire from KV after 14 days.
- Download tokens expire after 10 minutes and only expose the finished file — the MP4
  is never served unauthenticated otherwise.
- Prompts are stored in KV job records for the job's lifetime; delete the job record if
  a prompt is sensitive.
- The budget ledger is best-effort: concurrent submissions passing the check at the
  same moment can both be accepted. The $ cap is a guard rail, not an SLA.
- The model refuses some prompts (content policy). A refused or failed scene fails the
  job; already-generated scenes were still billed. Regenerate with an edited prompt.
- Provider prices change; `rateUsdPerSecond` is the catalog figure this build was
  verified against (2026-11). Confirm the current rate in the Cloudflare dashboard and
  adjust `RATE` in `src/domain.js` — the app reads the rate from the server.
