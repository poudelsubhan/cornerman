/** How each punch is named on screen. */
import type { AttackId, Defence } from '../shared/contracts'

export const PUNCH: Record<
  AttackId,
  { title: string; word: string; tell: string; watch: string; answer: string }
> = {
  jab: {
    title: 'Jab',
    word: 'jab',
    tell: 'Left shoulder: jab',
    watch: 'left shoulder',
    answer: 'slip right',
  },
  cross: {
    title: 'Right hand',
    word: 'right hand',
    tell: 'Right shoulder: right hand',
    watch: 'right shoulder',
    answer: 'slip left',
  },
  hook: { title: 'Hook', word: 'hook', tell: 'Left elbow: hook', watch: 'left elbow', answer: 'duck' },
}

export const DID: Record<Defence, string> = {
  slipLeft: 'slipped left',
  slipRight: 'slipped right',
  duck: 'ducked',
}
