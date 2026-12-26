# ADR 066: Inter, self-hosted, for the interface text

Date: 2026-12-14. Status: accepted for `RYT-214`. Changes the "readable system-font body text"
line of the [design system](../design-system.md). No database change. Amended by
[ADR 083](083-materials-of-the-interface.md): headings use Literata too, not Georgia.

## Context

The interface asked for `Inter, ui-sans-serif, system-ui, sans-serif` but never shipped Inter, so
every platform drew its own face: Segoe UI on Windows, Roboto on Android, San Francisco on Apple
devices and DejaVu Sans on Linux, the continuous integration machine included. DejaVu is much
wider than the others. Tight phone and tablet layouts (the Crónicas toolbars, the map's notice
beside its controls at 150 % text) held on one machine and wrapped on another, and the same
end-to-end checks passed locally and failed in continuous integration. The owner chose on
14 December 2026 to ship Inter rather than accept those cases as limits of room.

## Decision

1. **Inter is self-hosted** from `@fontsource-variable/inter` (SIL Open Font License 1.1), one
   variable file per script subset, imported once in `src/main.tsx`. Its family,
   `'Inter Variable'`, leads the Mantine theme (`src/app/theme.ts`) and the kit's `--font-sans`
   (`src/app/kit.css`); `Inter` and the system faces stay behind it as fallbacks.
2. **Headings and the book keep their serifs.** Headings keep Georgia with serif fallbacks; the
   Crónicas book keeps Literata, also self-hosted (ADR 065).
3. Fonts load with `font-display: swap`: the text shows at once in a fallback and takes Inter
   when it arrives; the offline shell caches the files with the rest of the build.

## Consequences

- Layouts are measured against one face on every device and in continuous integration.
- Windows and Android users see Inter instead of their system face.
- The Latin subset adds about 48 KB (woff2) to the first visit; other subsets load only when
  their characters appear.
