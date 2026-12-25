import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  TURNIX_DEFAULT_TTL_SECONDS,
  TURNIX_ICE_ENDPOINT,
  TurnixUpstreamError,
  requestTurnixIceCredentials,
} from './turnixService.ts';
import { verifyFirebaseJwtWithCerts } from './firebaseTokenVerify.ts';
import {
  isCredentialExpiringSoon,
  normalizeBackendUrl,
  resolveBackendBaseUrl,
} from '../game/net/turnClient.ts';
import { buildDynamicIceConfig } from '../game/net/iceConfig.ts';

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function createSignedJwt(
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  kid = 'test-key-1'
): string {
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid }));
  const body = toBase64Url(JSON.stringify(payload));
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${body}`);
  signer.end();
  const signature = toBase64Url(signer.sign(privateKey));
  return `${header}.${body}.${signature}`;
}

test('requestTurnixIceCredentials calls Turnix with Bearer token and 3600s TTL', async () => {
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        iceServers: [
          { urls: ['stun:stun.turnix.io:3478'] },
          {
            urls: ['turn:eu.turnix.io:3478?transport=udp', 'turns:eu.turnix.io:5349?transport=tcp'],
            username: 'ephemeral-user',
            credential: 'ephemeral-password',
          },
          { urls: ['javascript:alert(1)'] },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const result = await requestTurnixIceCredentials({
    token: 'secret-turnix-token-123',
    room: 'ROOM42',
    initiatorClient: 'uid-host',
    receiverClient: 'uid-guest',
    clientIp: '203.0.113.9, 10.0.0.1',
    fetchImpl: mockFetch,
  });

  assert.equal(capturedUrl, TURNIX_ICE_ENDPOINT);
  assert.equal(capturedInit?.method, 'POST');
  const headers = capturedInit?.headers as Record<string, string>;
  assert.equal(headers.Authorization, 'Bearer secret-turnix-token-123');
  assert.equal(headers['X-TURN-CLIENT-IP'], '203.0.113.9');
  const reqBody = JSON.parse(String(capturedInit?.body)) as Record<string, unknown>;
  assert.equal(reqBody.ttl, TURNIX_DEFAULT_TTL_SECONDS);
  assert.equal(reqBody.ttl, 3600);
  assert.equal(reqBody.room, 'ROOM42');

  assert.equal(result.provider, 'turnix');
  assert.equal(result.ttl, 3600);
  assert.equal(result.expiresAtMs, result.fetchedAtMs + 3_600_000);
  // Invalid javascript: URI must be stripped out
  assert.equal(result.iceServers.length, 2);
  assert.equal(result.iceServers[1]?.username, 'ephemeral-user');
});

test('requestTurnixIceCredentials never leaks token in error messages', async () => {
  const secret = 'super-secret-turnix-token-999';
  const mockFetch: typeof fetch = async () =>
    new Response('Unauthorized', { status: 401 });

  await assert.rejects(
    () =>
      requestTurnixIceCredentials({
        token: secret,
        fetchImpl: mockFetch,
      }),
    (err: unknown) => {
      assert.ok(err instanceof TurnixUpstreamError);
      assert.equal(err.code, 'TURNIX_AUTH_FAILED');
      assert.equal(err.message.includes(secret), false);
      return true;
    }
  );
});

test('verifyFirebaseJwtWithCerts accepts valid verified Firebase JWT and rejects invalid ones', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  const privObj = crypto.createPrivateKey(privateKey);
  const projectId = 'careful-zone-t4dh4';
  const nowSec = 1_750_000_000;
  const certs = { 'test-key-1': publicKey };

  const validToken = createSignedJwt(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'firebase-uid-123',
      email: 'player@example.com',
      email_verified: true,
      iat: nowSec - 60,
      auth_time: nowSec - 120,
      exp: nowSec + 3600,
    },
    privObj
  );

  const verified = verifyFirebaseJwtWithCerts(validToken, certs, projectId, nowSec);
  assert.equal(verified.uid, 'firebase-uid-123');
  assert.equal(verified.emailVerified, true);

  const expiredToken = createSignedJwt(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'firebase-uid-123',
      email_verified: true,
      iat: nowSec - 4000,
      auth_time: nowSec - 4000,
      exp: nowSec - 10,
    },
    privObj
  );
  assert.throws(() => verifyFirebaseJwtWithCerts(expiredToken, certs, projectId, nowSec), /expired/i);

  const unverifiedToken = createSignedJwt(
    {
      aud: projectId,
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'firebase-uid-123',
      email_verified: false,
      iat: nowSec - 60,
      auth_time: nowSec - 60,
      exp: nowSec + 3600,
    },
    privObj
  );
  assert.throws(
    () => verifyFirebaseJwtWithCerts(unverifiedToken, certs, projectId, nowSec),
    /Verified email/i
  );

  const wrongAudToken = createSignedJwt(
    {
      aud: 'other-project',
      iss: `https://securetoken.google.com/${projectId}`,
      sub: 'firebase-uid-123',
      email_verified: true,
      iat: nowSec - 60,
      auth_time: nowSec - 60,
      exp: nowSec + 3600,
    },
    privObj
  );
  assert.throws(
    () => verifyFirebaseJwtWithCerts(wrongAudToken, certs, projectId, nowSec),
    /audience/i
  );
});

test('turnClient URL resolution and 5-minute pre-expiry refresh check', () => {
  assert.equal(normalizeBackendUrl('https://cp2-turn.example.com/'), 'https://cp2-turn.example.com');
  assert.equal(normalizeBackendUrl('http://evil.example.com'), null);
  assert.equal(normalizeBackendUrl('http://10.0.2.2:3000'), 'http://10.0.2.2:3000');

  const resolvedCustom = resolveBackendBaseUrl('https://api.cp2.id', 'https://env.cp2.id');
  assert.equal(resolvedCustom.baseUrl, 'https://api.cp2.id');

  const resolvedEnv = resolveBackendBaseUrl('', 'https://env.cp2.id/');
  assert.equal(resolvedEnv.baseUrl, 'https://env.cp2.id');

  const baseNow = 1_000_000;
  assert.equal(
    isCredentialExpiringSoon({ expiresAtMs: baseNow + 3_600_000 }, baseNow),
    false
  );
  assert.equal(
    isCredentialExpiringSoon({ expiresAtMs: baseNow + 250_000 }, baseNow),
    true
  );
});

test('buildDynamicIceConfig merges Turnix credentials with relay override support', () => {
  const cfg = buildDynamicIceConfig({
    dynamicIceServers: [
      { urls: 'stun:stun.turnix.io:3478' },
      { urls: ['turn:sg.turnix.io:3478'], username: 'u1', credential: 'p1' },
    ],
    forceRelayOverride: true,
  });

  assert.equal(cfg.source, 'turnix');
  assert.equal(cfg.hasTurnServer, true);
  assert.equal(cfg.iceTransportPolicy, 'relay');
  assert.ok(cfg.turnUrls.includes('turn:sg.turnix.io:3478'));
  assert.ok(cfg.iceServers.length >= 4);
});
