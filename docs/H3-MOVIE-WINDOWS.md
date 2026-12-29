# Windows acceptance for the H3 Movie Maker prototype

This is a test procedure for branch `prototype/h3-movie-v0.4.37`. A Windows build was reported successful at the preceding review revision. A Windows build of the automatic cast-bound flow and execution against the installed engine require this procedure. The Movie Maker interface regression, prototype browser route and native loopback tests work independently of the installed engine. The real-engine phase uses a private snapshot of an existing DEAS-managed engine.

## Build and run the offline regression

Use a disposable Windows VM or a dedicated Windows test host. Use an x64 Developer PowerShell for an x64 build, with Node.js 22 LTS, the MSVC Rust toolchain, Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK, and the WebView2 Evergreen Runtime. For native ARM64, use ARM64 MSVC and the SDK, the `aarch64-pc-windows-msvc` Rust target and LLVM/Clang. See [getting started](GETTING-STARTED.md#before-you-start) and [Windows build details](DEVELOPMENT.md#local-windows-executable).

Clone into a new guest directory using the fork URL. Record the resulting commit in the test report. Run these commands from that clone in PowerShell, checking success after each command:

```powershell
git clone --branch prototype/h3-movie-v0.4.37 --single-branch '<fork Git URL>' DEAS-H3-review
Set-Location DEAS-H3-review
git rev-parse HEAD
node --version
rustc -vV
npm.cmd ci --offline
$env:CARGO_NET_OFFLINE = 'true'
npm.cmd run test:core
node .\node_modules\vitest\vitest.mjs run src/lib/movieForge.test.ts src/features/wizards/MovieMaker.test.tsx src/features/wizards/MoviePanel.test.tsx src/features/wizards/MovieStale.test.tsx src/AppMovieRun.test.tsx
.\build-windows.cmd --arch x64
cargo test --manifest-path src-tauri\Cargo.toml --locked --lib movie_h3_approval_reaches_the_director_prompt_post -- --nocapture
$env:DEAS_MOVIE_DIRECTOR_UI_CAPTURE = Join-Path (Get-Location) 'movie-v4-ui-intents.json'
$env:DEAS_MOVIE_V4_CAPTURE = $env:DEAS_MOVIE_DIRECTOR_UI_CAPTURE
node .\node_modules\vitest\vitest.mjs run src/features/studio/Workbench.wizard.test.tsx -t 'Make the plan writes, saves, retries'
cargo test --manifest-path src-tauri\Cargo.toml --locked --offline --lib movie_director_ -- --nocapture
Remove-Item Env:DEAS_MOVIE_V4_CAPTURE
Remove-Item Env:DEAS_MOVIE_DIRECTOR_UI_CAPTURE
```

On native ARM64, select `--arch arm64` instead. For this test use the plain build command without packaging flags. The x64 executable lands in `artifacts\deas-windows-x86_64.exe`, and the ARM64 executable lands in `artifacts\deas-windows-arm64.exe`. The Agent API regression captures four loopback Director requests and checks refused and duplicate submissions. The V4 regression uses the real Movie Maker button and captures twelve approved intents. Native tests send the planner and Forge fixtures to loopback, reopen partial and completed project files, and capture all twelve Director POSTs without loading a model. Use an already-cached toolchain and dependencies. A cache miss stops this offline procedure.

For the tile preview, run `npm.cmd run dev` in the same checkout and browse to `/tools/h3-movie-prototype/` on the printed local Vite origin. This route runs in the browser. The release executable contains the stock DEAS interface and Agent API, which are the entry points for the real-engine phase.

## Use the isolated test mode from the same executable

This mode opens the stock Movie Maker and Studio in a new per-launch profile. It is an inspection and preparation mode. Rendering, queue reads and mutations, backend lifecycle, Agent API, downloads, provider authentication and external model calls are disabled at the native boundary. Launching the executable without the flag retains normal startup. Use the already built executable and existing local files.

Run this example in PowerShell. Select a saved version-1 movie JSON file, its media directories and the exact installed MiniMax H3 model name advertised by an already running **test** backend. A project with references on several drives can repeat `--test-media-root`. Leave `--test-backend` and `--test-model` out for an entirely offline project inspection.

```powershell
$exe = (Resolve-Path .\artifacts\deas-windows-x86_64.exe).Path
$original = (Resolve-Path '<saved Outline V4 movie JSON>').Path
$media = (Resolve-Path '<directory containing the project media>').Path
$copyDir = Join-Path $env:TEMP ('deas-outline-audit-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $copyDir | Out-Null
$copy = Join-Path $copyDir 'outline-v4.movie.json'
$before = (Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash
Copy-Item -LiteralPath $original -Destination $copy
$testArgs = @(
  '--isolated-test', '--test-project', ('"{0}"' -f $copy),
  '--test-media-root', ('"{0}"' -f $media),
  '--test-backend', 'http://127.0.0.1:8791',
  '--test-model', '"<exact H3 model name>"'
)
Start-Process -FilePath $exe -ArgumentList $testArgs -Wait
if ((Get-FileHash -LiteralPath $original -Algorithm SHA256).Hash -ne $before) {
  throw 'The original project changed.'
}
```

1. Check the **ISOLATED TEST MODE** banner and expand **WebView profile**. On a standard Windows installation the banner shows the exact roots. Tauri data is under `%APPDATA%\com.dasiwa.deas.isolated-test.<session>`, and WebView2 uses `%LOCALAPPDATA%\com.dasiwa.deas.isolated-test.<session>\webview`. The app creates both session roots afresh and refuses WebView2 environment overrides or policy keys that could override the data directory. Each launch starts with empty preferences. To resume in another launch, explicitly import the previous test copy.
2. In Movie Maker, open **Saved movies** and select the imported copy. Its ID begins with `test-`, and its autosaves go to the session's localStorage. **Save** writes under the banner's data path in `movies\<test-id>.movie.json`. References are read from their original selected media directories. The project is the only file copied by the test mode. No model or engine files are copied. The banner's data path holds `deas-log.jsonl`, `media-index.sqlite3` and any `recent-generation-history.json` written by the test session. Credentials and downloads are unavailable in this mode.
3. Check **Character identities → Read library**. The selected endpoint is used only for ComfyUI model inventory (`GET /object_info`) and live DaSiWa RefMod metadata (`GET /dasiwa/refmods`). For an already approved scene, click **Prepare in Generate**. Movie Maker refreshes its live identity metadata before Studio accepts the saved approval. Review the prepared prompt and the ordered references. The **Run** button is disabled. Compare the original hash again and confirm that the selected backend's queue has no new job through its own operator console.
4. For a Forge test with zero provider calls, add `--test-replay "<recorded Forge responses JSON>"`. The V4 regression's `.authors.json` is an example of the format. The replay matches the brief, duration and reference list against each recorded request, then passes the captured response through normal Movie Maker validation. Replays cannot make a missing or changed scene approve. Visual attachment upload is disabled. A stock DaSiWa backend offers no proof that Forge has separate provider configuration, model-memory lifecycle and queue ownership. Live Forge therefore reports a blocking diagnostic in this mode, even on a non-default loopback port. The local replay and live RefMod inventory can be verified independently. For a new film with actual native LLM calls, use the [live authoring test in a disposable Linux guest](H3-MOVIE-LIVE-TEST.md).
5. Exercise the negative cases in a separate launch. A profile path under the official `com.dasiwa.deas` or a linked file must fail at startup. A source excluded from the selected media directories must fail before import. Select no endpoint and verify no automatic connection. For the WebView2 override negative case, set `WEBVIEW2_USER_DATA_FOLDER` in the launch shell to a scratch directory. The isolated executable must exit with its override diagnostic before starting a webview. Restore the shell variable after the check. The app always rejects generation, cancellation and queue operations in test mode.

## Run H3 against an isolated copy of the existing engine

1. Take a private snapshot or VM clone of a completed, compatible DEAS-managed environment and its Windows profile. Use a disposable guest or a dedicated test host with compatible GPU access. Keep the environment and Python drive paths intact **inside the guest** where they are referenced by absolute paths. Map guest input and output to guest-owned copies. Use guest-local model files or a read-only model copy. Keep the production profile, disk shares, working queue, media, model index and remote control services disconnected from the guest. Keep the guest offline for the engine phase. Verify these boundaries before launching the raw executable, since DEAS can restore its last environment and auto-start the owned backend.
2. Launch the raw executable inside the guest, then use **Backend → Use existing environment** for the guest's completed snapshot if it was not restored. Verify **Environment folder**, checked versions of DEAS, ComfyUI and DaSiWa, and the guest's model, input and output roots. If DEAS reports an update, ownership conflict, missing path or unavailable GPU, stop the acceptance run and record the reason. Start only the guest-owned engine and wait for **Backend → Started**. Verify that Agent API is bound to the guest loopback and that the guest has no external engine/LLM lifecycle commands enabled. See [Backend](BACKEND.md) for owned startup and environment reopening.
### Original saved V4 project, with no paid calls

1. In the isolated, offline guest, copy the saved V4 project. Open the copy in **Dark Wizards → Movie Maker**. Confirm twelve scenes, 90 planned seconds, thirteen media tiles and the final one-second dissolve. Read the local RefMod library. Each photo-stack identity bundle should appear as one `video` member.
2. Select scenes 1, 6, 9, 11 and 12. Verify the scenery and owned tiles, dialogue/speaker order, character RefMods and the closing action. Scene 1 should have no identity bundle. In scene 6, B is **Subject 2** and **S1**. B must have no bundle in scenes 9 and 11. Scene 12 uses B's voice only if the plan contains B's dialogue.
3. For an original save from the previous build, **Prepare in Generate** should refuse a scene with no current approval. It makes no Forge call. To validate a scene with its real local files, explicitly use the scene's **Prompt Forge** action with an already installed local writer while the guest remains offline. A valid scene then opens in Studio with the same full prompt, ordered media and trims. Save and reopen the copy and repeat Prepare on it. If the local writer is unavailable or refuses the format, record the diagnostic and stop there. Leave Studio's **Run** button untouched for this protocol.

### Movie Maker interface

After starting the isolated engine, open **Dark Wizards → Movie Maker** and create a guest-only film with two REF2VA scenes. Follow the [Movie Maker integration workflow](H3-MOVIE-PROTOTYPE.md#movie-maker-integration). Use authorized local picture and voice files, bind them to the identities and place them in both scenes. Lock the lines, add an internal cut in the second scene and move one line to its later shot before locking it. Mark any narrator line **Voice-over**. Set the scene transition to **Seamless**. Include a photo-stack identity RefMod reported as one video member, and confirm another character’s bundle is omitted where they are absent. Compare the library kinds at preparation and dispatch. A mixed visual bundle can be checked in a separate take. Save and reopen the film, then expand **Final Director prompt** in both scenes and retain those texts. Make the first shot and check both steps, including the pinned source of the continuation. Compare the submitted Director nodes in guest ComfyUI history with both previews and the ordered files, trims and RefMods. Inspect the render for voice association, line order and fidelity, character identity and the seamless join. Repeat with a **Cut** between scenes to inspect separate takes. Record request and render outcomes independently.

### Optional Agent API acceptance

1. In the guest's Agent API panel, inspect the port and key locally. Read `GET /v1/health`, `GET /v1/models`, `GET /v1/families`, `GET /v1/queue` and `GET /v1/cycle`. Require an idle cycle and no queued or running work. Select a listed MiniMax H3 REF2VA checkpoint, a compatible audio VAE and supported dials. Save the original guest versions and settings as test evidence. Follow the [REF2VA row contract](AGENT-API.md#37-ref2va--video-from-references-with-the-trim-law-vid-h3) for the model envelope.
2. Use the approved case fixture as an ordering blueprint. Upload only authorized test media to the guest and use the exact returned placement names. Match each picture, voice, video and RefMod to its intended owner before approval. Map fixture RefMod names to the guest's listed bundles, verify their contents and use bare names. Keep the array order and trims, adapting them before approval if the real clip durations require it. Store the complete reviewed JSON body locally as `approved-ref2va.json`. Include the chosen model handle or explicit checkpoint/component slots, `h3.audioVae`, the shifts, a unique output prefix, a valid frame count and the approved dials. Omit unused `refmods`. Retain the body and its digest as the acceptance baseline. The [upload contract](AGENT-API.md#uploads-all) explains returned placement names.
3. Submit the approved file once to the guest's queue using the saved UTF-8 bytes. Confirm the returned row before explicitly starting the isolated batch. The following PowerShell session keeps the API key in memory and rejects redirects. The numbered phases keep queueing and execution separate.

```powershell
$port = [int](Read-Host 'Guest Agent API port')
$api = "http://127.0.0.1:$port"
$secret = Read-Host 'Guest Agent API key' -AsSecureString
$header = @{ 'x-api-key' = [pscredential]::new('guest', $secret).GetNetworkCredential().Password }
$local = @{ Headers = $header; MaximumRedirection = 0; ErrorAction = 'Stop' }
$file = (Resolve-Path .\approved-ref2va.json).Path
Get-FileHash -Algorithm SHA256 $file
Invoke-RestMethod @local -Uri "$api/v1/health"
Invoke-RestMethod @local -Uri "$api/v1/cycle"
(Invoke-RestMethod @local -Uri "$api/v1/queue").rows |
  Where-Object { $_.status -in 'queued','running','draining' }
```

After reviewing the guest state and the body:

```powershell
$queued = Invoke-RestMethod @local -Method Post -Uri "$api/v1/queue" `
  -ContentType 'application/json; charset=utf-8' -InFile $file
$queued.id
```

Only after confirming that the test row is the entire pending batch:

```powershell
$result = Invoke-RestMethod @local -Method Post -Uri "$api/v1/generate" `
  -ContentType 'application/json' -Body '{"wait":"cycle"}'
$result | ConvertTo-Json -Depth 20 | Set-Content -Encoding utf8 .\guest-cycle-result.json
Remove-Variable secret, header, local
```

4. Correlate the queue ID and job ID with the guest's job details and owned ComfyUI history. Retain the graph for that job from the guest backend's read-only history, when available. Locate `MiniMaxH3Director` in the submitted graph. Compare the UTF-8 encoding of `inputs.prompt` with that of the approved `positivePrompt` and decode `inputs.timeline_data` to compare media order, per-lane slots, file names, trims and RefMod bindings. If the graph is unavailable, report the request comparison as unverified. For the café and platform takes, also inspect alias expansion and the rendered cast identity, dialogue order, line count, voice-to-speaker match and absence of extra speakers. Record any alias, decode, render or quality failures separately from the transport checks.
5. Save the guest test evidence without tokens, personal paths or production prompts. Stop the guest-owned backend through DEAS and retain or discard the guest snapshot according to the test plan.
