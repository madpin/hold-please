# Hold Please for Alexa

This private custom skill streams live rain from the Hold Please server. Its two-word invocation name is **hold please** in en-US, en-GB and pt-BR. Launch plays drizzle on leaves. Ask for a preset, or say “imagine rain on a quiet city street.” Free-text requests need the server's `OPENROUTER_API_KEY` and share the web app’s `LLM_MODELS`, rate limits and `LLM_FALLBACK_DAILY`. With no key, Alexa offers a preset. SearchQuery samples include a carrier phrase. [Amazon slot type reference](https://developer.amazon.com/en-US/docs/alexa/custom-skills/slot-type-reference.html#amazonsearchquery)

## Set up on your own Echo

1. Sign up at [Amazon Developer](https://developer.amazon.com/) with the **same Amazon account as the Echo**. Use a device language that matches a packaged locale.
2. In the Alexa Developer Console, choose **Create Skill → Custom → Provision your own → Start from scratch**. Name it Hold Please. Under **Interfaces**, enable **Audio Player**.
3. Add the three locales. For each, open **Interaction Model → JSON Editor**, paste its file from [interactionModels/custom](skill-package/interactionModels/custom), save and **Build Model**.
4. Under **Endpoint**, select **HTTPS**. Enter `https://hold-please.madpin.dev/alexa` for the default region. Choose the certificate option for a certificate signed by a trusted certificate authority. The manifest uses `Trusted`, category `STREAMING_SERVICE`, and the same endpoint for NA, EU and FE. [Manifest schema](https://developer.amazon.com/en-US/docs/alexa/smapi/skill-manifest.html)
5. Copy the skill ID. In your Dokploy application (or wherever the server runs), set `ALEXA_ENABLED=1`, `ALEXA_SKILL_ID=amzn1.ask.skill.…` (your full ID), and `PUBLIC_URL=https://hold-please.madpin.dev`. Keep the persistent app `SECRET` and redeploy.
6. In **Test**, select **Development**. In the Alexa Simulator, say “Alexa, open hold please” and inspect Skill I/O for the signed MP3 directive. The simulator shows directives. Use an Echo for playback. In the Alexa app, find **More → Skills & Games → Your Skills → Dev** and enable the skill if needed. On the Echo try “Alexa, ask hold please to play thunderstorm,” then pause and resume. Development testing on your account requires no public release. [Amazon device testing](https://developer.amazon.com/en-US/docs/alexa/test/test-your-skill-overview.html)

### ASK CLI v2 alternative

For a fresh development skill, replace steps 2–4 with these commands from the repository root. Choose the default profile and sign in with the Echo account. The first deployment creates a skill ID. Keep the local ASK state for subsequent deployments, then complete steps 5–6 with that ID. [Install and configure ASK CLI](https://developer.amazon.com/en-US/docs/alexa/smapi/quick-start-alexa-skills-kit-command-line-interface.html) · [Deploy command and targets](https://developer.amazon.com/en-US/docs/alexa/smapi/ask-cli-command-reference.html#deploy-command)

```sh
npm install -g ask-cli
ask configure
cd alexa
ask deploy --target skill-metadata --profile default
```

## Fireplace vocabulary (release step)

The interaction models already carry 22 extra `PRESET` slot values (17 fire presets and 5 mix presets, id = preset id with `/` replaced by `-`, e.g. `fire-wood-hearth`). They are generated from `apps/server/src/alexa/vocabulary.ts`: run `bun apps/server/src/alexa/interaction-model.ts`, then `bun run format`. A test fails when the committed files differ from the generator. No intents, samples or rain values change, so the new phrases ("play a fireplace", "play wood stove with rain", "play cozy campfire", "play gas fire", "play crackling log fire") reuse the existing `PlaySceneIntent` samples.

The skill is not republished by the code release. At release (F26b), after the stream route serves v2 scenes (F10) and the server runs with `ALEXA_ENABLED=1`:

1. Set `FIRE_ENABLED=1` and redeploy. The server now resolves the fire slot values; until the models are republished, nobody can say them, and rain behaves as before.
2. Republish the three models, one locale at a time (en-US, en-GB, pt-BR): paste the file into **Interaction Model → JSON Editor**, save, **Build Model**, or run `ask deploy --target skill-metadata`. Only the `PRESET` slot type changes.
3. Test in the simulator: “open hold please”, then “play a fireplace”; the response must carry a stream directive.

Republishing first is also safe: with `FIRE_ENABLED=0` a fire phrase gets the usual help prompt. With the flag on and F10 absent a fire stream URL would answer 404, so never enable the flag without F10. Launch, resume and next/previous still use rain presets; resuming a fire stream replays it from its token.

## Playback and certification

- AudioPlayer requires **Pause and Resume**. Required general custom-skill controls include **Stop, Cancel, Help and NavigateHome**. The models include Fallback and the recommended Next, Previous, StartOver, Repeat, LoopOn/Off and ShuffleOn/Off. Loop and shuffle explain the live-stream limitation. Certification exercises voice and hardware pause/resume, supported controls, graceful handling of other controls and audible volume. [Long-form audio](https://developer.amazon.com/en-US/docs/alexa/custom-skills/use-long-form-audio.html) · [Built-in intents](https://developer.amazon.com/en-US/docs/alexa/interaction-model-design/tips-for-using-built-in-intents-for-your-skill.html) · [Functional tests](https://developer.amazon.com/en-US/docs/alexa/custom-skills/functional-testing-for-a-custom-skill.html#audio-playback)
- Streams require public HTTPS on port 443 and a trusted certificate. Amazon lists MP3 and a 16–384 kbps range. Its long-form guide explicitly covers live streams. It does not specify supported MP3 sample rates, redirect behavior, or uninterrupted playback of endless chunked MP3 without Content-Length. Hold Please serves a direct 128 kbps, 48 kHz MP3. **Unverified on hardware:** 48 kHz acceptance (T17), and 30 minutes without a gap over two seconds (Q1). Record the Echo model, locale, duration and gaps during that test. [Stream requirements](https://developer.amazon.com/en-US/docs/alexa/custom-skills/use-long-form-audio.html) · [Amazon AudioPlayer bitrate guidance](https://developer.amazon.com/en-US/blogs/alexa/post/1c4299c8-3cdb-4497-9272-3db3d0ecba30/how-loud-is-too-loud-alexa-skill-audio-loudness-guid)
- The SSML reference lists 16, 22.05 and 24 kHz for short embedded MP3 clips. AudioPlayer has its own long-form specification. [SSML audio requirements](https://developer.amazon.com/en-US/docs/alexa/custom-skills/speech-synthesis-markup-language-ssml-reference.html#audio)
- Alexa reports playback position in milliseconds and accepts a starting offset. Hold Please always supplies zero to rejoin the current broadcast. Presets and generated scenes are saved by canonical hash. Resume resolves the token's scene ID and refreshes its last-seen date. Retention prunes scenes unseen for 365 days. NearlyFinished enqueues another stream with a new token and the previous token as a guard. Whether an endless stream produces that event is unverified. PlaybackFailed retries once for unknown, internal-device and internal-server errors. Other errors end the attempt. [AudioPlayer requests and directives](https://developer.amazon.com/en-US/docs/alexa/custom-skills/audioplayer-interface-reference.html)

## Troubleshooting

- **404** on POST indicates the flag is off. For **403**, inspect the log’s fixed reason. `application` identifies an ID mismatch, `signature` indicates a damaged signature or changed body, and `cert_url`, `cert_download`, `cert_leaf`, `cert_chain` or `certificate` indicate certificate URL, fetch, identity, trust or decoding failures. Check outbound access to Amazon S3. For **400**, check `headers`, `json`, `body`, `envelope` or `timestamp`. Keep the host clock synchronized within 150 seconds. [Manual request verification](https://developer.amazon.com/en-US/docs/alexa/custom-skills/host-a-custom-skill-as-a-web-service.html)
- The endpoint caps raw bodies at 16 KiB and returns a JSON 413. Bun enforces a separate 32 KiB transport ceiling before Hono and can return an empty 413 there. [Bun request body limit](https://bun.com/reference/bun/Serve/HostnamePortServeOptions/maxRequestBodySize)
- Cloudflare and the reverse proxy must pass signature headers, raw request bodies and signed query parameters intact. Exclude the endpoint and streams from interactive challenges and caching. An `at_capacity` response means the render or per-broadcast listener cap is full. Signed URLs share a 120/minute, 40-listener allowance across Amazon egress addresses. Unsigned URLs use ordinary IP limits.

## Google

Conversational Actions ended June 13, 2023. Google alternatives include tap-to-cast using Remote Playback and App Actions for a native Android app. This package implements Alexa only. [Google sunset](https://developers.google.com/assistant/ca-sunset) · [Remote Playback](https://developer.mozilla.org/en-US/docs/Web/API/Remote_Playback_API) · [Android App Actions](https://developers.google.com/assistant/app/overview)
