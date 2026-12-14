# Cornerman

A first-person boxing game you play with your body. When you get hit, you type "what if I…" in the corner, and a world model simulates it from the exact frame where you got caught. If the move worked, you get to use it in the next round.

It runs on your own computer at `http://127.0.0.1:8787`.

## How FastPAN2 is used

[FastPAN2](https://github.com/ifm-ai/PAN2) is IFM's world model, served by Reactor (`reactor/fast-pan2`, 5 second clips at 1248×704).

| Where | What it makes | When |
|---|---|---|
| The fight | 16 clips of one opponent: guard, wind-ups, hits, misses, counters | Made once, in advance. The bout plays them with no network. |
| The corner | Your move, starting from the frame where his punch landed | Live, up to three at once |
| The film room | A correction to real boxing footage, starting from the frame you pick | Live |

Claude looks at each corner simulation and says whether the move worked. When it cannot tell, you decide. In the film room, Claude also reviews the boxer you mark and suggests up to three corrections.

```mermaid
flowchart LR
  subgraph Browser
    cam[Webcam] --> pose[MediaPipe pose, in the page]
    pose --> fight[Fight rules]
    fight --> clips[Pre-made clips]
    corner[Corner and film room]
  end
  corner -- your words and a start frame --> server[Local server]
  server --> reactor[Reactor: FastPAN2]
  server -- still frames --> claude[Anthropic: Claude]
```

## Set up

You need Node 26, ffmpeg, Chrome, a [Reactor](https://reactor.inc) API key and an Anthropic API key.

```sh
npm install
cp .env.example .env   # then add your two keys
npm run build
npm start
```

Open `http://127.0.0.1:8787`.

The fight needs no keys. Without them, simulations and reviews fail with a message and the bout carries on. Set `JUDGE=off` to decide every result yourself.

For development, `npm run dev` serves the page on port 5173 with live reload.

## Play

Three rounds of 45 seconds. Between rounds you get up to 60 seconds in the corner.

| Move | Keyboard | Body |
|---|---|---|
| Slip his right hand | ← | Lean to your left |
| Slip his jab | → | Lean to your right |
| Duck his hook | ↓ | Drop your head |
| Counter, right after a miss | Space | Punch with one hand |
| Your move, when it is ready | Enter | Raise both hands above your head |
| Pause | Esc | |

For the camera, stand so your head and shoulders are in view, and hold your guard until it says Ready. `?pose=debug` in the address shows what the camera measures, and counts every move it reads.

## Cost and speed

Measured while building, on 2026-12-13:

- A 5 second clip took 12.55 s (median of 12) from accepted to downloaded.
- 12 clips cost $0.06 of credit, about half a cent each. The dashboard may lag.
- In the running app, a simulation took 14 to 25 s from asking to a verdict.

Claude calls are billed separately by Anthropic. The server stops at 60 live clips and 30 reviews, counted from the files in `runs/`.

## Limits

- A simulation shows one way it could go. It is not a prediction, and nothing here is shown to make anyone box better.
- The suggested moves are ones that passed a test. Each is generated live, but with the caption it passed with, so it looks the same each time. What you type is new every time.
- Short, physical moves work best. Some typed moves will not appear on screen as written. In the first test, one of three did.
- The review reads still frames, 8 a second, over at most 12 seconds. It can miss things and be wrong. Check it with a coach.
- The film room has been tried on real footage from one gym video only. Treat that as a small sample.
- Tested in Chrome on a Mac.

## Privacy

- The camera picture is processed in the page. It is not sent or stored.
- A film room video stays on your computer. Still frames from it go to Anthropic for the review and to Reactor for a simulation. Use footage you have the right to share.
- What you type goes to Reactor and Anthropic.
- Simulated clips, reviews and the frames sent for them are kept in `runs/`. Delete the folder to erase them.

## Check

```sh
npm run lint && npm run typecheck && npm test
npm run e2e   # needs Chrome and ffmpeg; uses a fake Reactor and makes no paid call
```

## Licences

- FastPAN2: Apache 2.0
- MediaPipe and its pose model: Apache 2.0
- Barlow Condensed font: SIL Open Font License 1.1
