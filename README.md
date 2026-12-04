# Professional Hub

One place to keep a professional profile up to date. You edit **data**, and the hub
**generates** the outputs: the CV now, and later the website, photo galleries and an activity feed.

```
data/*.yaml  ──►  npm run cv  ──►  cv/generated/*.tex  ──►  XeLaTeX  ──►  dist/Elijah_Phifer_CV.pdf
(content)                           (never edit by hand)     (cv/main.tex + structure.tex = design)
```

## Quick start

```bash
npm install
npm run dashboard     # open the dashboard at http://localhost:4321 (edit, preview the CV, publish)

npm run cv            # build both CVs: dist/<name>.pdf (public) + dist/private/<name>.pdf (full)
npm run cv -- --no-blind   # one-off build with blind mode off
npm run site          # rebuild CV + regenerate website files, show what would change
npm run site -- --publish "message"   # ...commit the hub-owned website files and push (goes live)
npm run validate      # check all data files against the schema
npm run typecheck
```

**Desktop icon (macOS):** `scripts/open-hub.sh` starts the dashboard server if it isn't running
(logging to `~/Library/Logs/professional-hub.log`) and opens it in your browser. To make a
clickable app for it:

```bash
osacompile -o ~/Desktop/"Professional Hub.app" -e 'do shell script "'"$PWD"'/scripts/open-hub.sh > /dev/null 2>&1 &"'
```

**Stopping the server:** press *Quit hub* at the bottom of the dashboard's sidebar, or just close
the tab: the server stops itself 5 minutes after the last dashboard tab closes
(`HUB_IDLE_MINUTES=0 npm run dashboard` keeps it running until Ctrl+C).

**LinkedIn posts:** the dashboard's *LinkedIn posts* page lists posts shown as cards on the
website's LinkedIn channel. Paste the post's link (or its whole *Embed* snippet) and the text to
show; the date is read from the link. LinkedIn has no feed API for personal profiles, so posts are
added by hand.

Requires Node 22+ and a TeX distribution with `latexmk` and `xelatex` (fonts are bundled in `cv/fonts/`).
On a fresh clone, copy `data/private.example.yaml` to `data/private.yaml`.

## The dashboard
A local web app (`src/server/` + `dashboard/`), with forms generated from the same schemas the
generators use: add a field to `src/lib/schema.ts` and it appears in the dashboard.

- **Save** (⌘S) writes the YAML file, keeping your comments and formatting (only edited entries change),
  then rebuilds the CV; the preview pane shows the private or public PDF.
- **Publish** shows exactly which website files change (with a diff), then commits *only* the
  hub-owned files and pushes.
- It listens on 127.0.0.1 only and rejects requests from other sites.

## Private info
`data/private.yaml` (git-ignored) holds your phone number and references. Contact rows marked
`private: true` in `profile.yaml` are filled from it. The **private CV** (`dist/private/`, git-ignored)
includes everything; the **public CV** (`dist/`, committed and put on the website) leaves those rows
out and prints "Available upon request" for references.

## Website (Jekyll, academic-homepage template)
`data/site.yaml` points at your local clone of the website repo. The hub **owns** these paths there and
rewrites them on every sync: `_data/profile.yml`, `_data/authors.yml`, `_data/navigation.yml`,
`_data/events.yml`, `_data/projects.yml`, `_data/posts.yml`, `events.html`, `_news/`, `_publications/`, `assets/images/events/`, `assets/images/posts/` and the CV PDF. Everything else (layouts, styles, images, `_data/display.yml`) is yours to edit by hand.

Per-item flags work across all data files: `cv: false` (website only), `site: false` (CV only),
`web: {...}` (website-only field overrides) and `blind: {...}` (blind-mode overrides).

## Photos & events
1. Drop photos into an inbox folder (set in **Settings → Inbox**). By default that's **My Drive/Hub Inbox**
   on Google Drive (upload from your phone; it syncs to your Mac) and the local `inbox/` folder.
2. In the dashboard, open **Photos inbox**, select photos and add them to a new or existing event.
   HEIC (iPhone), JPEG, PNG and WebP all work.
3. The hub writes web-sized copies (1600px, plus 600px thumbnails) to `media/events/<event>/` with all
   metadata removed (including GPS location), moves each original to a `Processed` subfolder of its inbox
   (nothing is deleted), and adds the photos to `data/events.yaml`.
4. On the next publish, the website gets an **Events** page with a gallery per event, and the news feed
   gets a line linking to it (turn that off per event with `news: false`).

**LinkedIn:** paste a post's URL into an event or news item (`linkedin` field). The website links to it,
and the dashboard offers to set the date from the post (LinkedIn post IDs encode their timestamp).

## Finding new publications
**Find publications** checks OpenAlex (a free, open index of scholarly works; Google Scholar has no API)
for works by your author profile that aren't in `publications.yaml` yet, matched by OpenAlex ID, DOI or
title. **Add** inserts one with authors, venue, year and DOI filled in; **skip** remembers your choice.

## Where things live

| Path | What | Edit? |
|---|---|---|
| `data/profile.yaml` | name, contact rows, links, research interests | yes |
| `data/education.yaml`, `experience.yaml`, `publications.yaml`, `awards.yaml`, `activities.yaml`, `projects.yaml`, `skills.yaml` | CV content | yes |
| `data/settings.yaml` | blind mode, CV file name, publication group order/headings | yes |
| `data/news.yaml`, `people.yaml`, `site.yaml` | website news, co-author names/links, website settings | yes |
| `data/private.yaml` | phone + references (git-ignored) | yes |
| `data/events.yaml` + `media/events/` | events and their processed photos | yes (via dashboard) |
| `cv/main.tex`, `cv/structure.tex` | CV **design**: section order, headings, layout, fonts | yes |
| `cv/generated/` | rendered sections | no (overwritten) |
| `src/` | schema, loader, LaTeX renderers, CLI | code |

### Text formatting in data files
Plain text, with LaTeX special characters (`& % $ # _`) escaped automatically, plus a small markdown subset:
`**bold**`, `*italic*`, `[link text](https://…)`, and `"quotes"`, which become proper curly quotes.

### Blind mode (double-anonymous review)
With `blindMode: true` in `data/settings.yaml`, any item carrying a `blind:` block uses those
overrides. `blind: { hide: true }` removes the item. Example:

```yaml
- id: cain27-pairstudio
  venue: CAIN 2027
  venueSuffix: (under review)
  blind: { authorsText: "**Phifer, E.**, et al.", venue: Under review, venueSuffix: "" }
```

Your own name (`profile.citationName`) is bolded automatically in author lists.

## Roadmap
1. ✅ **Foundation:** data schema, CV generator, local compile
2. ✅ **Website sync:** generate the Jekyll site's profile, authors, news and publications, copy in the CV, publish
3. ✅ **Dashboard:** local web UI with forms for every section, live CV preview and a Publish button
4. ✅ **Media and feeds:** photo inbox (Google Drive or local), event galleries, LinkedIn post links, OpenAlex publication sync
