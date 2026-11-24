import crypto from "node:crypto";

export function normalizeRoomCode(code: string): string {
  return code.trim().toUpperCase();
}

function getSigningSecret(): string {
  return (
    process.env.HOST_SESSION_SECRET ||
    process.env.PUSHER_SECRET ||
    "escparty-dev-fallback-secret"
  );
}

export function signHostToken(roomCode: string, hostPin: string): string {
  const normalizedCode = normalizeRoomCode(roomCode);
  const hmac = crypto
    .createHmac("sha256", getSigningSecret())
    .update(`${normalizedCode}:${hostPin}`)
    .digest("hex");
  return `${normalizedCode}.${hmac}`;
}

export function verifyHostToken(
  token: string | undefined,
  roomCode: string,
  hostPin: string,
): boolean {
  if (!token) return false;
  const expected = signHostToken(roomCode, hostPin);
  const tokenBuf = Buffer.from(token);
  const expectedBuf = Buffer.from(expected);
  if (tokenBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(tokenBuf, expectedBuf);
}
