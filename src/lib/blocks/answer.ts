/**
 * How a typed quiz answer is compared. The build hashes the accepted answers with this
 * (quiz.ts) and the browser hashes what the reader typed with the very same function
 * (src/scripts/practice.ts), so this file must not import anything from node.
 */
const INTEGER = /^([+-]?)(0x[0-9a-f]+|0b[01]+|0o[0-7]+|\d+)$/;

/** `  0x28 `, `40` and `040` are one answer; so are `Stack  Canary` and `stack canary`. */
export function normalizeAnswer(answer: string): string {
  const clean = answer.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
  const integer = INTEGER.exec(clean);
  if (!integer) return clean;
  // Whole numbers are compared by value, whatever base they were written in.
  const value = BigInt(integer[2]);
  return String(integer[1] === '-' ? -value : value);
}
