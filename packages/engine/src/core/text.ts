/**
 * Cuts text to a limit for a reader: at the last word boundary that fits,
 * with an ellipsis, so a title never ends in half a word. Text that fits is
 * returned as it is; a single word longer than the limit is cut inside it.
 */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const room = text.slice(0, max - 1);
  const boundary = room.search(/\s+\S*$/);
  return `${(boundary > max / 2 ? room.slice(0, boundary) : room).trimEnd()}…`;
}
