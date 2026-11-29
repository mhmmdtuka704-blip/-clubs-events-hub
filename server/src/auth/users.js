// Every query is parameterized. Only findCredentialsByEmail and findPasswordHash read the hash,
// and neither result is ever sent to a client.
const PUBLIC_COLUMNS = 'id, name, email';

export const UNIQUE_VIOLATION = '23505';
export const FOREIGN_KEY_VIOLATION = '23503';

export function toPublicUser(row) {
  return { id: row.id, name: row.name, email: row.email };
}

export async function createUser(db, { name, email, passwordHash }) {
  const { rows } = await db.query(
    `INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING ${PUBLIC_COLUMNS}`,
    [name, email, passwordHash],
  );
  return rows[0];
}

export async function findUserById(db, id) {
  const { rows } = await db.query(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

// Compares lower(email) so the unique index on lower(email) serves the lookup.
export async function findCredentialsByEmail(db, email) {
  const { rows } = await db.query(
    `SELECT ${PUBLIC_COLUMNS}, password_hash AS "passwordHash" FROM users WHERE lower(email) = lower($1)`,
    [email],
  );
  return rows[0] ?? null;
}

export async function findPasswordHash(db, id) {
  const { rows } = await db.query(
    'SELECT password_hash AS "passwordHash" FROM users WHERE id = $1',
    [id],
  );
  return rows[0]?.passwordHash ?? null;
}

// A field that is not sent stays as it was.
export async function updateUser(db, id, { name = null, email = null }) {
  const { rows } = await db.query(
    `UPDATE users SET name = COALESCE($2, name), email = COALESCE($3, email), updated_at = now()
     WHERE id = $1 RETURNING ${PUBLIC_COLUMNS}`,
    [id, name, email],
  );
  return rows[0] ?? null;
}

export async function deleteUser(db, id) {
  const { rowCount } = await db.query('DELETE FROM users WHERE id = $1', [id]);
  return rowCount > 0;
}
