# Pickleball Scoreboard (Netlify)

Static scoreboard (`public/index.html`) + one Netlify Function (`netlify/functions/match.mjs`)
that stores live match state in Netlify Blobs, so a phone can score while a TV displays.

## Deploy (browser only)
1. Create a GitHub repository and upload everything in this folder (keep the folder structure).
2. In Netlify: Add new project -> Import an existing project -> GitHub -> pick the repo.
3. Leave the build command empty. Publish directory = `public` (already set in netlify.toml). Deploy.
4. Open `https://YOUR-SITE.netlify.app/api/match?code=TEST12` - you should see `{"error":"Match not found"}`.
5. Open the site -> Settings -> Live sync -> Start live sync.

Note: Netlify drag-and-drop deploys do NOT include Functions, so use GitHub (or the Netlify CLI).
