# Windows acceptance for the H3 Movie Maker prototype

This is a test procedure for branch `prototype/h3-movie-v0.4.37`. Windows build and rendering evidence are pending. The prototype browser route and the native loopback test work independently of the installed engine. The real-engine phase uses a private snapshot of an existing DEAS-managed engine.

## Build and run the offline regression

Use a disposable Windows VM or a dedicated Windows test host. Use an x64 Developer PowerShell for an x64 build, with Node.js 22 LTS, the MSVC Rust toolchain, Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK, and the WebView2 Evergreen Runtime. For native ARM64, use ARM64 MSVC and the SDK, the `aarch64-pc-windows-msvc` Rust target and LLVM/Clang. See [getting started](GETTING-STARTED.md#before-you-start) and [Windows build details](DEVELOPMENT.md#local-windows-executable).

Clone into a new guest directory using the fork URL. Record the resulting commit in the test report. Run these commands from that clone in PowerShell, checking success after each command:

```powershell
git clone --branch prototype/h3-movie-v0.4.37 --single-branch '<fork Git URL>' DEAS-H3-review
Set-Location DEAS-H3-review
git rev-parse HEAD
node --version
rustc -vV
npm.cmd ci
npm.cmd run test:core
node .\node_modules\vitest\vitest.mjs run src/lib/movieForge.test.ts src/features/wizards/MovieMaker.test.tsx src/features/wizards/MoviePanel.test.tsx src/features/wizards/MovieStale.test.tsx src/AppMovieRun.test.tsx
.\build-windows.cmd --arch x64
cargo test --manifest-path src-tauri\Cargo.toml --locked --lib movie_h3_approval_reaches_the_director_prompt_post -- --nocapture
```

On native ARM64, select `--arch arm64` instead. For this test use the plain build command without packaging flags. The x64 executable lands in `artifacts\deas-windows-x86_64.exe`, and the ARM64 executable lands in `artifacts\deas-windows-arm64.exe`. The regression captures four loopback Director requests and exercises the unconfirmed and duplicate submission checks without loading a model.

For the tile preview, run `npm.cmd run dev` in the same checkout and browse to `/tools/h3-movie-prototype/` on the printed local Vite origin. This route runs in the browser. The release executable contains the stock DEAS interface and Agent API, which are the entry points for the real-engine phase.

## Run H3 against an isolated copy of the existing engine

1. Take a private snapshot or VM clone of a completed, compatible DEAS-managed environment and its Windows profile. Use a disposable guest or a dedicated test host with compatible GPU access. Keep the environment and Python drive paths intact **inside the guest** where they are referenced by absolute paths. Map guest input and output to guest-owned copies. Use guest-local model files or a read-only model copy. Keep the production profile, disk shares, working queue, media, model index and remote control services disconnected from the guest. Keep the guest offline for the engine phase. Verify these boundaries before launching the raw executable, since DEAS can restore its last environment and auto-start the owned backend.
2. Launch the raw executable inside the guest, then use **Backend → Use existing environment** for the guest's completed snapshot if it was not restored. Verify **Environment folder**, checked versions of DEAS, ComfyUI and DaSiWa, and the guest's model, input and output roots. If DEAS reports an update, ownership conflict, missing path or unavailable GPU, stop the acceptance run and record the reason. Start only the guest-owned engine and wait for **Backend → Started**. Verify that Agent API is bound to the guest loopback and that the guest has no external engine/LLM lifecycle commands enabled. See [Backend](BACKEND.md) for owned startup and environment reopening.
3. In the guest's Agent API panel, inspect the port and key locally. Read `GET /v1/health`, `GET /v1/models`, `GET /v1/families`, `GET /v1/queue` and `GET /v1/cycle`. Require an idle cycle and no queued or running work. Select a listed MiniMax H3 REF2VA checkpoint, a compatible audio VAE and supported dials. Save the original guest versions and settings as test evidence. Follow the [REF2VA row contract](AGENT-API.md#37-ref2va--video-from-references-with-the-trim-law-vid-h3) for the model envelope.
4. Use the approved case fixture as an ordering blueprint. Upload only authorized test media to the guest and use the exact returned placement names. Match each picture, voice, video and RefMod to its intended owner before approval. Map fixture RefMod names to the guest's listed bundles, verify their contents and use bare names. Keep the array order and trims, adapting them before approval if the real clip durations require it. Store the complete reviewed JSON body locally as `approved-ref2va.json`. Include the chosen model handle or explicit checkpoint/component slots, `h3.audioVae`, the shifts, a unique output prefix, a valid frame count and the approved dials. Omit unused `refmods`. Retain the body and its digest as the acceptance baseline. The [upload contract](AGENT-API.md#uploads-all) explains returned placement names.
5. Submit the approved file once to the guest's queue using the saved UTF-8 bytes. Confirm the returned row before explicitly starting the isolated batch. The following PowerShell session keeps the API key in memory and rejects redirects. The numbered phases keep queueing and execution separate.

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

6. Correlate the queue ID and job ID with the guest's job details and owned ComfyUI history. Retain the graph for that job from the guest backend's read-only history, when available. Locate `MiniMaxH3Director` in the submitted graph. Compare the UTF-8 encoding of `inputs.prompt` with that of the approved `positivePrompt` and decode `inputs.timeline_data` to compare media order, per-lane slots, file names, trims and RefMod bindings. If the graph is unavailable, report the request comparison as unverified. For the café and platform takes, also inspect alias expansion and the rendered cast identity, dialogue order, line count, voice-to-speaker match and absence of extra speakers. Record any alias, decode, render or quality failures separately from the transport checks.
7. Save the guest test evidence without tokens, personal paths or production prompts. Stop the guest-owned backend through DEAS and retain or discard the guest snapshot according to the test plan.
