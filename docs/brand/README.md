# repo.io brand identity

- Status: **reference adopted** (2026-11-22, Mohamed)
- References:
  - [`reference/repoio-logo-master.png`](reference/repoio-logo-master.png): the
    master logo (2026-11-22). It wins over the sheet wherever the two differ.
  - [`reference/repoio-brand-sheet.png`](reference/repoio-brand-sheet.png): the
    brand sheet, for colours, layouts and the style of slides and documents.
  - [`imagery/hero-banner.jpg`](imagery/hero-banner.jpg): the approved hero image.
    It is the console's Home banner and can be used as a cover image.
- Logo files: [`logo/`](logo), a vector redraw fitted to the master. Source:
  [`source/gen-logo.js`](source/gen-logo.js).

Scope: the brand covers the logo, presentations, documentation, the PDF and PPT
exports of broadcasts (ADR-0003), the favicon and the sign-in / splash screens.
**It does not re-theme the console.** The console stays on `sap_horizon` (Morning
Horizon, ADR-0010). Brand colours are not injected into UI5 theme parameters
without a new ADR.

## Logo

| File | Use |
|------|-----|
| `logo/logo.svg` (`logo.png`, `logo@1200w.png`) | Primary lockup on light backgrounds (white, Lavender Mist): console shell, documents, slides |
| `logo/logo-on-dark.svg` (`logo-on-dark.png`, `logo-on-dark@1200w.png`) | Lockup on Ink or dark imagery: title and closing slides, dark covers |
| `logo/mark.svg` (`mark-512.png`) | The mark alone where the name is already present, or space is tight (square avatars) |
| `logo/app-icon.svg` (`app-icon-512.png`, `app-icon-1024.png`) | App icon: the mark on a rounded Ink tile |
| `logo/favicon.svg` (`favicon-32.png`, `favicon-180.png`) | Browser tab and bookmarks: the mark on a rounded Lavender Mist tile |

Construction:
- **Mark:** two rounded parallelograms rising to the right, about 33°. They were
  fitted to the master with 97 % overlap.
  - The upper one runs from magenta-violet `#C24EFB` to violet `#6A2EF7`.
  - The lower, larger one runs from indigo `#2516FA` to blue `#2197FE`, with a
    violet `#5B3EFC` tint at its left end.
- **Wordmark:** `repo.io`, each letter fitted to the master. The dot is electric
  violet `#6122FB`; the rest is Ink, or white on dark.
- **Not in the redraw:** the master's two small details, the light bridge between the
  pills and the inner shading of the lower pill. If a print vendor needs them, work
  from the master PNG.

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
- **Console:** keeps the theme's fonts (SAP 72 and Noto Sans Arabic), per ADR-0010.

## Presentations and documents

- **Title slide:** an Ink background, `logo-on-dark`, the gradient as one band, the
  title in white Outfit Bold and a Lavender date line.
- **Content slides:** a white or Lavender Mist background with Ink headings. The
  small `logo` goes in a corner. Use Violet and Blue for charts, then Lavender and
  Slate Gray.
- **Documents:** the `logo` lockup at the top of the first page. Use Ink headings,
  with Violet for links and callouts.
- **Taglines (from the sheet):**
  - "Data in motion."
  - "From raw data to clear decisions."
  - "Building a trusted data foundation — Governance · Quality · Innovation."
  - An Arabic tagline is not defined yet.
- **Imagery:**
  - Use `imagery/hero-banner.jpg` for covers and banners.
  - The sheet's other photography and device mock-ups illustrate the style; they
    are not assets.
  - Never present the sheet's dashboard mock-up as a product screenshot. Use real
    console screenshots.

## Open questions (brand owner)

1. Dark brand colour: Deep Teal `#0F3D3A` as labelled, or the navy Ink the logo is
   drawn in? The logo files use Ink until this is decided.
2. Confirm Outfit as the brand typeface, or name the sheet's typeface.
3. The Arabic tagline, and whether the wordmark gets an Arabic lockup.
