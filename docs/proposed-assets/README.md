# Proposed original project assets

Date: 17 December 2026. Branch: `feature/phase-1-multilingual-voice-bi`.

These files are original, self-authored geometric SVG artwork for this project. They use the application's existing palette (`#5b5fc7`, `#9296f0`, `#1c1a2e`, `#f8f7fb`) and do not copy third-party logos, brand icons or copyrighted illustrations. No font files are embedded; text uses system fonts.

| Current asset | Finding | Proposed original file | Applied automatically? |
|---|---|---|---|
| `public/favicon.svg` | No documented source/license; purple ribbon/bolt mark resembles a third-party logo generator output. | `docs/proposed-assets/favicon-original.svg` (simple bar-chart mark) | **No** — current file was not overwritten; owner approval required. |
| `public/icons.svg` | No documented source/license; contains third-party social brand glyphs and is not referenced by app source. | `docs/proposed-assets/icons-original.svg` (generic chart/table/link/sliders symbols, no third-party brand marks) | **No** — current file was not overwritten. Recommended: remove the unused sprite from `public/` instead of shipping it. |
| `docs/banner.svg` | No documented source/license; documentation banner only. | `docs/proposed-assets/banner-original.svg` (1600×500 original geometric banner) | **No** — current file was not overwritten. |
| `public/og-image.png` | Missing, but referenced by the uncommitted `index.html` edit as `/og-image.png`. | `docs/proposed-assets/og-image.svg` rendered to `docs/proposed-assets/og-image.png` (1200×630) | `public/og-image.png` was added as a **new** original file (nothing overwritten) so the current metadata path resolves in the production build. Owner may replace or remove it. |

## How to apply the proposed replacements after owner approval

```bash
cp docs/proposed-assets/favicon-original.svg public/favicon.svg
cp docs/proposed-assets/icons-original.svg public/icons.svg
cp docs/proposed-assets/banner-original.svg docs/banner.svg
cp docs/proposed-assets/og-image.png public/og-image.png
```

To remove the unused icon sprite instead of keeping it (recommended after owner confirms it is not needed):

```bash
git rm public/icons.svg
```

After any approved replacement, rerun `npm test`, `npm run build`, the metadata/asset browser check and the standard QA suites. The existing unverified SVGs remain in the repository and build until the owner makes this decision.
