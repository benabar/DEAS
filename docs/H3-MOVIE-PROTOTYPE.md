# Movie Maker REF2VA compiler feasibility

## Movie Maker integration

For a regular H3 REF2VA film, use **Idea and media → Character identities** to create the cast. Set an owner on each character's portrait and voice tiles, and select the owner for each identity RefMod using the local library. Leave sets and props unowned. Use **Make the plan**. The planner still writes the outline, actions, transitions and dialogue, and chooses when each cast member appears. Movie Maker resolves those choices against the tiles before sending the brief to native Prompt Forge. Forge writes the Director's camera, visual and sound directions under the same bindings.

- **Subject** numbers follow the project's cast order. **Picture**, **Video**, **Audio** and **RefMod** numbers are local to the take and refer to ordered inputs. **S1** is the first speaker, even if they are **Subject 2**. A silent character needs a visual association. An on-screen line also needs an owned standalone voice. An explicit voice-over may omit those associations.
- A validated scene stores the approved Forge text and the signature of its effective bindings. **Final Director prompt** shows that text. **Prepare in Generate** uses the saved approval and never invokes the writer for a cast-bound scene. Native Prepare and Dispatch check the live RefMod member list, in order, and refuse a changed selection before the generation POST.
- When Forge fails or its prompt violates the scene's bindings, the scene keeps the plan and an explanation. Other approved scenes stay available. Correct the tiles or review the scene, then use its **Prompt Forge** action to retry just that scene. A temporary service failure can be retried explicitly after the service recovers. Scenes reopened from a previous version may need individual Forge validation before Studio accepts them.
- Use the planner's continuity review and the preview to assess visual gags, time of day, prop handoffs and the ending. The binding validator checks aliases, spoken words, their speakers, internal shot markers and cut times. Timeline cuts and dissolves are still assembly settings.

### Manually authored structured dialogue

The port is based on official DEAS tag `v0.4.37` at `c94dc4032086cfed5648cdfd231e9d3f49d26699`. The deterministic REF2VA compiler runs in Movie Maker using saved projects, reference tiles, scene inputs, the timeline and Generate. The browser fixture remains available for isolated compiler experiments. The earlier Agent API regression still covers its own queue path.

1. In **Idea and media**, add a permanent identity for each character. Open each relevant reference tile and select its character. Use picture references or visual RefMods for appearance and standalone audio references for voice. Use **Read library** again if a bundle changed.
2. Open a scene in the timeline and enable **Structured dialogue**. A scene can hold several shots in one generated clip. Set the start of each later shot in seconds, write its action, and select any additional characters visible there. Assign each spoken line to the shot where it is heard. Cuts start at zero, increase in playback order, and must fit within the generated duration. Times are kept to millisecond precision.
3. Each on-screen character needs an identity and an owned visual reference. Each on-screen speaker also needs one owned voice reference in this scene. Select **Voice-over** for dialogue delivered off screen. A voice-over can use a named identity and its voice reference, or use the narrator voice without external bindings. Lock a line to protect its shot, speaker, words, language and delivery. You can move locked lines up or down within the shot.
4. Expand **Final Director prompt** to inspect the effective prompt and any blocking diagnostic. **Make this shot** or **Make the movie** uses that compiled take. The existing seamless chain supplies the shared media order and its pinned previous clip to the continuation. Each structured step compiles its own shots and chooses its own RefMod rows. Select individual scenes to review their prompts.

The version-1 movie format accepts the new fields as optional. Projects without a permanent cast and models outside the cast-bound H3 film flow keep their existing generation path. When converting a timed Director scene, Movie Maker reads recognized shot headers and their timestamps. It transfers known spoken words from quoted or tagged prompt text into their matching dialogue rows once. Tagged dialogue absent from the existing rows can be imported if its subject resolves to a permanent identity. Ambiguous speech or a missing cut time stops conversion and retains the scene for review. In legacy prompts that repeat a line in prose and in the dialogue list, review the migrated action before running. The planner and Prompt Forge preserve structured scenes and legacy scenes with a locked line. If a proposed plan would reorder authored scenes, Movie Maker requires the order to be set in the timeline.

Generate compares the compiled prompt, continuation action, ordered media and trims, and RefMods with the effective hand-off. After upload, Rust validates the approved payload against the intent and immutable Director graph and checks the selected bundle member kinds and counts against the live library. Immediately before dispatch, Rust re-reads the live library and compares each selected bundle’s ordered `kinds` array with the approved array. It also checks the dispatch graph. The approval is scoped to the prompt and effective bindings. It does not record asset content hashes, model weights, or the full sampling preset. Blocking diagnostics are surfaced in the editor and operational validation failures go to shared Logs without the full prompt or asset paths.

The structured profile supports H3 REF2VA with image and silent video guidance, standalone voice references, and associated RefMods with native image and video entries. A character's RefMods are sent only on steps where the character is on screen. DaSiWa 0.5.95 exposes one `video` member for a format-4 identity RefMod encoded from a photo stack. The Director expands its alias to one video label. A mixed visual bundle contributes one label per member in its native image or video lane and in its reported order. DEAS counts those members together with ordinary references against its existing structured budget of nine images, three videos, three audio files and twelve total references. The 2–15 second trim limits and 15 second audio and video totals apply to ordinary media files. Pre-encoded members have no file trim and DEAS applies no RefMod token ceiling. Use a separate, associated voice file for dialogue. RefMods that contain audio or unknown kinds are refused.

Shared files in a seamless chain need matching trims. H3 frame conditioning, synchronized video audio, song-reference scenes and LTX do not use this profile. Free prose still needs editorial review. The live comparison verifies the kinds and order advertised by the library. It does not fingerprint the file contents or inspect model conditioning inside the installed Director.

## Original feasibility audit

| Area | Finding | Production disposition |
| --- | --- | --- |
| [Movie manifest](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src/lib/movieManifest.ts) | Versioned scene items, revisions, media roles and scene input lists already exist. Dialogue carries speaker text, and scene inputs carry media paths and RefMod names. The [native store](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src-tauri/src/movie_store.rs) validates on save and reopen and writes through a flushed temporary file. The manifest does not link each dialogue speaker to a stable, typed cast identity and owned assets. | Extend the existing manifest and Rust movie store with a versioned cast/location and scene binding extension. Keep legacy manifest reads and the current generation path for older movies. Require explicit bindings before enabling deterministic mode for a legacy scene. |
| [Movie Forge](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src/lib/movieForge.ts) | The brief serializes dialogue and describes numbered references. Forge returns text and warnings. The fingerprint tracks what Forge saw, but cannot certify speaker/asset ownership or verbatim dialogue. | Retain LLM configuration, cancellation and narrative suggestions. Use closed, typed proposals with permanent IDs for deterministic scenes. Make technical reference selection a trusted editor operation. |
| [Movie segments](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src/lib/movieSegments.ts) | `shotPrompt` can trim forged text, apply `withRefmodTags` and add a copied-song instruction. Seamless chains merge references across scenes. These are valid legacy behaviors, but a scene-level approval before those transformations cannot identify the outgoing payload. | Use the approved native compile result for deterministic discrete takes. For a future seamless chain, prepare the complete chain and approve its effective reference ordering and prompt after continuity composition. |
| [References panel](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src/features/studio/ReferencesPanel.tsx) | Roles and character labels are editor metadata. Timeline slot indices are lane-specific. The engine numbers images, videos and audio independently. Sound paired with video can take an audio number before standalone tracks. | Keep media selection, tile previews and uploads. Derive wire order from one authoritative binding list. Never key dialogue or cast ownership on a tile position. |
| [Agent API](https://github.com/darksidewalker/DEAS/blob/v0.4.37/docs/AGENT-API.md) and [fill plane](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src-tauri/src/agent_api/fill_plane.rs) | The REF2VA queue shape accepts `positivePrompt`, arrays `images`, `videos`, `audio` and top-level `refmods`. It builds the Director media rows by lane and accepts trims on audio/video objects. Models, VAE, sampling and output settings are needed for a real request. Section 5.3 documents the separate H3 join operation. | Keep native model discovery, preflight, queue, job ownership, cancellation and assembly. Use the same input/graph contract for the approval preview. |
| [Native video graph](https://github.com/darksidewalker/DEAS/blob/v0.4.37/src-tauri/src/jobs_video.rs) | The Director graph takes its `prompt` from `positivePrompt`, with empty builder state and a timeline containing ordered media and RefMods. The native validator caps explicit audio and video trim totals separately at 15 seconds. | Capture native graph inputs before dispatch. Include the model, settings and asset revisions in the approval, and check them again at execution. |
| [DaSiWa Forge](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/nodes/h3_forge.py), [prompting](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/nodes/h3_prompting.py) and [tests](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/tests/test_h3_forge.py) | Forge parses an LLM draft, can repair cut timestamps and returns mechanical warnings. `check_prompt` checks cut order, duration and length. `media_citation_warnings` checks numbered citation existence. Existing tests cover mixed media labels, group instructions and time/citation cases. Forge Easy already assigns some visual subjects deterministically. These mechanisms do not certify dialogue ownership. | Keep the Forge checks as advisory. Block invalid owned asset bindings and dialogue before submission. |
| [DaSiWa REF2VA syntax](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/data/h3_syntax_notes/ref2va.md), [Director](https://github.com/darksidewalker/ComfyUI-DaSiWa-Nodes/blob/4fb1575bf16da2c6e971d4da3a5d92c43c0c158c/nodes/nodes_minimax_h3_director.py) and [Comfy native guide](https://github.com/Comfy-Org/docs/blob/main/tutorials/video/minimax/minimax-h3-native.mdx#prompting-tips-2) | The six sections apply to REF2VA. A Subject is a semantic identity, a Picture is a visual input, and a voice reference can be paired to a Subject and speech ID for timbre guidance. The Director expands `<RefMod N>` aliases to per-kind labels after the timeline media. A bundle can contain multiple latent entries. | Validate actual bundle contents before approval. An approved Director input and the resolved conditioning prompt are different inspection points. Compare the exact input at dispatch, then inspect the Director's resolved labels against the approved bindings. |
| CGlide and any separate Prompt Check tool | No CGlide installation, source, docs or separate Prompt Check artifact were found in the accessible workspace and download folders. DaSiWa's source-level `check_prompt` was inspectable. | Keep CGlide integration open until its documentation and installed version can be inspected. |

The DEAS branch remains under GPL-3.0-or-later. DaSiWa publishes GPLv3 license terms. The prototype reuses local DEAS helpers and uses original fixture text. The upstream references above document the observed contracts.

## Offline prototype

The prototype uses a versioned JSON project containing characters, places, owned assets, scene cast, outfits, expressions, placement, shots, lines and field locks. It saves to a dedicated browser-local key. Filenames, trims and RefMod kinds are fixture catalog metadata. The preview has no application credentials or backend transport. The visible capture omits real model, VAE, output and sampling settings.

- The planner can propose narrowly scoped scene edits, including shot descriptions, visible cast IDs and structured lines. Media handles, technical numbers and eligibility remain under the user's control. Unknown fields or a different scene ID fail before applying an edit. Approved dialogue is emitted by the compiler using the stored words. Each line is emitted once, and duplicate IDs or repeated normalized words for the same speaker fail the take. Camera and outfit edits do not change story data or dialogue.
- The compiler walks the active cast and place only, resolves asset ownership and orders each media lane. It allocates Subject numbers by scene cast order, media labels by lane order and speech IDs by first spoken line. Direct attempts to swap an owned asset fail even at the trusted-editor boundary. Absent IDs and literal names of absent catalog characters in narrative descriptions are blocked. Semantic review of free prose, aliases and fictional additions remains an editorial task.
- The bounded REF2VA profile accepts at most one standalone voice per speaking character, silent 24 fps video motion references and image-only single-entry RefMods. It checks the H3 frame grid, cut times, timeline counts, conservative expanded RefMod budgets, clip trims and aggregate audio/video seconds. The 7,000-character cap is a conservative family setting. Dialogue uses on-screen speakers, scene-wide first-appearance speech IDs and one line per speech event.
- Edits validate a candidate project before applying it. Locks identify fields by stable paths and block replacement of locked child values. Approval captures the serialized compile result. Mock capture refuses a stale or cross-scene approval and emits the same prompt and ordered reference fields. A reopen validates the saved schema and restores the approval only if it still matches the current scene.

The offline fixture compiler runs in a browser without the native runtime. It shares prompt formatting with the Movie Maker compiler. Its project model and approval simulator stay isolated from the saved Movie Maker format and job path.

### Run locally

From the branch worktree with the existing DEAS dependencies available, run `npm run dev` and use the Vite route `/tools/h3-movie-prototype/`. The two scenes share Mara. The café also uses Théo and Inès, and the platform excludes both. In the café, open **Simulation cases** and try the three swaps, a missing asset, a duplicate line and reversing speech order. On the platform, try **Absent character**. Approve, capture, edit the camera, lock it, save, reload and reopen to see approval and lock recovery. Browser data is isolated by its preview origin.

Run the compiler regression cases with:

```sh
node --experimental-strip-types --test tests/h3MoviePrototype.test.ts
```

Run the browser fixture check while Vite is serving the route, using an installed Playwright and Chromium:

```sh
python tools/h3-movie-prototype/verify_preview.py --url http://127.0.0.1:1420/tools/h3-movie-prototype/
```

Pass `--chromium` to select an installed Chromium binary and `--screenshot` to record the initial board.

## Movie Maker to Director regression

The React integration renders Movie Maker and Generate and authors locked dialogue for Ben, Elena, Ben with Elena, and the trio with Testa. The last take continues the preceding take and contains an internal cut at 1.375 seconds. Each identity bundle advertises one `video` member. The test compares four previews with their prepared intents and checks identities, voice mapping, media ordering, active character RefMods and the pinned continuation. The Rust test feeds the captured intents into the native prepare and submit path against a loopback ComfyUI stand-in. It compares UTF-8 prompt bytes at the actual `POST /prompt`, verifies the Director graph and rejects changed dialogue, references, continuation text, or bundle members. A separate refusal test changes the reported kinds at preparation or changes their order or number between library reads and verifies the absence of a prompt POST. A common fixture file exercises identical TypeScript and Rust budget cases for image, video and mixed visual members. The standalone Rust test supplies a fixture when run without the capture.

```sh
export DEAS_MOVIE_DIRECTOR_UI_CAPTURE="$(pwd)/movie-ui-director-intents.json"
npx vitest run src/features/studio/Workbench.wizard.test.tsx \
  -t 'Movie Maker approves authored dialogue'
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib \
  movie_director_accepts_unchanged_approved_intents_and_refuses_tampering -- --nocapture
```

The `MOVIE_UI_DIRECTOR_CAPTURE` lines show the requests sent to the loopback stand-in. No provider or paid API is needed.

## Agent API request verification

The frontend regression keeps [the checked-in cases](../tests/fixtures/h3_movie_director_cases.json) equal to the current compiler's approved and captured values. Four cases cover the café with a trimmed motion clip, reversed dialogue while the file bindings stay fixed, reversed cast with the newly numbered image/voice/RefMod selections, and the platform without the other characters or any RefMod. The compiler omits unused `refmods` before approval because DEAS v0.4.37 requires at least one entry when the field is present.

The native regression adds an explicit synthetic model/VAE envelope, passes those exact approved REF2VA fields to the stock queue handler, rebuilds the flat intent from the durable queue row, then prepares and confirms the job in the stock `Jobs` path. Its local stand-in answers `object_info` and captures the actual HTTP `POST /prompt`. The assertions compare the Director prompt as UTF-8 bytes and compare every ordered media row, file, lane slot, clip trim, RefMod slot, name, strength and description. The Director wire shape adds item IDs and enabled flags and represents trims as seconds. The check also covers mode, frame rate, duration, empty builder state and absence of prompt blocks. It checks that prepare and unconfirmed submit produce zero POSTs and that the confirmed plan cannot submit twice.

The fixture uses the real queue handler with synthetic library entries. HTTP auth, cycle scheduling, real media and models, and DaSiWa execution are outside this seam. The transport test exercises the graph received at the backend boundary. It cannot certify alias expansion or conditioning inside the Director.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib \
  movie_h3_approval_reaches_the_director_prompt_post -- --nocapture
```

The `MOVIE_H3_DIRECTOR_CAPTURE` lines contain the Director requests captured from the four synthetic cases.

## Initial port verification

- The core suite passed 424 tests, including eight prototype tests. Five targeted Vitest files passed 110 tests covering Movie Maker, Movie Forge, the run path and stale results.
- The standalone Chromium fixture passed its approval, edits, locks, save/reopen and narrow viewport checks. The production web build passed. The pinned Playwright 1.64.1 layout gate ran with the installed Chromium 156 and passed 605 checks across 12 tabs, including the negative control.
- The directed request test passed for all four cases. The native regression filters passed 73 Agent API intent tests, 104 video recipe tests and 23 native H3 tests. The 11 separately marked ignored video tests were skipped.
- Evidence captures the request over loopback. Native desktop playback, the installed Director's resolution of references and real rendering remain unverified.

## Acceptance gates for the existing H3 runtime

See the [Windows build and isolated engine procedure](H3-MOVIE-WINDOWS.md) for the commands and the guest acceptance checklist.

1. Inspect the installed DEAS, ComfyUI and DaSiWa revisions, select an existing REF2VA model and listed VAEs, then probe authorized local assets and actual RefMod contents. Validate duration, frame rate, streams, trims and stable asset identities at the native boundary. Confirm read access to CGlide and any separate Prompt Check.
2. Repeat the comparison with an authorized real ComfyUI/DaSiWa installation. Inspect the resolved labels and conditioning, including alias expansion and the missing/corrupt-bundle failure path. Check Unicode dialogue and no silent model, trim or file substitutions.
3. Render the two takes locally, listen for voice-to-speaker, dialogue fidelity and intelligibility, and look for cast identity, absence of the waitress on the platform, wardrobe changes, camera timing and continuity. Check assembly and audio sync using the existing DEAS paths. Record Linux and Windows desktop runtime evidence independently.
