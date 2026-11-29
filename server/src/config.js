export function readDatabaseUrl(env = process.env) {
  const value = env.DATABASE_URL?.trim();
  try {
    const url = new URL(value);
    if (
      ['postgres:', 'postgresql:'].includes(url.protocol) &&
      url.hostname &&
      url.pathname.length > 1
    )
      return value;
  } catch {
    // Report the variable name without including its credentials.
  }
  throw new Error('DATABASE_URL must be a PostgreSQL connection URL with a database name.');
}

export function readConfig(env = process.env) {
  const databaseUrl = readDatabaseUrl(env);
  const port = Number(env.PORT ?? 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('PORT must be an integer from 1 to 65535.');

  const allowedOrigins = (env.CLIENT_ORIGINS ?? 'http://127.0.0.1:5173,http://localhost:5173')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((origin) => {
      try {
        const url = new URL(origin);
        if (['http:', 'https:'].includes(url.protocol) && url.origin === origin) return origin;
      } catch {
        // Report a generic setup error for invalid URLs.
      }
      throw new Error('CLIENT_ORIGINS must contain exact HTTP origins without paths or wildcards.');
    });
  const timeZone = env.APP_TIME_ZONE?.trim() || 'Asia/Beirut';
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    throw new Error('APP_TIME_ZONE must be a valid time zone.');
  }
  const jwtSecret = env.JWT_SECRET?.trim();
  if (!jwtSecret || Buffer.byteLength(jwtSecret) < 32)
    throw new Error('JWT_SECRET must be at least 32 bytes.');

  return {
    host: env.HOST?.trim() || '127.0.0.1',
    port,
    databaseUrl,
    allowedOrigins,
    timeZone,
    jwtSecret,
  };
}
