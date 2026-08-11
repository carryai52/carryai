# Sport data sources, licensing and storage policy

Last reviewed: 2026-08-08. This is an engineering gate, not legal advice. A
provider marked `needs-review` must not be promoted to a new production use
until the account plan and the intended storage/publication rights are checked.

| Name | Sport | URL | Data received | Authentication | Published limit | Storage allowed? | Commercial use allowed? | Terms URL | Status |
|---|---|---|---|---|---|---|---|---|---|
| API-Football | Football | [API-Football](https://www.api-football.com/) | fixture identity and completed results collected before kickoff | `x-apisports-key` | plan-dependent; official direct plans currently advertise 100–150,000 requests/day | Terms do not grant a separate publication licence; store only the minimum model snapshot while the operator confirms the subscribed use | applications/websites are contemplated, but raw-data resale is forbidden and downstream content rights remain the operator's responsibility | [Terms](https://www.api-football.com/terms), [pricing](https://www.api-football.com/pricing) | `needs-review` for stored/public output; existing calculation use only within the subscribed plan |
| TheSportsDB | Multiple team sports | [API docs](https://www.thesportsdb.com/documentation) | team identity, badges, recent completed results and result settlement | v1 key in URL; v2 header key on paid plans | free 30/min, premium 100/min, business 120/min | official API output may be copied/modified; do not scrape the website and preserve artwork/trademark notices | paid API may be used for apps/services; no API resale | [Terms](https://www.thesportsdb.com/docs_terms_of_use.php), [pricing](https://www.thesportsdb.com/docs_pricing.php) | `approved` only with a configured paid production credential; production fails closed instead of using public key `123` |
| Brave Search API | All, discovery only | [Search API](https://brave.com/search/api/) | search URLs, titles and excerpts used to find official/team/media facts | `X-Subscription-Token` | Search plan: 50 queries/s and metered requests | general Search terms allow only transient operational storage; persistent caching requires a plan/order granting storage rights | customer applications are permitted subject to the Search API terms; redistribution and model training are restricted | [Search API terms](https://api-dashboard.search.brave.com/terms-of-service) | `approved` for transient retrieval; persistent storage only when `BRAVE_SEARCH_ALLOW_STORAGE=true` reflects an actual storage entitlement |
| The Odds API | Schedule identity for all registered keys | [v4 docs](https://the-odds-api.com/liveapi/guides/v4/) | event id, participants, league key and start time from the no-odds events endpoint | `apiKey` query parameter | plan credits; `/events` is documented as zero-credit | only the minimal event identity needed by Carry is retained; raw market payloads are not requested or stored | commercial user-facing applications are allowed; raw data resale/redistribution is forbidden | [Terms](https://the-odds-api.com/terms-and-conditions.html) | `approved` for schedule/identity only; `not-for-production` as a prediction or calibration input |
| PandaScore | CS2, Dota 2, League of Legends, Valorant | [API docs](https://developers.pandascore.co/) | canonical team identity, upcoming team schedule and completed series | Bearer token | plan-dependent | store only bounded fixture/model snapshots permitted by the subscribed plan | subject to the account plan and PandaScore terms; no raw API resale | [Terms](https://pandascore.co/terms-and-conditions) | `approved` for configured account usage; series results feed the esports baseline, never bookmaker prices |
| Optional NFL preseason JSON | NFL preseason | operator-supplied HTTPS URL | additional QB/roster/coaching facts | provider-specific | provider-specific | only if the operator has written storage rights | only if the operator has commercial rights | provider-specific | `needs-review`; optional and never required for internal collection |
| Optional tennis player snapshot | Tennis | operator-supplied HTTPS URL | player/surface/serve/return metrics | provider-specific | provider-specific | only if expressly permitted | only if expressly permitted | provider-specific | `needs-review`; tennis remains hidden/fail-closed without an approved feed |

## Source boundary

Carry does not bypass access controls, scrape restricted pages or infer a numeric injury/QB/player impact with an LLM. Discovery flows through structured fact extraction, server validation, a sport-specific feature mapper and only then the statistical model. Conflicts remain unavailable until the reliability/recency rule resolves them.

## Database snapshots

The existing model store is extended rather than duplicated:

- `pre_match_features` stores the feature and source snapshot known before kickoff;
- `model_forecasts` stores raw and calibrated probabilities, calibration version, snapshot time, coverage and evidence ids;
- `forecast_snapshots` stores the immutable short-lived probability payload shared by all Vercel instances for one event/profile/data/model key;
- `match_results` stores the settled outcome;
- `model_metrics` stores sample size, Brier score, log loss, calibration error, accuracy and calibration buckets;
- `model_versions` records candidate/active model metadata.

Chronological train/validation/test windows are required. Random sports time-series splits and post-kickoff leakage are prohibited. A candidate is promoted only when holdout Brier or log loss improves without material calibration degradation.

## Production credential gate

`THESPORTSDB_API_KEY` is mandatory when `NODE_ENV=production`. The public v1
development key is accepted only in local development and tests. A missing or
invalid production credential raises `thesportsdb_production_credential_required`
before a provider request is constructed, so a deployment cannot silently run
commercial forecasts on the development key.
