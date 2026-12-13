import { useLayoutEffect, useRef } from 'react'

/** Puts an element made outside React, such as the fight video or the camera, on the page. */
export function Host({ node }: { node: HTMLElement }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    ref.current?.append(node)
    return () => node.remove() // React may hand this box to another element next
  }, [node])
  return <div ref={ref} style={{ display: 'contents' }} />
}
