import { useEffect, useRef } from 'react'

/** Moves focus to the element when it appears: the screen's main action or its heading. */
export function useFocus<T extends HTMLElement>(when: unknown = true) {
  const ref = useRef<T>(null)
  useEffect(() => {
    if (when) ref.current?.focus()
  }, [when])
  return ref
}
