# Project TODO

## High priority

Privacy follow-up for player visibility, public last-seen precision and instance retirement. See the [privacy audit](docs/privacy-audit.md) for the current behavior and verification criteria.

- [x] Implement player-controlled leaderboard visibility through website account settings.
- [ ] Ensure administrators can hide player statistics upon a verified request, including requests from players without website accounts.
- [ ] Reduce public last-seen information to calendar days. Use UTC for all day boundaries and comparisons. Show **Today**, **Yesterday** or a localized older date without a time, and preserve unknown values.
  - Publish only the UTC date (`YYYY-MM-DD`). Remove exact last-seen timestamps and equivalent time values from all public APIs, profile and roster data, live feeds, serialized markup and other public payloads. Use day-level ordering with a tie-breaker that cannot reveal the original timestamps. Retain exact internal timestamps only for documented operational needs, with justified retention and restricted access.
  - Invalidate or replace affected caches, including any deployed shared caches and persisted client data, so older responses and reconnect or fallback paths cannot restore precise public values.
  - Add regression tests for UTC midnight, multiple viewer timezones, Today/Yesterday and older dates, unknown values and same-day ordering. Verify that raw HTTP and live payloads, page data, and stale-cache and reconnect paths expose only date-level last-seen data.
- [ ] Implement and verify instance-scoped data cleanup upon permanent server retirement.
- [ ] Ensure consistent removal or hiding of relevant records across SQLite, caches, APIs, and public leaderboards.
- [ ] Prevent backup restoration from unintentionally restoring previously deleted or hidden data.
- [ ] Verify the production Clerk sign-in boundary. Inspect startup requests and cookies before age declaration on fresh and returning browsers. Verify email and external-provider redirects, hosted account pages, invitations and recovery flows against the 16+ self-declaration requirement. Disable or route unsupported provider-hosted paths through the applicable eligibility controls where possible. Record what the account terms and applicable law require beyond self-declaration.
