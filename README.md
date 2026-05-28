<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Logic Grid Puzzle Generator

This project is a React + Express logic-grid puzzle generator and analyzer. It lets you play built-in levels, inspect clue progression, and import custom puzzle tables through a server-side Gemini parser.

## Features

- Play built-in logic grid levels with row/column uniqueness checks
- View clue cards with locked, active, and satisfied states
- Use the O/X elimination matrix as a traditional deduction aid
- Toggle answer hints or auto-solve the current level
- Paste TSV or free-form puzzle data and let Gemini convert it into a playable level
- Preserve pre-filled known cells when Gemini identifies them from the source data

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Create `.env.local` and set `GEMINI_API_KEY` to your Gemini API key
3. Run the app:
   `npm run dev`

The app starts an Express server on port `3000`, serves the Vite frontend, and exposes the Gemini-backed endpoint at `/api/analyze-level`.

## Auto Deploy To Vercel

This project is configured so Vercel uses `api/[...route].js` for serverless API handling and `dist` as the frontend output.

To make cloud updates sync automatically:

1. Initialize this folder as a Git repository.
2. Push it to a GitHub repository.
3. Import that GitHub repository into Vercel.
4. Keep Vercel Auto Deploy enabled for your main branch.

After that, your flow becomes:

1. Edit code locally.
2. Commit and push to GitHub.
3. Vercel automatically rebuilds and deploys the latest version.

Important:

- Local dev uses `server.ts`.
- Vercel production uses `api/[...route].js`.
- If you change backend behavior, make sure the serverless route is updated too.
