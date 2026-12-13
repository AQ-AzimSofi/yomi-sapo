# Even G2 glasses link

The reader sends the sentence it is reading to Even Realities G2 glasses, and the glasses send taps and swipes
back. The glasses app lives in AQ-AzimSofi/even-audiobook (`glasses/`); its `CLAUDE.md` covers building and
uploading it.

```
reader (useGlassesLink)  --hello / lines / keepalive-->  relay  --lines-->     glasses app
                         <--------- command ----------          <-hello / command / keepalive--
```

## Reader side

| File | What |
| --- | --- |
| `app/glasses-link/page.tsx` | Pairing page. "Use the yomi-sapo relay" fetches `/api/glasses-relay` (owner only); a `#relay=...&token=...` link from the PC relay's `/pair` page works too |
| `lib/glasses/glassesLink.ts` | Stored link (localStorage), socket URL, `linesAround` (furigana stripped) |
| `lib/glasses/glassesRelay.ts` | Reconnecting WebSocket client: hello on open, rising `seq` on every `lines`, keepalive every 15 s |
| `app/hooks/useGlassesLink.ts` | Sends lines for the unit being read (null when stopped) and passes glasses commands (`toggle`, `previousLine`, `nextLine`, `replayLine`) to `onCommand`; `app/read/page.tsx` maps them to play/pause, previous, next and replay |

In "both" content mode the glasses show the original sentence; only "sub" mode shows the rephrase.

## Relay (production)

- `sst.config.ts`: `GlassesRelay` (ApiGatewayWebSocket, domain `relay.yomi-sapo.click`, path `ws`),
  `GlassesRelayState` (Dynamo), one handler (`lib/glasses/relay/handler.handler`), deployed as a Lambda per route for `$connect`, `$disconnect` and `$default`.
- Token: SSM `yomi-sapo-<stage>-GLASSES_RELAY_TOKEN` (SecureString). `$connect` without it returns 401.
  The same token is baked into the glasses package, so rotating it means re-packing the glasses app.
- `lib/glasses/relay/`:
  - `relayCore.ts`: pure rules. The glasses follow the reader that last sent lines; commands go to that reader
    (or every reader if it is gone); a null from an idle tab waits until the followed reader goes; lines with a
    `seq` not above the last from the same socket are dropped (Lambdas can run one socket's frames concurrently).
  - `relayProcessor.ts`: load, apply, save with optimistic locking (5 tries), send, then close expired sockets
    (always, even if a send fails); a gone socket becomes a disconnect event.
  - `dynamoRelayStore.ts`, `apiGatewayDeliverer.ts`, `relayHandler.ts`, `handler.ts`: AWS adapters and entry point.

API Gateway closes every connection after 2 hours and never pings; a socket silent for 45 s is expired and
closed with DeleteConnection, and the client reconnects and says hello again.

Check the live relay: connect a reader and a glasses socket with the token and exchange `lines` and `command`
(a wrong token must get 401). A new custom domain can take a few minutes after deploy to answer correctly.

## Locked iPhone

- Recordings play straight through one `<audio>` (`lib/audio/narrationHandoff.ts`); TTS reuses one element.
- While paused, `lib/audio/silentHold.ts` loops silence on the same element, for up to 30 minutes (`MAX_SILENT_HOLD_MS` in `app/hooks/useAudioBook.ts`), so iOS does
  not freeze the page and a glasses tap can resume.
- Lock-screen and AirPods controls: `lib/audio/mediaSession.ts`, `app/hooks/useMediaSession.ts`.
