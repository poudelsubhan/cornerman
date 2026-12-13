# FastPAN2 probe

2026-12-13. Model `reactor/fast-pan2`, 5 s clips at 1248×704, 24 fps.

| Step | Result | What was seen |
|---|---|---|
| P1 look | **Pass** | 3 of 3 accepted. The user chose seed 3 at 1.0 s (`public/library/frames/guard.png`). Seeds 1 and 2 were off-centre with garbled text. |
| P2 tells | **Pass** | Cross passed on seed 2, jab on seed 3 (one try past the plan's retry, asked for by the user). Seed 1 raised a glove without punching; jab seed 2 wound up with the wrong arm. |
| P3 dodge | **Pass** | From the jab at 2.6 s. Same face, beard, trunks and glove colours to the last frame; the glove passes without touching the viewer. |
| P4 what-if | **Fail** | 1 of 3 clear ("lean back, straight right": the right lands). "Knock his glove down, right uppercut": a right punch, no clear knock-down or uppercut. "Hook to his body": no punch shown. The prompt rewrite ran on all three. |
| P5 real frame | Not run | Needs the sparring clip. |
| P6 review | Not run | Needs the sparring clip. |

What the passes depend on:
- A punch must be told as what visibly changes (the arm extends, the glove grows to fill the frame), with a `contained_actions` row.
- Name screen sides only ("the glove on the right side of the frame"). Adding his left and right loaded the wrong arm.
- The jab's wind-up is a small dip, much weaker than the cross's. The user chose the cross mirrored with `hflip` for the jab.

P4 consequence (fixed in the plan): offer only suggestion chips that passed, and give typed moves the hint "Short, physical moves work best". Only the jab chips were tested.

Balance: $205 credit before, $204.94 after 12 clips (read by the user), about $0.005 a clip. The dashboard may lag.

Clips used: 12 of 14. Median accepted → downloaded: 12.55 s.

| Take | Seed | Status | Seconds |
|---|---|---|---|
| look | 1 | succeeded | 12.7 |
| look | 2 | succeeded | 13.9 |
| look | 3 | succeeded | 12.4 |
| tell-jab | 1 | succeeded | 12.3 |
| tell-cross | 1 | succeeded | 12.3 |
| tell-jab | 2 | succeeded | 13.7 |
| tell-cross | 2 | succeeded | 12.3 |
| tell-jab | 3 | succeeded | 11.4 |
| dodge-jab | 1 | succeeded | 11.3 |
| whatif-1 | 1 | succeeded | 18.4 |
| whatif-2 | 1 | succeeded | 16.9 |
| whatif-3 | 1 | succeeded | 16.6 |
