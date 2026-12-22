# Crust AI Migration Notes

## Removal of Opening-Hours Lock & Schedule Feature (2026-12-08)

- **Behavior Change**: Crust AI now runs 24/7 with no opening-hours or closing-time lock check on chat, sign-in, or settings.
- **Database / Config Storage Compatibility**:
  - Legacy persisted config keys (`OPENING_HOURS`, `OPEN_TIME`, `CLOSE_TIME` in `.crust-bakery-config.json` or any external key-value/DB record) are **no longer read, validated, returned by API routes, or enforced** in application runtime code.
  - Existing stored keys/columns in persisted config files are intentionally left untouched on disk (preserved if already present when updating unrelated config fields) so no destructive schema/data drop occurs until explicitly approved.
- **Cleanup Safe When Ready**:
  - Once confirmed in production, legacy `OPENING_HOURS`, `OPEN_TIME`, and `CLOSE_TIME` keys can be safely pruned from `.crust-bakery-config.json` and backups.
