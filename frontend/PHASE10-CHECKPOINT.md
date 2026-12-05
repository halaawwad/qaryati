# Phase 10 checkpoint — UI and UX

## Implemented
- Dark mode (`js/theme.js`): explicit choice persisted in `localStorage['qaryati.theme']`, otherwise follows `prefers-color-scheme` live; accessible `aria-pressed` toggle; shared CSS variables for both themes, including badges, errors, maps and tables.
- Language (`js/i18n.js`): Arabic default; English persisted in `localStorage['qaryati.lang']`; `<html lang/dir>` switch (RTL/LTR). Enum labels and number formatting follow the language; English record fields are preferred where they exist (landmark names), with Arabic fallback. Interface strings are translated by exact match and a few patterns; containers holding stored records (titles, `dd`, `td`, descriptions) are skipped so user content is never translated.
- Responsive: scrollable nav on small screens, wrapping actions, 40px touch targets, no horizontal overflow at 360px (checked live), LTR fixes for toast, facts and English names, bidi-plaintext for Arabic records in English mode.

## English coverage
- Mechanisms: exact-match dictionary and patterns applied to interface text nodes and `placeholder`/`aria-label`/`title`/`alt`; `tr(ar, en)` for sentences with interpolated values; confirm dialogs, toasts and validation messages translated; document title per page ("… · Qaryati").
- Stored content is never translated: names, descriptions, history, governorate/village names inside `[data-user-content]`. English data fields are used where present (landmark `nameEn`, governorate `nameEn`). Enum values are not shown raw; they go through `L()`.
- Live check (English, 320px, 10 guest routes incl. Battir): no Arabic interface text left outside stored content.
- Limits: signed-in pages were checked by the static audit and mocked tests only, not live. Server error messages without a known code fall back to the server text. Switching English → Arabic reloads the page.

## Tests
`tests/ui-prefs.node.mjs`: 7 tests (incl. English coverage of recovery/validation/confirm strings and that stored labels stay untranslated).
