# Deployment artifacts

Vercel's file-upload deploy API only accepts small inline files, and this project
has no GitHub↔Vercel link, so production runs a small loader instead of the whole
bot source.

- `node deploy/build-bundle.mjs <commit-sha>` builds `deploy/bundle.b64` (the
  minified bot, brotli-compressed and base64 encoded) and `deploy/loader.mjs`
  (the Vercel entry point).
- The loader fetches `deploy/bundle.b64` from this public repository at that
  immutable commit, checks its SHA-256, then imports it. Set `BOT_BUNDLE_REF`
  in Vercel to point at another ref without redeploying.
- Upload `deploy/loader.mjs` as `api/telegram.mjs`, plus `vercel.json`, when
  creating the Vercel deployment.

Local development does not need any of this: `npm start` runs `index.mjs`
directly against the source, and `npm test` exercises the source handlers.
