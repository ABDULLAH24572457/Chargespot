// Standards-based Web Push (RFC 8291/8292). No browser timers are needed for
// background delivery; the local scheduler / Netlify maintenance function sends it.
import { createECDH, createHash, createHmac, createCipheriv, createPrivateKey, sign, randomBytes } from 'node:crypto';

const b64 = value => Buffer.from(value).toString('base64url');
const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
const expand = (key, info, size) => hmac(key, Buffer.concat([Buffer.from(info), Buffer.from([1])])).subarray(0, size);
const allowedHost = host => host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' || host === 'web.push.apple.com' || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com');

export function validateSubscription(subscription) {
  if (!subscription || typeof subscription.endpoint !== 'string' || subscription.endpoint.length > 2048) throw new Error('Invalid push subscription.');
  const url = new URL(subscription.endpoint);
  if (url.protocol !== 'https:' || url.port && url.port !== '443' || url.username || url.password || !allowedHost(url.hostname)) throw new Error('Unsupported push notification provider.');
  const key = Buffer.from(subscription.keys?.p256dh || '', 'base64url'), auth = Buffer.from(subscription.keys?.auth || '', 'base64url');
  if (key.length !== 65 || key[0] !== 4 || auth.length !== 16) throw new Error('Invalid push encryption keys.');
  const probe = createECDH('prime256v1'); probe.generateKeys(); probe.computeSecret(key);
  return { endpoint: url.href, keys: { p256dh: b64(key), auth: b64(auth) } };
}

export function vapidKeys(secret) {
  const pair = createECDH('prime256v1');
  pair.setPrivateKey(createHash('sha256').update('ChargeSpot Web Push v1\0' + secret).digest());
  const pub = pair.getPublicKey();
  return { publicKey: b64(pub), privateKey: createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64(pub.subarray(1, 33)), y: b64(pub.subarray(33)), d: b64(pair.getPrivateKey()) }, format: 'jwk' }) };
}

export function encryptPush(subscription, payload) {
  const receiver = Buffer.from(subscription.keys.p256dh, 'base64url'), auth = Buffer.from(subscription.keys.auth, 'base64url');
  const sender = createECDH('prime256v1'); sender.generateKeys();
  const pub = sender.getPublicKey(), salt = randomBytes(16);
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), receiver, pub]);
  const ikm = expand(hmac(auth, sender.computeSecret(receiver)), keyInfo, 32);
  const prk = hmac(salt, ikm);
  const key = expand(prk, 'Content-Encoding: aes128gcm\0', 16), nonce = expand(prk, 'Content-Encoding: nonce\0', 12);
  const plain = Buffer.from(JSON.stringify(payload));
  if (plain.length > 3000) throw new Error('Push message is too large.');
  const cipher = createCipheriv('aes-128-gcm', key, nonce);
  const encrypted = Buffer.concat([cipher.update(Buffer.concat([plain, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([pub.length]), pub, encrypted]);
}

export async function sendWebPush(subscription, payload, secret, request = fetch) {
  const keys = vapidKeys(secret), endpoint = new URL(subscription.endpoint);
  const header = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64(JSON.stringify({ aud: endpoint.origin, exp: Math.floor(Date.now() / 1000) + 3600, sub: 'https://chargespotproject.netlify.app/' }));
  const unsigned = header + '.' + claims;
  const token = unsigned + '.' + b64(sign('sha256', Buffer.from(unsigned), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' }));
  return request(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000), headers: { Authorization: `vapid t=${token}, k=${keys.publicKey}`, 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '600', Urgency: 'high' }, body: encryptPush(subscription, payload) });
}

export function pendingPush(service) {
  return service.all(`SELECT d.*, p.endpoint, p.p256dh, p.auth, n.title, n.message
    FROM push_deliveries d JOIN push_subscriptions p ON p.id=d.subscription_id
    JOIN notifications n ON n.id=d.notification_id JOIN reservations r ON r.id=d.reservation_id
    JOIN users u ON u.id=r.user_id
    WHERE d.sent_at IS NULL AND d.attempts<5 AND d.retry_at<=? AND r.status='confirmed'
      AND r.start_at=d.start_at AND r.start_at+ r.grace*60000>? AND u.status='active'
    ORDER BY d.id LIMIT 40`, service.clock(), service.now());
}

// Called only after the cloud snapshot wins its conditional write. Failures are
// retried by maintenance; an expired subscription is removed without failing a booking.
export async function deliverPush(jobs, secret, sender = sendWebPush) {
  return Promise.all(jobs.map(async job => {
    try {
      const response = await sender({ endpoint: job.endpoint, keys: { p256dh: job.p256dh, auth: job.auth } }, { title: job.title, body: job.message, tag: `reservation-${job.reservation_id}-${job.start_at}`, url: '/?reservation=' + encodeURIComponent(job.reservation_id) }, secret);
      return { id: job.id, sent: response.ok, expired: [404, 410].includes(response.status), subscription_id: job.subscription_id };
    } catch { return { id: job.id, sent: false, expired: false, subscription_id: job.subscription_id }; }
  }));
}

export function recordPushResults(service, results) {
  service.tx(() => { for (const result of results) {
    if (result.expired) service.run('DELETE FROM push_subscriptions WHERE id=?', result.subscription_id);
    else service.run('UPDATE push_deliveries SET sent_at=?,attempts=attempts+1,retry_at=? WHERE id=?', result.sent ? service.clock() : null, service.clock() + 60000, result.id);
  } });
}
