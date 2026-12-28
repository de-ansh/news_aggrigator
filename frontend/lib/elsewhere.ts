/**
 * Whether the server's progress came from reading on another device: a different place, saved after this device last
 * moved (or opened the book). `since` is this device's clock and `updatedAt` the saving device's, so a skew of a few
 * seconds between devices only matters when both read within those seconds.
 */
export function readElsewhere(server: { position: string; updatedAt: string } | null, mine: { position: string | null; since: number }): boolean {
  return server !== null && server.position !== mine.position && Date.parse(server.updatedAt) > mine.since;
}
