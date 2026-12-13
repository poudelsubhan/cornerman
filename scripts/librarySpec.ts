// The fight library: what each clip starts from and what happens in it.
import { type CaptionEvent, libraryCaption } from '../server/prompts'
import type { AttackId, LibraryClipId } from '../shared/contracts'

/** `guard` is frames/guard.png, an attack is frames/<attack>.png, `dodge-x` is that clip at counterAt. */
export type StartingPoint = 'guard' | AttackId | `dodge-${AttackId}`

const punching = (glove: string) =>
  `The bald, red-bearded opponent in emerald green trunks is mid-punch, his ${glove} yellow glove driving straight toward the viewer, the viewer's two red gloves at the bottom edge.`
const stretched =
  "The bald, red-bearded opponent in emerald green trunks is stretched forward after missing, his chin open, the viewer's two red gloves at the bottom edge."

const INITIAL_FRAME: Record<StartingPoint, string> = {
  guard:
    "The bald, red-bearded opponent in emerald green trunks stands facing the viewer in a tight guard, bright yellow gloves up by his chin, the viewer's two red gloves at the bottom edge, the dark ring and crowd behind him.",
  jab: punching('left'),
  cross: punching('right'),
  hook: "The bald, red-bearded opponent in emerald green trunks is swinging a wide left hook, his yellow glove arcing in from the right of the frame, the viewer's two red gloves at the bottom edge.",
  'dodge-jab': stretched,
  'dodge-cross': stretched,
  'dodge-hook': stretched,
}

/** A punch at the camera has to be told as what visibly changes, or the model only raises the glove. */
const tell = (
  loadUp: string,
  punch: string,
  action: string,
  back: string,
  loadAction?: string,
): CaptionEvent[] => [
  { from: 0, to: 1.2, text: 'He bounces in guard.' },
  { from: 1.2, to: 2.2, text: loadUp, ...(loadAction && { action: loadAction }) },
  { from: 2.2, to: 3, text: punch, action },
  { from: 3, to: 5, text: back },
]

const hit: CaptionEvent[] = [
  {
    from: 0,
    to: 0.6,
    text: 'The yellow glove rushes into the camera and grows huge until it covers the whole frame.',
    action: 'punches straight into the camera.',
  },
  {
    from: 0.6,
    to: 1.5,
    text: 'The view jolts back and tilts up toward the arena lights.',
    camera: ['dolly_backward', 'tilt_up'],
  },
  { from: 1.5, to: 5, text: 'The view comes down and steadies on him in guard.' },
]

const dodge = (first: CaptionEvent, stretchedText: string, recover: string): CaptionEvent[] => [
  first,
  { from: 0.7, to: 1.8, text: stretchedText },
  { from: 1.8, to: 5, text: recover },
]

const counter = (strike: string): CaptionEvent[] => [
  { from: 0, to: 0.8, text: strike, action: 'is punched in the face and his head snaps back.' },
  { from: 0.8, to: 2, text: 'His head snaps back and he stumbles backward, growing smaller in the frame.' },
  { from: 2, to: 5, text: 'He shakes it off and lifts his guard.' },
]

const OPEN_CHIN = 'He is stretched forward, his chin open.'
const RECOVER = 'He recovers into guard.'

export const LIBRARY_SPEC: Record<LibraryClipId, { startsFrom: StartingPoint; events: CaptionEvent[] }> = {
  guard: {
    startsFrom: 'guard',
    events: [
      {
        from: 0,
        to: 5,
        text: 'He bounces lightly on his toes in a tight guard, eyes on the viewer, throwing nothing.',
      },
    ],
  },
  intro: {
    startsFrom: 'guard',
    events: [
      { from: 0, to: 2, text: 'He taps his yellow gloves together twice.' },
      { from: 2, to: 5, text: 'He nods once and settles into his guard.' },
    ],
  },
  // Screen sides only: naming his left and right as well made the model load the wrong arm.
  'tell-jab': {
    startsFrom: 'guard',
    events: tell(
      'Only the glove on the right side of the frame moves. He pulls it out wide to the right, away from his face at shoulder height, and holds it there. The glove on the left side of the frame stays pressed still against his chin.',
      'From out wide on the right side of the frame, that same glove drives straight into the camera. It rushes forward and grows huge until it fills the middle of the frame. The glove on the left side of the frame never leaves his chin.',
      'punches the camera with the glove on the right side of the frame, that arm fully extended.',
      'He pulls the arm back, the glove shrinking away from the camera, and returns to guard.',
      'draws the glove on the right side of the frame out wide to the right, keeping the other glove against his chin.',
    ),
  },
  'tell-cross': {
    startsFrom: 'guard',
    events: tell(
      'He turns his right shoulder back and cocks the yellow glove on the left side of the frame beside his jaw, and holds it there.',
      'He rotates his body and extends his right arm fully, driving that yellow glove straight into the camera. The glove rushes forward and grows huge until it fills the middle of the frame.',
      'punches the camera with a fully extended straight right hand.',
      'He pulls the arm back, the glove shrinking away from the camera, and returns to guard.',
    ),
  },
  'tell-hook': {
    startsFrom: 'guard',
    events: tell(
      'He sinks and lifts the elbow on the right side of the frame out wide, and holds it there.',
      'He swings that yellow glove in a wide arc from the right into the camera. The glove rushes forward and grows huge until it fills the middle of the frame.',
      'swings the glove on the right side of the frame in a wide hook into the camera.',
      'He pulls the arm back, the glove shrinking away from the camera, and returns to guard.',
    ),
  },
  'hit-jab': { startsFrom: 'jab', events: hit },
  'hit-cross': { startsFrom: 'cross', events: hit },
  'hit-hook': { startsFrom: 'hook', events: hit },
  'dodge-jab': {
    startsFrom: 'jab',
    events: dodge(
      {
        from: 0,
        to: 0.7,
        text: 'The view slides right and his arm shoots past the left edge of the frame.',
        camera: ['track_right'],
      },
      OPEN_CHIN,
      RECOVER,
    ),
  },
  'dodge-cross': {
    startsFrom: 'cross',
    events: dodge(
      {
        from: 0,
        to: 0.7,
        text: 'The view slides left and his arm shoots past the right edge of the frame.',
        camera: ['track_left'],
      },
      OPEN_CHIN,
      RECOVER,
    ),
  },
  'dodge-hook': {
    startsFrom: 'hook',
    events: dodge(
      {
        from: 0,
        to: 0.7,
        text: 'The view drops low. His yellow glove sweeps from right to left across the top of the frame, high above, and misses.',
        action: 'swings a wide hook over the top of the camera and misses.',
        camera: ['dolly_down'],
      },
      'The view rises. He is stretched forward, his chin open.',
      RECOVER,
    ),
  },
  'counter-jab': {
    startsFrom: 'dodge-jab',
    events: counter(
      "The viewer's red glove on the right side of the frame flies forward and smashes into the middle of his face.",
    ),
  },
  'counter-cross': {
    startsFrom: 'dodge-cross',
    events: counter(
      "The viewer's red glove on the left side of the frame flies forward and smashes into the middle of his face.",
    ),
  },
  'counter-hook': {
    startsFrom: 'dodge-hook',
    events: counter(
      "The view comes up and the viewer's red glove shoots up from the bottom of the frame and smashes into his chin.",
    ),
  },
  win: {
    startsFrom: 'guard',
    events: [
      {
        from: 0,
        to: 1,
        text: "The viewer's red glove shoots up from the bottom of the frame into his chin and his head snaps back.",
      },
      { from: 1, to: 3, text: 'His legs give and he drops to the canvas.' },
      { from: 3, to: 5, text: 'The view looks down at him sitting on the canvas.', camera: ['tilt_down'] },
    ],
  },
  lose: {
    startsFrom: 'guard',
    events: [
      {
        from: 0,
        to: 1.2,
        text: 'He drives a yellow glove straight into the camera. It rushes forward and grows huge until it fills the whole frame.',
        action: 'punches the camera with a fully extended straight right hand.',
      },
      { from: 1.2, to: 3, text: 'The view falls backward.', camera: ['dolly_backward', 'tilt_up'] },
      { from: 3, to: 5, text: 'It looks straight up at the arena light.' },
    ],
  },
}

/** Plain prompts for `--rewrite`, where the raw captions cannot bring the viewer's glove into frame. */
const counterMove = (move: string) =>
  `First-person view through a boxer's own eyes, continuing from this exact moment. The viewer wears red gloves. The opponent, a man with a shaved head, red beard, green trunks and yellow gloves, has just missed and is wide open. The viewer's move: ${move}. Show the move and what physically happens to both fighters, in one continuous shot at normal speed. Televised sport, padded gloves, no blood, no text.`
export const REWRITE_PROMPT: Partial<Record<LibraryClipId, string>> = {
  'counter-cross': counterMove('I throw a hard straight right that lands on his face'),
  'counter-hook': counterMove('I throw a hard straight right that lands on his face'),
}

export function captionFor(clip: LibraryClipId): string {
  const { startsFrom, events } = LIBRARY_SPEC[clip]
  return libraryCaption({ initialFrame: INITIAL_FRAME[startsFrom], events })
}

/** The jab is the cross mirrored: its generated wind-up was too weak to read. */
export function sourceOf(clip: LibraryClipId): LibraryClipId {
  return clip.endsWith('-jab') ? (clip.replace('-jab', '-cross') as LibraryClipId) : clip
}

/** The seed of the take used for each generated clip. docs/library-takes.md says why. */
export const CHOSEN: Partial<Record<LibraryClipId, number>> = {
  guard: 1,
  intro: 1,
  'tell-cross': 2,
  'tell-hook': 1,
  'hit-cross': 2,
  'hit-hook': 2,
  'dodge-cross': 1,
  'dodge-hook': 2,
  'counter-cross': 7,
  'counter-hook': 5,
  win: 2,
  lose: 2,
}

/** Seconds, read from 24 fps sheets of the chosen takes. counterAt is on the dodge clip. */
export const MARKS: Partial<
  Record<'cross' | 'hook', { tellAt: number; decideAt: number; counterAt: number }>
> = {
  cross: { tellAt: 1.35, decideAt: 2.75, counterAt: 1.2 },
  hook: { tellAt: 1.1, decideAt: 2.42, counterAt: 1.5 },
}

/** Where each generated clip stops. Result clips end once he is back in guard. */
export const ENDS: Partial<Record<LibraryClipId, number>> = {
  'dodge-hook': 3,
  'counter-cross': 3,
  'counter-hook': 3,
}

/** A later start, where the first second has nothing happening. The rest start at 0.083. */
export const STARTS: Partial<Record<LibraryClipId, number>> = { 'counter-cross': 0.5, 'counter-hook': 1 }
