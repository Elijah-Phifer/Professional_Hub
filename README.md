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
rewrites them on every sync: `_data/profile.yml`, `_data/authors.yml`, `_news/`, `_publications/` and the
CV PDF. Everything else (layouts, styles, images, `_data/display.yml`) is yours to edit by hand.

Per-item flags work across all data files: `cv: false` (website only), `site: false` (CV only),
`web: {...}` (website-only field overrides) and `blind: {...}` (blind-mode overrides).

## Where things live

| Path | What | Edit? |
|---|---|---|
| `data/profile.yaml` | name, contact rows, links, research interests | yes |
| `data/education.yaml`, `experience.yaml`, `publications.yaml`, `awards.yaml`, `activities.yaml`, `projects.yaml`, `skills.yaml` | CV content | yes |
| `data/settings.yaml` | blind mode, CV file name, publication group order/headings | yes |
| `data/news.yaml`, `people.yaml`, `site.yaml` | website news, co-author names/links, website settings | yes |
| `data/private.yaml` | phone + references (git-ignored) | yes |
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
4. **Media and feeds:** a Google Drive "Hub Inbox" for photos, event galleries, LinkedIn post links, OpenAlex/Semantic Scholar publication sync
