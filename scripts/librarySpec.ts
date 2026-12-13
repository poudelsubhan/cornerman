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
  { from: 0, to: 0.5, text: 'The yellow glove fills the frame.' },
  { from: 0.5, to: 1.5, text: 'The view jolts back and tilts up.', camera: ['dolly_backward', 'tilt_up'] },
  { from: 1.5, to: 5, text: 'The view steadies on him resetting in guard.' },
]

const dodge = (first: CaptionEvent, stretchedText: string, recover: string): CaptionEvent[] => [
  first,
  { from: 0.7, to: 1.8, text: stretchedText },
  { from: 1.8, to: 5, text: recover },
]

const counter = (strike: string): CaptionEvent[] => [
  { from: 0, to: 0.6, text: strike },
  { from: 0.6, to: 2, text: 'His head turns and he stumbles back two steps.' },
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
      { from: 0, to: 0.7, text: 'The view drops and his glove sweeps overhead.', camera: ['dolly_down'] },
      'The view rises. He is stretched forward, his chin open.',
      RECOVER,
    ),
  },
  'counter-jab': {
    startsFrom: 'dodge-jab',
    events: counter("The viewer's right red glove drives from the lower right onto his cheek."),
  },
  'counter-cross': {
    startsFrom: 'dodge-cross',
    events: counter("The viewer's left red glove drives from the lower left onto his cheek."),
  },
  'counter-hook': {
    startsFrom: 'dodge-hook',
    events: counter("The viewer's red glove rises in an uppercut to his chin as the view comes up."),
  },
  win: {
    startsFrom: 'guard',
    events: [
      { from: 0, to: 1, text: 'A red glove lands on his jaw.' },
      { from: 1, to: 3, text: 'His legs give and he drops to the canvas.' },
      { from: 3, to: 5, text: 'The view looks down at him sitting on the canvas.', camera: ['tilt_down'] },
    ],
  },
  lose: {
    startsFrom: 'guard',
    events: [
      { from: 0, to: 0.6, text: 'A yellow glove fills the frame.' },
      { from: 0.6, to: 2.5, text: 'The view falls backward.', camera: ['dolly_backward', 'tilt_up'] },
      { from: 2.5, to: 5, text: 'It looks straight up at the arena light.' },
    ],
  },
}

export function captionFor(clip: LibraryClipId): string {
  const { startsFrom, events } = LIBRARY_SPEC[clip]
  return libraryCaption({ initialFrame: INITIAL_FRAME[startsFrom], events })
}
