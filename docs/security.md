# Server limits

| Resource | Limit |
| --- | --- |
| Request body | Bun caps requests at 32 KiB. Timeline and OAuth exchange accept 1 KiB, natural language and custom connection 4 KiB, scene save and Alexa 16 KiB. Route readers count streamed bytes and return JSON 413. Bun can reject a request before dispatch at its transport cap. That native response bypasses application headers and JSON formatting. |
| Request target and headers | Bun parses both before dispatch. The Bun 1.4.2 CLI documents a default HTTP header limit of 16,384 bytes. The application sets no independent URL length limit. |
| Idle connections | 255 s globally, 190 s for natural-language requests. Active streams write every 100 ms. An idle timeout alone gives a slow client more time whenever it makes progress. |
| Stream admission | 10 connections/minute and 4 simultaneous listeners per client. Signed Alexa streams share 120 connections/minute and 40 simultaneous listeners. A client can start two alternate-seed broadcasts per 10 minutes. |
| Broadcasts and queues | Defaults of 2 renders and 50 listeners per broadcast. About 8 s of queued audio triggers subscriber eviction. Empty broadcasts stop after 30 s. The per-client listener map drops its entry on last release and is bounded by the total listener slots. |
| Rate and timeline caches | 50,000 buckets per limiter with LRU eviction and minute pruning. Timeline LRU defaults to 256 entries and 5 MiB. |

## Shutdown

SIGTERM and SIGINT stop admission and finish active audio responses. The process waits for outstanding requests, closes SQLite and exits 0. A second signal during drain or the eight-second deadline forces exit 1. Keep Dokploy’s `stopGracePeriodSwarm` unset (Docker default 10 s) or set it explicitly to 10 s. The container runs Bun directly as PID 1.

## Dependency audit

External direct dependencies are pinned exactly. The lockfile uses registry-relative package entries. CI checks the public npm advisory database for high and critical findings in a separate advisory job. A failed advisory lookup leaves the vulnerability status unknown.
