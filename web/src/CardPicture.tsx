import { useState } from 'react'

/**
 * A card's picture in a list, where its name is beside it: decoration to a screen reader. A card's shape holds the place
 * when there's no photo yet, or its link has stopped working.
 */
export function CardPicture({ src }: { src?: string | null }) {
  // The link that failed, not just that one did: a refresh brings a new one.
  const [broken, setBroken] = useState<string | null>(null)
  if (!src || broken === src) return <span className="card-picture card-picture-empty" aria-hidden="true" />
  return <img className="card-picture" src={src} alt="" loading="lazy" onError={() => setBroken(src)} />
}
