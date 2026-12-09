# Framelight Studio (Android)

AI video studio for Android. Type prompts, get high-quality AI videos up to
**10 minutes**, assembled scene by scene into one MP4 at 720p, in landscape
(16:9), portrait (9:16) or square (1:1).

The APK bundles only the user interface. Generation happens on **your own
Cloudflare backend** (`../framelight-cloud`) using Workers AI (xAI video model
via AI Gateway Unified Billing), a Workflow for scene orchestration, R2 for
storage and an FFmpeg container for the final merge. **Nothing is generated or
billed until you deploy that backend and point this app at it.**

Because current AI video models output short clips, a 10-minute video is many
scenes joined together — expect cuts between scenes, not one continuous shot,
and expect each scene generation to be billed by the provider.

## Cost, up front

About **$0.07 per generated second at 720p** (catalog figure), so a full
10-minute video is about **$42** in AI Gateway credits before infrastructure
costs (R2, Containers, KV, Workflows) and before any re-rolls of scenes you
don't like. The app always shows an estimate and requires an explicit
"I agree to pay" confirmation before it sends anything to the backend, and the
backend enforces a monthly budget cap (`MONTHLY_BUDGET_USD`) before starting a
job.

## Setup

1. Deploy the backend: see `../framelight-cloud/README.md` (Cloudflare account,
   Workers Paid plan, AI Gateway with Unified Billing credits, R2 bucket, KV
   namespace, Docker for the FFmpeg container).
2. Install this APK (build it with `./build.sh` from the repository root).
3. Open Framelight Studio, paste your Worker URL
   (e.g. `https://framelight-cloud.you.workers.dev`) and your `STUDIO_API_KEY`,
   tap **Test connection & save**.

Your API key is stored only on this phone (the app's private storage) and is
sent only to your own backend, over HTTPS. Cloudflare credentials never touch
the phone. Use **Settings** to change the connection or disconnect.

## Using the studio

- **Video title** — shown in the job list and used for the download filename.
- **Aspect ratio** — 16:9 landscape, 9:16 portrait (TikTok/Shorts/Reels), 1:1 square.
- **Scenes** — each scene has a prompt and a 1–15 second duration. Add up to 60
  scenes; the total can be at most 10 minutes. Reorder with the arrow buttons.
- **Summary** — live totals and the estimated generation cost at 720p.
- **Generate** — opens a cost confirmation; nothing is submitted until you
  check the agreement box and tap **Confirm & generate**.
- **Job screen** — scene-by-scene progress, then the finished video (with poster
  frame), a **Download MP4** button (via the Android DownloadManager, files land
  in Downloads) and single-purpose, 10-minute download links.
- **Recent videos** — the last eight jobs on this phone, with their status.

## What the APK does not do

- No offline generation — internet and your deployed backend are required.
- No fake/simulated output — if the backend is unreachable or unconfigured the
  app says so; it never fabricates a video.
- No Cloudflare account creation, deployment or billing — those happen in your
  Cloudflare dashboard (see the backend README).

## Building

```bash
./build.sh   # from the repo root or this directory
```

Outputs `android-framelight/app/build/Framelight-Studio-1.0.apk` and copies it
to the repository root as `Framelight-Studio.apk` (gitignored). The build runs
the web unit tests and the no-emoji gate first. The toolchain is the shared
offline one in `../android/tools` (see `../android/fetch-tools.sh`).
