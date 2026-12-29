# Accept a new H3 film with live authoring

Use a disposable Linux desktop guest with DEAS, ComfyUI, DaSiWa, FFmpeg and Ollama already available. Give it its own local test files and model inventory. Keep production DEAS profiles, writable folders, credentials, services and devices outside the guest. The procedure does not install packages, pull models or render a video. A Linux guest also works for an operator on Windows. The Windows executable still offers the existing inspection/replay mode.

Live authoring is separate from replay. The native DEAS planner calls one preinstalled Ollama model. The same model writes through the actual DaSiWa H3 Prompt Forge endpoint. DEAS transmits the story and binding metadata without attaching media files to Forge. The test only prepares the result in Studio. The native guard still refuses generation, queue operations, uploads, downloads and backend controls.

## Start the isolated services

Use separate writable guest folders for ComfyUI's user data, inputs, outputs and temporary files. Configure a test H3 checkpoint and two usable identity RefMods in the guest before you start. Use approved local media, a short portrait image and a 3–6 s standalone voice recording for each character, plus one scenery image. The H3 model is only inspected, so GPU access is unnecessary. Use a preinstalled Ollama model that can produce JSON and a six-section Director reply.

Create the following namespace in the disposable guest. Leave it with only the loopback interface. The live option verifies that DEAS is in the root-managed namespace named `deas-movie-test` and that no other interface exists. A stock backend on the normal network cannot enable live authoring.

```bash
sudo ip netns add deas-movie-test
sudo ip -n deas-movie-test link set lo up
sudo ip -n deas-movie-test link show
testns() { sudo ip netns exec deas-movie-test runuser -u "$USER" -- "$@"; }
```

In separate guest terminals, use the same `testns` function for both services and DEAS. Set `DEAS_TEST_COMFY` to the guest's existing ComfyUI checkout, `DEAS_TEST_PYTHON` to its Python executable, `DEAS_TEST_ROOT` to the absolute test folder and `DEAS_TEST_OLLAMA_MODELS` to the guest's preinstalled local model store. Directory names in quotes below are relative to that test folder.

```bash
mkdir -p "$DEAS_TEST_ROOT"/{input,output,temp,user}
testns env OLLAMA_HOST=127.0.0.1:8792 OLLAMA_NO_CLOUD=1 \
  OLLAMA_MODELS="$DEAS_TEST_OLLAMA_MODELS" ollama serve
```

```bash
testns "$DEAS_TEST_PYTHON" "$DEAS_TEST_COMFY/main.py" \
  --listen 127.0.0.1 --port 8791 --disable-auto-launch --cpu \
  --user-directory "$DEAS_TEST_ROOT/user" --input-directory "$DEAS_TEST_ROOT/input" \
  --output-directory "$DEAS_TEST_ROOT/output" --temp-directory "$DEAS_TEST_ROOT/temp"
```

Use the test checkpoint's exact filename in `DEAS_TEST_H3` and the installed Ollama model name in `DEAS_TEST_WRITER`. Use the compiled Linux DEAS binary as `DEAS_TEST_EXE`. For an X11 guest session let the display use the Unix socket, for example `DISPLAY=unix:0`. Keep the desktop runtime variables belonging to the guest test user.

```bash
media="$DEAS_TEST_ROOT/media"
testns env DISPLAY="${DISPLAY}" XAUTHORITY="${XAUTHORITY:-$HOME/.Xauthority}" \
  "$DEAS_TEST_EXE" --isolated-test \
  --test-backend http://127.0.0.1:8791 --test-model "$DEAS_TEST_H3" \
  --test-live-ollama http://127.0.0.1:8792 --test-writer "$DEAS_TEST_WRITER" \
  --test-media-root "$media" \
  --test-media "$media/ada.png" --test-media "$media/ada.wav" \
  --test-media "$media/lin.png" --test-media "$media/lin.wav" \
  --test-media "$media/station.png"
```

There is no `--test-project` or `--test-replay` in this run. The media picker only exposes the named files. If the launcher refuses the namespace, installed writer or media scope, stop there. Use the actual provider error to distinguish inability to load the writer from a prompt contract violation.

## Create and prepare the film

1. Confirm the isolated banner and **Offline local Planner and Forge**. Note the profile directory and the two test endpoints. Start a blank Film titled **The station key**. In the media picker add both portraits, both voices and the station picture. Give each a factual note.
2. Add **Ada** and **Lin** in **Character identities**. Assign each portrait and voice recording to its character. Leave the station picture unassigned. Read the RefMod library and bind Ada's and Lin's test identity bundles to their own permanent identities.
3. Enter this story brief and choose three short scenes totalling 18 s. *At the same station, Ada finds a key, Lin arrives and recognizes it, and Lin uses it to open the locker. Ada speaks alone in the first scene. Lin replies before Ada in the middle scene. Lin is alone and speaks in the last scene. Use hard cuts, keep the same key and locker, and invent short English dialogue.* Click **Make the plan**. The brief describes the story and constraints. The native writers supply the actual dialogue and Director text.
4. Save the new film. Verify the three planned beats, the active cast per scene, the physical voice files, and the live RefMod member list for each visible character. Both voices are present only when both characters speak. Lin keeps the same project Subject number even when speaking first, or alone. Viewing the saved project should not need a migration.
5. For each scene, open its approved Director prompt and click **Prepare in Generate**. Compare the full Studio prompt with the scene approval, including the exact dialogue and speaker tags. Verify portraits, scenery, audio trims and RefMods against the attached Studio references. Check the key and locker continuity in the authored text. Record any mismatch or Forge refusal as a failed acceptance. Leave **Run** untouched.
6. Retain the three approved prompts, media and RefMod order and the guest service logs. Look for actual Ollama chat completions and three accepted DaSiWa Forge calls. The test backend queue should still be empty. Report the observed results from the guest. A simulated response, a planned outline or a cloud build alone does not count as a real pass.
