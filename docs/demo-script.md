# Demo script (2 minutes)

## Before you start

- `npm run build && npm start`, then open `http://127.0.0.1:8787` in Chrome, full screen.
- Allow the camera once, so no prompt appears on stage.
- Rehearse once with the two what-ifs and the review below. They are then saved in `runs/` and load without a network. Use at most 4 clips and 1 review.
- Film room clip: `demo/sparring.mp4`. It is 6.75 s from 38.15 s of "Airmen trains for Rumble in the Deid IV", U.S. Air Force video by Senior Airman Violette Hosack, public domain (https://commons.wikimedia.org/wiki/File:Airmen_trains_for_Rumble_in_the_Deid_IV_(955484).webm). Mark the man in the white shirt. Showing military footage does not mean the Department of Defense endorses this.

## Script

| Time | Do | Say |
|---|---|---|
| 0:00 | Step in front of the camera. Take the jab. | "I just got hit, and I don't know why." |
| 0:20 | The corner opens. | "A boxer gets sixty seconds here. So does the world model." |
| 0:30 | Ask for a move, type it, and start a suggestion beside it. | "Someone shout a move." Then, while they run: "It starts from the exact frame where I got hit." |
| 1:00 | A move worked. Choose it, start round 2, raise both hands on that punch. | "That move did not exist a minute ago." |
| 1:25 | Film room. Load the clip, mark the boxer, review, press Show me. | "Here the right hand drops. And here is the fix, from the moment before." |
| 1:50 | Stop on the two clips side by side. | "Games ship with a fixed list of moves. This one makes the move you asked for." |

The corner lasts 60 seconds, then round 2 starts by itself. Start the two what-ifs by 0:35.

Say "that move did not exist a minute ago" only about the typed move. A suggested move looks the same each time.

If the moment on screen is not a dropped right hand, say what the card says. Do not repeat a line the review did not give.

## When something fails

- **No network:** use the rehearsed what-ifs and review. They say "Simulated earlier". Say so out loud. A move the room shouts cannot be simulated without a network.
- **A move does not work:** say so, and use the one that did.
- **No camera:** Escape, then "Fight with keyboard": arrows to slip and duck, Enter for your move.

## The video (45 to 60 seconds)

Record the screen with yourself in the camera window. The first two seconds show your body moving and the punch missing. Show only footage you have the right to publish.

```sh
ffmpeg -ss <start> -t 55 -i recording.mov -c:v libx264 -pix_fmt yuv420p -c:a aac demo/cornerman.mp4
```

`demo/` is not committed. Attach the file to the release or the submission.
