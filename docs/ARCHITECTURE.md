# figure architecture

## 1. Context and Scope

figure is a framework-free TypeScript ESM package. It holds the check, the profile's rules for a VRM 1.0 figure: a pure function from a file's bytes to a list of refusals, its siblings for a persona's gesture clip (a `.vrma` file) and room (one static GLB of unlit materials), and the command `figure check [--as clip|room] <file>...` around all three; and the drawing export `overnightworks-figure/draw`, whose `mount` draws a figure into an app's canvas and keeps it alive until the app disposes it, with a persona's clip and room when the app hands them. Three callers use it: a person or a CI job runs the command in Node, an app calls `mount`, which runs the check before three parses a byte, and an app may run the check itself before it keeps a file, as the fleet's calling standard allows.

```mermaid
flowchart LR
    caller["person or CI job"] -->|"figure check [--as clip|room] file"| package
    app["an app in a browser"] -->|"mount(canvas, bytes)"| package
    app -.->|"optionally checkFigure(bytes), checkClip(bytes), checkRoom(bytes)"| package
    package["overnightworks-figure"] -->|"exit code, lines"| caller
    package -->|"list of refusals"| app
    package -->|"one drawn frame, a signal"| app
    file[("figure file<br/>untrusted")] -.->|"bytes"| package
```

*Who calls the package and what crosses its edge; derived from `package.json` (`bin`, `exports`) and `src/`.*

## 2. Building Block View

```mermaid
flowchart TD
    bin["bin.ts: process streams, exit code"] --> cli["cli.ts: arguments, file read, output, exit codes"]
    cli --> check
    subgraph pure["pure: no Node, no three; a browser and Node both run them"]
        check["check.ts: container rules and their order"] --> rules["vrmRules, budgetRules, textureRules, clipRules, roomRules"] --> scene["sceneRules"]
        rules --> humanoid["humanoidRules: the required bone, once for figure and clip"]
        rules --> accessor["accessorRules: the glTF component types"]
        rules --> profile["profile.ts: the values the rules read"] --> expressions["expressions.ts: mouth shapes, moods"]
        check --> codes["codes.ts: the closed set of refusal codes"]
    end
    index["index.ts"] --> check
    draw["draw.ts: mount, the handle"] --> figureMount["figureMount.ts: the mount's work and the loop"]
    figureMount --> check
    figureMount --> loaders["figureLoader.ts: GLB into three objects"]
    figureMount --> roomLoader["roomLoader.ts: a room GLB into a three scene"]
    figureMount --> motion["figureMotion.ts, idleMotion.ts, gestureClips.ts: the pose, pure"]
    figureMount --> frame["figureFrame.ts, gestureLayer.ts: camera, lights, one frame"]
    frame --> framingCamera["framingCamera.ts: where the camera stands and how it eases, pure"]
    figureMount --> voice["voiceTap.ts, vowelWeights.ts, soundMouth.ts: the host's voice and sounds to mouth weights"]
    figureMount --> guard["frameTimeGuard.ts: the slow test, pure"]
    draw --> signals["signals.ts, gestures.ts, framings.ts: closed sets"] & clipLoader["clipLoader.ts: .vrma into three objects"]
```

*Module groups and their imports; derived from `src/`.*

- `codes.ts` owns every refusal code and its description. `signals.ts`, `gestures.ts`, `framings.ts` and `expressions.ts` own the other closed sets; each is the one place a member is written.
- `profile.ts` owns the values the rules read: `figureProfile`, `clipProfile` and `roomProfile`.
- `check.ts` owns the container rules and their order once for all three profiles; `checkFigure`, `checkClip` and `checkRoom` differ in the profile and in the rules after the container. The rule modules (`vrmRules.ts`, `budgetRules.ts`, `textureRules.ts`, `clipRules.ts`, `clipKeyRules.ts`, `roomRules.ts`, `sceneRules.ts`, `humanoidRules.ts`, `accessorRules.ts`) judge parsed JSON, import only pure modules beside them and each decides one thing, named by its file; `imageSize.ts` sizes a texture from its header bytes.
- `cli.ts` is the one filesystem boundary and the one output owner; `bin.ts` hands it the process streams.
- `index.ts` exports the three checks, the codes, the three profiles, `figureGesture` and `figureFraming`; `overnightworks-figure/codes` and `/profile` export a subset. No module they reach imports three. `overnightworks-figure/vocabulary.json` is a published artefact owned by `figureGesture`, `figureFraming` and `figureMood`: `scripts/write_vocabulary.mjs` writes it after `tsc`, and `scripts/check_packed_tarball.sh` compares it with the installed sets.
- `draw.ts` is the one module of `overnightworks-figure/draw`: it exports `mount`, `figureSignal` and the types of `mountOptions.ts` (the handle, the options, the sounds), so no declaration of the export names a three type. `mount` is `figureMount.ts`' `mountWithLoads` given `loadClip` and `loadRoom`; tests give it another parse of either.
- `figureMount.ts` owns the loop: one animation frame request at a time, the one place that draws. It runs only while the page is visible and the canvas is in the viewport, reads `prefers-reduced-motion` each frame, feeds each frame's interval to `frameTimeGuard.ts`, and ends the figure with `slow` or, on `webglcontextlost`, with `lost`, releasing GPU resources at once. No context is restored.
- `figureMotion.ts` owns the order of the states (speaking over thinking over listening over idle) and the blending between them: a pure function of the facts the host reported, the elapsed seconds and a source of chance. The host reports a fact and the package decides the motion. `idleMotion.ts` is its idle layer; `gestureClips.ts` owns the clips' keys, the bones a clip plays and their lags. A gesture is a moment, not a state: it is dropped under reduced motion, while the page is hidden and on a figure that ended. A framing and a room are states: they are recorded also while the page is hidden.
- `framingCamera.ts` owns where the camera stands and how it eases, pure; the camera does not depend on the room, so the far plane bounds how deep a room can show. `figureFrame.ts` owns the picture: camera, lights, the transparent clear colour, the room in its scene, the drawing buffer's size and the order in which the layers write the bones.
- `clipLoader.ts` and `roomLoader.ts` parse a `.vrma` or a room that the check passed: the check is the only gate, and `figureMount.ts` never hands a loader a byte the check refused. A clip or room is checked and parsed after `drawn`, without `mount` waiting; a refused or failed one, a load an earlier call started and one that ends after `dispose` or the figure's end show nothing, are freed and give no signal. The last call wins for the room and for each gesture.
- `voiceTap.ts` is the package's only touch of a host's audio graph: one analyser per voice, on the voice's own context, disconnected on the next voice, `dispose` and the figure's end. It creates no context and plays nothing; only `figureMount.ts` imports it.
- `soundMouth.ts` owns the one table from IPA sounds to a mouth goal and, per frame, the goal of the sound the host's player has reached; `vowelWeights.ts` gives the analyser's mouth where no known sound covers the moment.


## 3. Runtime View

```mermaid
sequenceDiagram
    participant U as caller
    participant B as bin.ts
    participant C as cli.ts
    participant K as check.ts
    U->>B: figure check [--as clip|room] file
    B->>C: runCommand(arguments, output)
    C->>C: read the file
    alt unreadable or wrong usage
        C-->>U: reason on stderr, exit 2
    else readable
        C->>K: checkFigure(bytes), or checkClip or checkRoom under --as
        K-->>C: refusals
        C-->>U: lines on stdout, exit 0 or 1
    end
```

*The command's one flow; derived from `src/cli.ts`.*

```mermaid
sequenceDiagram
    participant A as app
    participant M as figureMount.ts
    participant K as check.ts
    participant L as figureLoader.ts
    participant P as clipLoader.ts
    participant R as roomLoader.ts
    participant I as figureMotion.ts
    participant F as figureFrame.ts
    A->>M: mount(canvas, bytes, onSignal)
    M->>K: checkFigure(bytes)
    alt refusals
        M-->>A: onSignal(refused), handle
    else none
        M->>M: canvas.getContext webgl2
        alt no context
            M-->>A: onSignal(unsupported), handle
        else context already lost
            M-->>A: onSignal(lost), handle
        else context
            M->>L: loadFigure(bytes)
            L-->>M: VRM, or an error
            alt the context was lost while the figure loaded
                M-->>A: onSignal(lost), handle
            else
                M->>F: first frame
                M-->>A: onSignal(drawn), handle
                opt options.room holds bytes, or room(bytes) is called
                    M->>K: checkRoom(room bytes)
                    opt no refusal
                        M->>R: loadRoom(room bytes), without waiting
                        R-->>M: a three scene, or an error that leaves none
                        M->>F: the room replaces the last one, unless a later call or dispose came first
                    end
                end
                opt options.gestures or gestures(clips) holds a clip under a gesture's name
                    M->>K: checkClip(clip bytes)
                    opt no refusal
                        M->>P: loadClip(clip bytes), without waiting
                        P-->>M: rotation tracks, or an error that restores figure's own clip
                        M->>F: the gesture's clip replaces figure's own, unless a later call or end came first
                    end
                end
                loop each animation frame while the page is visible and the canvas is in the viewport, until dispose
                    M->>I: advance(facts, elapsed, reduced motion)
                    I-->>M: pose
                    M->>F: draw(pose)
                end
                opt the context is lost while the figure lives
                    M-->>A: onSignal(lost), the loop ends, no restore
                end
                opt the frame-time guard finds the figure slow
                    M-->>A: onSignal(slow), the loop ends, no restore
                end
            end
        end
    end
```

*`mount`'s one flow; derived from `src/figureMount.ts`. An error anywhere in loading or drawing, or a texture that fails, gives `refused` and frees the renderer; `mount` never rejects. After `drawn` the figure is drawn each animation frame until `dispose`, a context loss or a `slow` ending; a figure that ended runs no loop.*

The loader's texture loader reads each image through an `<img>`, because three's default fetches a `blob:` URL and the script policy refuses that. Its file loader always fails, so a buffer outside the GLB gives `refused` and no request, whatever the check said.

The check's rules run in the fixed order of `src/check.ts`: the container, then the VRM rules, the budgets and the texture budgets from headers only, never by `mimeType`; sizes are compared with the budgets, never used to allocate or read. A refusal that leaves the later rules unjudgeable ends the check; the others all report. A room and a clip run the container against their own profile, then their own rules (`roomRules.ts`, `clipRules.ts`) and budgets. A clip's channels on other nodes pass and are never played.

## 4. Deployment View

The build is `tsc`, then `scripts/write_vocabulary.mjs`, then `scripts/write_command_shebang.mjs`, which writes the shebang into `dist/bin.js`, the target of the `figure` command. `prepack` runs the build, so `pnpm pack` yields a tarball whose command runs in Node and whose modules a bundler takes. Imports resolve as a bundler does (three-vrm's types need it); `tests/tsconfig.node.json` checks `bin.ts`'s modules under NodeNext. The package is private: nothing goes to npm.

A release is made by dispatching `.github/workflows/release.yml` with a version: quality's gate judges the commit, the build packs the tarball and proves it with `scripts/check_packed_tarball.sh`, and quality's tag job publishes it, alone, on an immutable release. quality's `docs/release.md` owns the path.

`scripts/measure_budget_figure.mjs` is the measurement behind the profiles' budgets, taken in headless Chromium; a budget changes only on such a measurement.

## 5. Crosscutting Concepts

**Trust.** A figure file is untrusted input; no code comes from it. The check is about conformance and about protecting phones; it is not an app's security boundary. `mount` runs the check before three sees a byte. The sounds a host passes to `speak` are the host's own input, like the voice: the list is checked once per call and held in memory only until the next call.

**Proof strategy.** Branch coverage is 100 % over the check's cases, the in-process command tests and the browser project (`src/*.browser.test.ts`, headless Chromium through vitest's Playwright provider) together, reported as one `lcov.info`; `bin.ts` is reached only as a process and has no branches. A second layer drives `dist/bin.js` for each exit code, and CI installs the packed tarball into an empty directory and runs it. Synthetic bytes come from builders that share no code with the check (`tests/glbBuilder.ts`, `tests/clipBuilder.ts`, `tests/roomBuilder.ts`); the builder's conformant VRM is proven by the check, the glTF and VRM schemas, the Khronos validator and `mount`.

A browser layer (`tests/e2e`, Playwright) packs the tarball, installs it into a temporary consumer, bundles that with Vite and serves it in headless Chromium under the script policy `default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; worker-src 'self'`. It proves that the check runs in a browser on raw bytes, that `mount` gives `drawn`, and that loading code, files and textures breaks no part of the policy.

## 6. Constraints and reasons

- The check reads raw bytes and imports only the pure modules beside it, no Node, three or @pixiv module: a browser runs it before three parses a file, and personas' CI runs it in Node.
- Every refusal is one value of one closed set: callers branch on codes, never on wording.
- Exit codes are quality's (0 yes, 1 no, 2 could not answer), so a failure to judge is never read as a verdict.
- The runtime dependencies are `three`, `@pixiv/three-vrm` and `@pixiv/three-vrm-animation`, which draw and load the figure and read a persona's clip; only the `draw` export imports them, so a consumer that only checks loads none of them. All are on patch ranges and update together with `@types/three`.
- A gesture is a key of `figureGesture` in `gestures.ts` and nowhere else, so a gesture name outside it is dropped at the handle and a name without a clip does not compile. A framing is a key of `figureFraming` in `framings.ts` and nowhere else, so a framing name outside it is dropped at the handle and one without extents does not compile.
- The tree holds no third-party model bytes.

## 7. Not chosen

- A bundler or linter of its own: `tsc` suffices and quality's gate judges.

## 8. Risks and Technical Debt

- Of the humanoid only the required bones are judged, not optional bones, a bone used twice or the hierarchy; spring bones, constraints and materials are not judged.
- Extension objects a file uses without declaring them in `extensionsUsed` are not scanned, except the two a room refuses because three throws on them (`KHR_materials_unlit` on a material, a Draco object on a primitive).
- The package does not validate image data: a corrupt image that the browser decodes without an error is drawn as decoded.
- The command reads the whole file before the check judges its size.
