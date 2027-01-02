import type { Move } from '../dealSteps'

/** Who a deal is waiting on, in the reader's words: "theirs" is the buyer to a seller, and the seller to a buyer. */
export function MoveChip({ move, who }: { move: Move | null; who: 'seller' | 'buyer' }) {
  if (!move) return null
  const words = { yours: 'Your move', theirs: who === 'seller' ? "Buyer's move" : "Seller's move", ours: 'Our move', closed: 'Closed' }
  return <p className={`move move-${move}`}>{words[move]}</p>
}
