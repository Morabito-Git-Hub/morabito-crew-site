# Morabito Crew

The Morabito Lawn & Tree Care employee app at https://crew.morabitolawnandtreecare.com.

## How it goes live

Netlify deploys this repo automatically. Every push to `main` publishes the `site/` folder (see `netlify.toml`). There is no build step.

## What's here

- `site/` - the app itself (plain HTML, CSS and JavaScript), exactly what the browser loads.

This repo is public. It holds only files the live site already serves. Database setup and script files are kept elsewhere.

## Keys

`site/config.js` holds only the Supabase publishable key, which is meant to ship in the app. Never commit a secret or service role key, a password, or any crew data.

## Making a change

1. Edit files in `site/`.
2. When a cached file changes, bump the version in `site/sw.js` so phones pick up the new copy.
3. Push to `main`. Netlify publishes it in about a minute.
