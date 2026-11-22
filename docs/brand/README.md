# repo.io brand identity

- Status: **reference adopted** (2026-11-22, Mohamed)
- Reference: [`repoio-brand-sheet.png`](repoio-brand-sheet.png). This sheet is the brand
  reference for presentations, documentation and the console's logo and favicon.
- Logo files: [`logo/`](logo), a vector redraw of the sheet's logo. Source:
  [`source/gen-logo.js`](source/gen-logo.js).

Scope: the brand covers the logo, presentations, documentation, the PDF and PPTX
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
- **Mark:** two rounded parallelograms rising to the right. The upper one runs from
  Lavender to Violet; the lower, larger one runs from Indigo to Blue.
- **Wordmark:** `repo.io` in a geometric sans. The dot is Violet; the rest is Ink, or
  white on dark.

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
| Ink | `#0A1A33` | Wordmark, headings, dark slide backgrounds, app-icon tile |

Brand gradient (from the sheet): `linear-gradient(135deg, #A855F7, #7C3AED, #5B21B6)`.
Use it for one accent per page or slide: a bar, a divider or a cover band. Never use
it behind body text.

Note on the dark colour: the sheet labels its first swatch "Deep Teal #0F3D3A".
However, the wordmark, the app-icon tile and the dark cards on the sheet are drawn
in a dark navy (sampled around `#02132B`). The logo files use **Ink `#0A1A33`** to
match the drawn logo. Whether Deep Teal stays in the palette is an open question
(below).

## Typography

- **Wordmark:** Outfit Bold (SIL Open Font License 1.1), outlined in the SVGs. The
  sheet does not name its typeface; Outfit is the closest open match.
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
- **Imagery:** the sheet's photography and device mock-ups are illustrations of the
  style, not assets. Do not reuse its photos of people, and never present its
  dashboard mock-up as a product screenshot. Use real console screenshots.

## Open questions (brand owner)

1. Dark brand colour: Deep Teal `#0F3D3A` as labelled, or the navy Ink the logo is
   drawn in? The logo files use Ink until this is decided.
2. Confirm Outfit as the brand typeface, or name the sheet's typeface.
3. The Arabic tagline, and whether the wordmark gets an Arabic lockup.
