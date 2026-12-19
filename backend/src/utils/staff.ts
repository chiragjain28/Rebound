/**
 * Resolve a guaranteed-valid Staff.username from candidate values against the database.
 * Prevents Visit_staffUsername_fkey failures when a request or stale payload carries a
 * removed/legacy username (e.g. post-cutover cleanup where only admin/user exist).
 */
export async function resolveValidStaffUsername(
  db: any,
  ...candidates: Array<string | null | undefined>
): Promise<string> {
  const normalized = candidates
    .map((c) => (typeof c === 'string' ? c.trim().toLowerCase() : ''))
    .filter(Boolean);

  for (const candidate of normalized) {
    const match = await db.staff.findUnique({
      where: { username: candidate },
      select: { username: true }
    });
    if (match) return match.username;
  }

  const fallback = await db.staff.findFirst({
    orderBy: { id: 'asc' },
    select: { username: true }
  });

  if (!fallback) {
    throw new Error('No staff accounts exist in the database. Please log in or seed staff first.');
  }

  return fallback.username;
}
