export const STONES_PER_OUTCROP = 5;

// Older settlements stored the availability flag alone. Never refill a
// previously exhausted outcrop, even if its final stone is still on the way.
export function stoneStockOf(outcrop) {
  return outcrop.stoneStock === undefined
    ? (outcrop.state === 'EXHAUSTED' ? 0 : STONES_PER_OUTCROP)
    : outcrop.stoneStock;
}

export function takeStone(outcrop) {
  const stock = stoneStockOf(outcrop);
  if (outcrop.state !== 'AVAILABLE' || !Number.isInteger(stock) || stock < 1 || stock > STONES_PER_OUTCROP) {
    throw new Error('an available stone deposit is required');
  }
  outcrop.stoneStock = stock - 1;
}

// The original receipt identifies the last stone. This also covers a worker
// returning with the only stone from a pre-upgrade save.
export function stoneReceiptId(base, remaining) {
  return remaining === 0 ? base : base + ':' + (STONES_PER_OUTCROP - remaining);
}
