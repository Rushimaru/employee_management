import crypto from 'node:crypto';

/**
 * Hash a password using PBKDF2-HMAC-SHA256 (180,000 iterations),
 * matching the existing MongoDB admin_auth schema.
 */
export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto
    .pbkdf2Sync(String(password), salt, 180000, 32, 'sha256')
    .toString('hex');
  return { salt, hash };
}

export function verifyPassword(password, record) {
  if (!record || !record.salt || !record.hash) {
    return false;
  }
  const gotHex = crypto
    .pbkdf2Sync(String(password), String(record.salt), 180000, 32, 'sha256')
    .toString('hex');
  const gotBuf = Buffer.from(gotHex, 'utf8');
  const expBuf = Buffer.from(String(record.hash), 'utf8');
  if (gotBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(gotBuf, expBuf);
}

export function generateToken(numBytes = 32) {
  return crypto.randomBytes(numBytes).toString('base64url');
}

export function hashToken(token) {
  return crypto.createHash('sha256').update(String(token || ''), 'utf8').digest('hex');
}

export function verifyTokenHash(token, expectedHash) {
  if (!token || !expectedHash) {
    return false;
  }
  const got = Buffer.from(hashToken(token), 'utf8');
  const exp = Buffer.from(String(expectedHash), 'utf8');
  if (got.length !== exp.length) {
    return false;
  }
  return crypto.timingSafeEqual(got, exp);
}

export function signAdminJwt(payload, secret, ttlSeconds = 86400) {
  const body = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const signingInput = `${headerB64}.${payloadB64}`;
  const sigB64 = crypto
    .createHmac('sha256', String(secret))
    .update(signingInput, 'ascii')
    .digest('base64url');
  return `${signingInput}.${sigB64}`;
}

export function verifyAdminJwt(token, secret) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) {
      return null;
    }
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = crypto
      .createHmac('sha256', String(secret))
      .update(signingInput, 'ascii')
      .digest();
    const gotSig = Buffer.from(sigB64, 'base64url');
    if (gotSig.length !== expectedSig.length || !crypto.timingSafeEqual(gotSig, expectedSig)) {
      return null;
    }
    const data = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (Number(data.exp || 0) < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return data;
  } catch {
    return null;
  }
}

export function sanitizeUsername(username) {
  const cleaned = String(username || '')
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+|[._]+$/g, '');
  return cleaned || 'unknown_user';
}

export function getStudioTimeZone() {
  return process.env.STUDIO_TIMEZONE || 'Asia/Kolkata';
}

export function formatIsoInStudioZone(ms = Date.now(), timeZone = getStudioTimeZone()) {
  const d = new Date(ms);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(d);
    const map = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    if (map.year && map.month && map.day && map.hour && map.minute && map.second) {
      return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}`;
    }
  } catch {
    // Fallback to local time if invalid timezone env is configured
  }
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
  );
}

export function nowIsoSeconds() {
  return formatIsoInStudioZone(Date.now());
}
