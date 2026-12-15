# Third-party notices and dependency licence audit

Audited with `npm run licences` on 2026-12-15 against the installed tree (208 packages). Result: MIT 167, Apache-2.0 15, ISC 9, BSD 7, BlueOak-1.0.0 2, MPL-2.0 2 (+1 dual), 0BSD 1, CC-BY-4.0 1, others permissive.

## Runtime dependencies (shipped to users)
| Package | Licence | Use |
|---|---|---|
| react, react-dom | MIT | UI |
| react-router-dom | MIT | Routing |
| @supabase/supabase-js | MIT | Auth and database client |
| decimal.js | MIT | Decimal-safe money arithmetic |
| jspdf | MIT | PDF generation (bundles dompurify, html2canvas, canvg and similar; dompurify is MPL-2.0 OR Apache-2.0) |
| jspdf-autotable | MIT | PDF tables |

## Build/dev-only
vite, @vitejs/plugin-react, typescript (Apache-2.0), vitest, eslint and plugins: MIT/Apache-2.0/BSD. `lightningcss` (MPL-2.0) and `caniuse-lite` (CC-BY-4.0) are build tooling and are not shipped.

## To review before commercial distribution
- MPL-2.0 is file-level copyleft; unmodified use is fine, but confirm with counsel.
- CC-BY-4.0 (caniuse-lite) requires attribution if redistributed; it is not in the shipped bundle.
- Confirm jsPDF's transitive licences in the *built* bundle (`dist/`) after any dependency upgrade.
- This is an engineering audit, not legal clearance.
