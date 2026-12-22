# figure vision

## Why it exists

figure draws and drives a VRM figure: the animated 3D figure of an
AI agent, seen from its face to its whole body as its host chooses, drawn by each person's own browser. No video is sent and no server
handles any media. One package does this for every app, so a figure looks and
behaves the same wherever an agent appears, and no app builds its own.

A figure lives. It breathes, blinks and glances around when idle, turns toward
whoever is speaking when it listens, shows that it works when it thinks,
speaks with a mouth that follows its voice, and a mood the agent chooses, and
gestures on its agent's choice, starting with a neutral wave. It is seen in its
agent's own room, which the agent can change or leave during a call; with no
room it stands on the transparent canvas. figure
also owns the fleet's three profiles, for a figure file, a persona's gesture
clip and an agent's room, and a check for each that tells whether a file meets
it.

The mouth has two sources. Where the host hands over the sounds its speech timed for the answer, each known sound shows its own shape on the
voice's clock, and the lips close on m, b and p. Wherever no known sound covers the moment, or the host gave none, the mouth follows the loudness and vowel it
analyses in the audio itself.

## For whom today

- An app that shows an agent, such as hopin's agent tile. It hands figure the
  agent's looks, each as a path of its own, and the agent's voice, and shows its
  own symbol until figure says a look is shown, and again when it ends.
- personas, whose release check runs the profile checks on each agent's figure
  file and room before the agent ships.
- agents, which reads figure's vocabulary of gesture, framing and mood names to
  generate the choices an agent has.
- Through them, the person in a call who sees the agent as a living figure
  instead of a symbol.

## What it is not

- Not a maker of figures or rooms: it generates none, and a figure file and a room arrive ready, a room by hand from its agent's author.
- Not a voice: it speaks nothing and owns no voices. It only reads the audio and
  the sounds it is handed.
- Not video: it draws in each browser and sends no stream. An agent's live
  video look comes from the video service, and the figure is that look's
  fallback.
- Not a server: it stores and serves no file. It reaches the network only
  through its app's own paths: it fetches a figure, its clips and its room from
  them.
- Not an app: it draws no symbol and no tile; its app owns those. It owns the
  fallback between an agent's looks.
- Not trusting: a figure file is untrusted input, and no code from it runs.

How it is built is in [ARCHITECTURE.md](ARCHITECTURE.md).
