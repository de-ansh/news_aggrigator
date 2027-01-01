/** A database id from a URL: digits only, within Postgres int range, else null (so the route can answer 404, not 500). */
export function positiveId(raw: string): number | null {
  if (!/^[1-9]\d{0,9}$/.test(raw)) return null;
  const id = Number(raw);
  return id <= 2_147_483_647 ? id : null;
}
