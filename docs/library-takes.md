# Fight library takes

Takes are in `probe-out/takes/<clip>/<seed>/` (not committed). `npm run library -- build` makes `public/library` from the chosen ones. The four jab clips are the cross clips mirrored.

| Clip | Seed | Why this one | Rejected |
|---|---|---|---|
| `guard` | 1 | Stays in guard, same man throughout. | |
| `intro` | 1 | Settles into guard. The glove tap is faint. | |
| `tell-cross` | 2 | Clear wind-up, the glove fills the frame. | 1: raised a glove, no punch |
| `tell-hook` | 1 | Arm swings out wide, a very readable wind-up. | |
| `hit-cross` | 2 | The glove fills the frame. | 1: the glove barely reaches the camera |
| `hit-hook` | 2 | The glove fills the frame. | 1: the glove drifts past |
| `dodge-cross` | 1 | The arm shoots past and he is stretched forward. | |
| `dodge-hook` | 2 | A clear miss to the side. It does not pass overhead. | 1: the glove just drops |
| `counter-cross` | 7 | The red glove lands on his head and he folds. | 1, 2: no punch. 3–6, 8: no punch, short, or an arm from outside the view |
| `counter-hook` | 5 | The red glove lands on his cheek and his head turns. | 1–4: no punch or weak. 6: arm from outside the view |
| `win` | 2 | He sinks and ends up sitting on the canvas. | 1: slumps out of view |
| `lose` | 2 | A glove fills the frame, then the view tips up to the lights. | 1: no punch |

40 of the 40 allowed clips are used: 28 takes, 6 suggestion tests, and 6 wasted because the test script sent the starting frame under the wrong name.

## Corner suggestions

Each cross and hook suggestion was run once in `rewrite` mode from its punch frame (seed 2). Kept when the punch in the text is visibly thrown with that hand; footwork often does not show.

| Suggestion | Kept | Seen |
|---|---|---|
| Cross: roll under, left hook | yes | Left hook lands. The roll barely shows. |
| Cross: step back, jab | yes | Steps back, left arm extends. |
| Cross: block left, right hand | yes | Both gloves up, then a right. |
| Hook: step inside, uppercut | no | The punch does not come up from below. |
| Hook: step back, straight right | yes | Right lands. The step back barely shows. |
| Hook: block right, left hook | no | The right hand punches. |

What worked:
- Describe what visibly changes, not the boxing move, and give the opponent's punches a `contained_actions` row.
- Raw captions never brought the viewer's glove into the punch. Counters use `rewrite` mode with a first-person "The viewer's move: …" sentence, and start from the dodge frame.
- Lettering appears on some gloves. It is too small to read in play.
