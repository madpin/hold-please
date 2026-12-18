// Dampness visibility across edits to the fuel blend.
export function dampnessVisible(wood: number, previous?: boolean): boolean {
  // Subtracting decimal blend fractions from one can leave a one-ULP residue.
  const threshold = previous === false ? 0.15 : 0.1;
  return wood > threshold + Number.EPSILON;
}
