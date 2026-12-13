import type { Mark } from '../engine/fight'

/**
 * Fires each mark once, in order, as media time passes it — even if frames were skipped.
 * Make a new one for every cut.
 */
export function createMarkTracker(marks: [Mark, number][]): (mediaTime: number) => Mark[] {
  const pending = [...marks].sort((a, b) => a[1] - b[1])
  return (mediaTime) => {
    const due: Mark[] = []
    while (pending[0] && mediaTime >= pending[0][1]) due.push((pending.shift() as [Mark, number])[0])
    return due
  }
}
