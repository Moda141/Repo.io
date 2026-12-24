# repo.io brand identity

- Status: **adopted** (2026-11-22, Mohamed). Logo updated 2026-11-23: the
  "rising layers" mark (concept B in [`concepts/`](concepts)) with the tagline
  **Trusted Layer**.
- References:
  - [`logo/`](logo): the logo is defined by these vector files.
  - [`reference/repoio-logo-master.png`](reference/repoio-logo-master.png): the
    2026-11-22 master. It is still the source of the wordmark's letter shapes;
    its two-pill mark is retired.
  - [`reference/repoio-brand-sheet.png`](reference/repoio-brand-sheet.png): the
    brand sheet, for colours, layouts and the style of slides and documents.
  - [`imagery/hero-banner.jpg`](imagery/hero-banner.jpg): the approved hero image,
    with the current logo and tagline. It can be used as a cover image.
  - [`imagery/pattern-violet-layers.webp`](imagery/pattern-violet-layers.webp): the
    violet layered-glass pattern. It was the background of the sign-in page and is the background of the
    console's Home banner. Since 2026-12-20 (Mohamed) the sign-in hero is a photograph of people (`imagery/signin-people.webp`, Unsplash, free licence: David Schultz) under an Ink shade with the headline; the console itself shows no photographs.
- Source of the logo files: [`source/gen-logo.js`](source/gen-logo.js).

Scope: the brand covers the logo, presentations, documentation, the PDF and PPT
exports of broadcasts (ADR-0003), the favicon and the sign-in / splash screens.
**It does not re-theme the console.** The console stays on `sap_horizon` (Morning Horizon; it was `sap_fiori_3`, Quartz
Light, ADR-0031). Brand colours are not injected into UI5 theme parameters
without a new ADR.

## Logo

| File | Use |
|------|-----|
| `logo/logo.svg` (`logo.png`, `logo@1200w.png`) | Primary lockup on light backgrounds (white, Lavender Mist): console shell, documents, slides |
| `logo/logo-on-dark.svg` (`logo-on-dark.png`, `logo-on-dark@1200w.png`) | Lockup on Ink or dark imagery: title and closing slides, dark covers |
| `logo/logo-tagline.svg` (`logo-tagline.png`, `logo-tagline@1200w.png`) | Lockup with "Trusted Layer" on light backgrounds: covers, title slides, document title pages, sign-in |
| `logo/logo-tagline-on-dark.svg` (`logo-tagline-on-dark.png`, `logo-tagline-on-dark@1200w.png`) | The same on Ink or dark imagery |
| `logo/logo-tagline-on-image.svg` (`logo-tagline-on-image@1200w.png`) | The same on light photographs: the source layers are stronger and have no gaps, because a photo has no single background colour |
| `logo/mark.svg` (`mark-512.png`) | The mark alone where the name is already present, or space is tight (square avatars) |
| `logo/app-icon.svg` (`app-icon-512.png`, `app-icon-1024.png`) | App icon: the mark on a rounded Ink tile |
| `logo/favicon.svg` (`favicon-32.png`, `favicon-180.png`) | Browser tab and bookmarks: the mark on a rounded Lavender Mist tile |

Construction:
- **Mark ("rising layers"):** three equal rounded parallelograms rising to the
  right at 33°, stacked with a small gap. It reads as "a trusted layer over the
  sources", and it stays clear at 16 px.
  - The two lower **source layers** are muted: `#DCD8F3` and `#B9B0EE` on light,
    `#2B3566` and `#3D4A8A` on dark, `#BDB2F3` and `#9585F0` on photographs.
  - The top **golden layer** carries the brand gradient: magenta-violet `#C24EFB`,
    then violet `#5B3EFC`, then blue `#2197FE`.
  - The gaps are drawn in the background colour (white, Ink or Lavender Mist).
- **Wordmark:** `repo.io`, each letter fitted to the 2026-11-22 master. The dot is
  electric violet `#6122FB`; the rest is Ink, or white on dark.
- **Tagline:** "Trusted Layer" in Outfit Medium with light tracking, left-aligned
  with the wordmark. It is Slate Ink `#3E4C7A` on light and `#AEB6D9` on dark.
- **Avoid the stacked-diamond look.** The isometric layers of the Gemini draft
  resemble Databricks' mark (concept A). Keep the layers rising and pill-shaped.

The SVGs are outlined, so they need no font. Always use the files and never retype
the wordmark.

Rules:
- **Clear space:** at least the height of the wordmark's "o" on every side.
- **Minimum size:** 24 px tall for the lockup on screen (the console shell uses
  28 px) and 16 px for the mark alone. In print, 10 mm for the lockup.
- **Do not:**
  - Stretch, rotate or recolour the logo.
  - Re-letter the wordmark, or move the violet dot.
  - Place the light lockup on a dark or busy background.
  - Add shadows or outlines.

## Colour

| Name | Hex | Role |
|------|-----|------|
| Violet | `#7C3AED` | Primary brand colour, the wordmark dot, primary buttons on slides |
| Lavender | `#A855F7` | Gradient start, highlights |
| Blue | `#2E5BFF` | Gradient end of the mark, links and accents on slides |
| Lavender Mist | `#F2F0F8` | Light backgrounds, favicon tile, slide backgrounds |
| Slate Gray | `#5B6472` | Secondary text, captions |
| Deep Teal | `#0F3D3A` | Named on the sheet as the dark brand colour (see note) |
| Ink | `#061235` | Wordmark (sampled from the master), headings, dark slide backgrounds, app-icon tile |
| Electric Violet | `#6122FB` | The wordmark dot in the master logo |

Brand gradient (from the sheet): `linear-gradient(135deg, #A855F7, #7C3AED, #5B21B6)`.
Use it for one accent per page or slide: a bar, a divider or a cover band. Never use
it behind body text.

Note on the dark colour: the sheet labels its first swatch "Deep Teal #0F3D3A".
However, the wordmark, the app-icon tile and the dark cards on the sheet are drawn
in a dark navy, and the master logo's wordmark is `#061235`. The logo files use
**Ink `#061235`** to match the master. Whether Deep Teal stays in the palette is an open question
(below).

## Typography

- **Wordmark:** Outfit SemiBold (SIL Open Font License 1.1), outlined in the SVGs,
  with each letter fitted to the master. The master does not name its typeface;
  Outfit SemiBold is the closest open match by weight.
- **Presentations and documentation (proposal):**
  - Headings: Outfit SemiBold or Bold.
  - Latin body text: Outfit Regular.
  - Arabic text: Noto Sans Arabic, already bundled with the console.
  - Code and identifiers: a monospace font.
- **Console:** keeps the theme's 72 font (ADR-0035); its colours are the brand's, as theme parameters over Horizon (before: Quartz
  Light (ADR-0033, `scripts/make-console-theme.py`).

## Presentations and documents

- **Title slide:** an Ink background, `logo-on-dark`, the gradient as one band, the
  title in white Outfit Bold and a Lavender date line.
- **Content slides:** a white or Lavender Mist background with Ink headings. The
  small `logo` goes in a corner. Use Violet and Blue for charts, then Lavender and
  Slate Gray.
- **Documents:** the `logo` lockup at the top of the first page. Use Ink headings,
  with Violet for links and callouts.
- **Tagline: "Trusted Layer"** (2026-11-23). It replaces the sheet's "Data in
  motion". The longer line "Building a trusted data foundation — Governance ·
  Quality · Innovation" still works as a subtitle on covers. An Arabic tagline is
  not defined yet.
- **Imagery:**
  - Use `imagery/hero-banner.jpg` for covers, and the violet pattern for backgrounds
    and banners in the console.
  - The sheet's other photography and device mock-ups illustrate the style; they
    are not assets.
  - Never present the sheet's dashboard mock-up as a product screenshot. Use real
    console screenshots.

## Open questions (brand owner)

1. Dark brand colour: Deep Teal `#0F3D3A` as labelled, or the navy Ink the logo is
   drawn in? The logo files use Ink until this is decided.
2. Confirm Outfit as the brand typeface, or name the sheet's typeface.
3. The Arabic tagline (for "Trusted Layer"), and whether the wordmark gets an Arabic
   lockup.
