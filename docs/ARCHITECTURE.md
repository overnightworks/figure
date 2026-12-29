# figure architecture

## 1. Context and Scope

figure is a framework-free TypeScript ESM package with two parts. The check is a pure function from a VRM 1.0 figure's bytes to a list of refusals, with siblings for a persona's gesture clip (a `.vrma` file) and room (one static GLB of unlit materials) and the command `figure check [--as clip|room] <file>` around all three. The look export `overnightworks-figure/look` shows an agent: `show` takes the agent's looks in the agent's order, each as a path its app serves, shows the first that works in the app's host, a figure it draws or a live video, moves to the next look when one ends, tries a figure that was too slow again out of sight and reports which look is shown. A person or a CI job runs the command in Node; an app calls `show`, which checks a figure before three parses a byte, and may run the check itself before it keeps a file.

```mermaid
flowchart LR
    caller["person or CI job"] -->|"figure check [--as clip|room] file"| package
    app["an app in a browser"] -.->|"optionally checkFigure(bytes), checkClip(bytes), checkRoom(bytes)"| package
    package["overnightworks-figure"] -->|"exit code, lines"| caller
    package -->|"list of refusals"| app
    app -->|"show(host, looks)"| package
    package -->|"a canvas or a video in the host, reports"| app
    package -->|"GET: figure, clips, room"| paths[("the app's own paths")]
    file[("figure file<br/>untrusted")] -.->|"bytes"| package
    package -->|"POST, DELETE: a video's viewer"| paths
    video[("video service")] -->|"WebRTC, direct or relayed:<br/>picture and voice"| package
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
    draw["draw.ts: mount, with the clip and room loaders"] --> figureMount["figureMount.ts: the mount's work and the loop"]
    figureMount --> check
    figureMount --> loaders["figureLoader.ts: GLB into three objects"]
    figureMount --> motion["figureMotion.ts, idleMotion.ts, gestureClips.ts: the pose, pure"]
    figureMount --> frame["figureFrame.ts, gestureLayer.ts: camera, lights, one frame"]
    frame --> framingCamera["framingCamera.ts: where the camera stands and how it eases, pure"]
    figureMount --> voice["voiceTap.ts, vowelWeights.ts, soundMouth.ts: the host's voice and sounds to mouth weights"]
    figureMount --> guard["frameTimeGuard.ts: slow or proven, pure"]
    figureMount --> signals["signals.ts, gestures.ts, framings.ts: closed sets"]
    draw --> clipLoader["clipLoader.ts: .vrma into three objects"] & roomLoader["roomLoader.ts: a room GLB into a three scene"]
    look["look.ts: show, preload"] --> lookStep["lookStep.ts: the looks' order, the kept facts, the reports; pure"]
    look --> figureLook["figureLook.ts: one figure look: fetch, canvas, mount"]
    figureLook -.->|"import() when a figure look is tried or preloaded"| draw
    look --> videoLook["videoLook.ts: one video look"]
    figureLook & videoLook --> hideUntilShown["hideUntilShown.ts: a loading look is unseen"]
    videoLook -.->|"import()"| watch[["overnightworks-video-browser"]]
    lookStep --> lookOptions["lookOptions.ts: the export's types, the closed set of endings"] --> signals
```

*Module groups and their imports; derived from `src/`.*

- `codes.ts`, `signals.ts`, `gestures.ts`, `framings.ts` and `expressions.ts` each own a closed set, the one place a member is written.
- `check.ts` owns the container rules and their order once for all three profiles; the three checks differ in the profile and in the rules after the container. The rule modules judge parsed JSON, import only pure modules beside them and each decides one thing, named by its file.
- `cli.ts` is the one filesystem boundary and the one output owner.
- No module that `index.ts`, `/codes` or `/profile` reaches imports three. `overnightworks-figure/vocabulary.json` is written from the gesture, framing and mood sets after `tsc`, and `scripts/check_packed_tarball.sh` compares it with the installed sets.
- `draw.ts` is the drawing code's entry, no export of the package: `mount`, which in production only `figureLook.ts` reaches, by `import()`.
- `look.ts` is the one module of `overnightworks-figure/look`. `lookStep.ts`, pure, owns the order of an agent's looks, the facts the app reported last, the reports and the waits of a figure look that ended with `slow`: it returns out of sight and replaces the shown look once its figure is proven. `figureLook.ts` is the one module that calls `fetch`: a figure look's file, clips and room. `videoLook.ts` alone names video's browser package, an optional peer, by `import()`; its `watch` owns the connection. A figure behind a video look is its fallback, while the video loads and after it ends.
- `figureMount.ts` owns the loop, the one place that draws; it runs only while the page is visible and the canvas is in the viewport, and ends a figure that lost its context, or that is too slow before its frame-time guard has proven it, with no restore.
- `figureMotion.ts` owns the order of the states (speaking over thinking over listening over idle) and the blending between them, pure. The host reports a fact and the package decides the motion.
- `framingCamera.ts`, pure, owns where the camera stands; the camera does not depend on the room, so the far plane bounds how deep a room can show. `figureFrame.ts` owns the picture.
- `clipLoader.ts` and `roomLoader.ts` parse only what the check passed: the check is the only gate.
- `voiceTap.ts` is the package's only touch of a host's audio graph; it creates no context and plays nothing.

## 3. Runtime View

```mermaid
sequenceDiagram
    participant A as app
    participant S as lookStep.ts
    participant F as figureLook.ts
    participant N as the app's own paths
    participant M as draw.ts
    A->>S: show(host, looks, onReport)
    S-->>A: handle
    loop each look in the agent's order
        S->>F: try the look, with the kept facts
        F->>N: GET the file, the clips (10 s at most) and the room
        F->>M: import(), then mount(a fresh canvas in the host, the bytes, the kept framing)
        opt the figure is drawn
            F->>M: listen, speak and think as kept
            F-->>S: shown
            S-->>A: onReport(shown)
            A->>S: think, listen, speak, gesture, frame
            S->>F: the same call
            F->>M: the same call on the figure's handle
        end
        opt the file or the code does not come, or the figure gives unsupported, refused, lost or slow
            F-->>S: ended(reason), the canvas gone, the rest released
            S-->>A: onReport(ended)
        end
    end
    S-->>A: onReport(none), once no look is left
    opt a figure look ended with slow, its wait is over and no look ahead of it is shown
        S->>F: try it again, out of sight until its figure is proven
        F-->>S: shown, or nothing told and the next wait
        S-->>A: onReport(shown)
    end
```

*`show`'s flow for figure looks; derived from `src/lookStep.ts` and `src/figureLook.ts`. A new `order` may try a look ahead of the shown one; `dispose` ends everything with no report.*

`mount` runs the check, takes a WebGL 2 context, loads the figure and draws its first frame, then gives `drawn`; clips and a room follow, checked, without waiting. An error or a failed texture while the figure loads or draws its first frame gives `refused`; a clip or room that fails gives no signal. `mount` never rejects. The loader reads each image through an `<img>`, because three's default fetches a `blob:` URL and the script policy refuses that, and it fails on a buffer outside the GLB, so a file causes no request.

The check runs the container rules, then the file kind's own rules and budgets, in the fixed order of `src/check.ts`; texture sizes are read from headers only, never by `mimeType`, and are compared with the budgets, never used to allocate or read. A refusal that leaves the later rules unjudgeable ends the check; the others all report. A clip's channels on other nodes pass and are never played.

## 4. Deployment View

`pnpm pack` builds and yields a tarball whose `figure` command runs in Node and whose modules a bundler takes. A release is made by dispatching `.github/workflows/release.yml`: quality's gate judges the commit, `scripts/check_packed_tarball.sh` proves the tarball and quality's tag job publishes it on an immutable release, as quality's `docs/release.md` says. Nothing goes to npm.

`scripts/measure_budget_figure.mjs` is the measurement behind the profiles' budgets; a budget changes only on such a measurement.

## 5. Crosscutting Concepts

**Trust.** A figure file is untrusted input; no code comes from it. The check is about conformance and about protecting phones; it is not an app's security boundary. `mount` runs the check before three sees a byte. The sounds a host passes to `speak` are the host's own input, like the voice: the list is checked once per call and held in memory only until the next call. The looks an app hands `show` are the app's own input, like the voice: the step requests exactly the paths they name, with `fetch`'s defaults, and nothing a file names. That a path is the app's own is the app's duty, and the page's policy is the bound. What a path answers is untrusted like any figure file and reaches three only through `mount`. For a video look `watch` also requests the viewer path its route answers. A look's servers may carry a relay's user name and credential, which figure hands to `watch` alone, holds in memory only, lets go at `dispose` and neither logs nor stores; no token of the video service reaches the page.

**Proof strategy.** Branch coverage is 100 % over the Node and the browser project (`src/*.browser.test.ts`, headless Chromium) together. The process tests drive `dist/bin.js`, and CI runs the command from the packed tarball. Synthetic bytes come from builders that share no code with the check (`tests/glbBuilder.ts`, `tests/clipBuilder.ts`, `tests/roomBuilder.ts`); the conformant VRM is proven by the check, the glTF and VRM schemas, the Khronos validator and `mount`. `lookStep.ts` is proven in the Node project against scripted looks, `figureLook.ts` in the browser project through `show`, with `mount` real and the page's `fetch` scripted, and `videoLook.ts` there with the released `watch` and a peer in the page, its cases without a user gesture in a second browser instance.

A browser layer (`tests/e2e`, Playwright) packs the tarball, installs it into a temporary consumer with pnpm, bundles that with Vite, without and with video's package, and serves it in headless Chromium under the script policy `default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self' blob:; worker-src 'self'`. It proves that the check runs in a browser on raw bytes, that `show` draws a figure look, with its texture, from a path of the page's origin and loads the drawing code only once it is asked, that a video look alone loads video's code and leaves the figure when it ends, and that loading code, files and textures breaks no part of the policy.

## 6. Constraints and reasons

- The check reads raw bytes and imports only the pure modules beside it, no Node, three or @pixiv module: a browser runs it before three parses a file, and personas' CI runs it in Node.
- Exit codes are quality's (0 yes, 1 no, 2 could not answer), so a failure to judge is never read as a verdict.
- The runtime dependencies are `three`, `@pixiv/three-vrm` and `@pixiv/three-vrm-animation`, on patch ranges updated together with `@types/three`. Only `draw.ts` and what it imports import them, so a consumer that only checks loads none.
- The tree holds no third-party model bytes.

## 7. Not chosen

- A bundler or linter of its own: `tsc` suffices and quality's gate judges.

## 8. Risks and Technical Debt

- Of the humanoid only the required bones are judged, not optional bones, a bone used twice or the hierarchy; spring bones, constraints and materials are not judged.
- Extension objects a file uses without declaring them in `extensionsUsed` are not scanned, except the two a room refuses because three throws on them (`KHR_materials_unlit` on a material, a Draco object on a primitive).
- The package does not validate image data: a corrupt image that the browser decodes without an error is drawn as decoded.
- The command and the look step read a whole file before the check judges its size.
- The look step requests whatever path its app hands it: an app that hands a URL of another origin makes each viewer's browser request it wherever the page's policy allows.
