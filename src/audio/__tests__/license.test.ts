import { describe, expect, it } from 'vitest';
import { validateIctcLicenseKey, verifyEd25519LicenseToken } from '../ictcSystem';

describe('ICTC License & Ed25519 Cryptography', () => {
  it('validates official ICTC Pro and Trial keys and rejects invalid ones', () => {
    expect(validateIctcLicenseKey('ICTC-TRIAL-2026-PRO').valid).toBe(true);
    expect(validateIctcLicenseKey('ICTC-PRO-2026-STUDIO').plan).toBe('pro');
    expect(validateIctcLicenseKey('INVALID-KEY-0000').valid).toBe(false);
    expect(validateIctcLicenseKey('').valid).toBe(false);
  });

  it('verifies real Ed25519-signed license tokens and rejects tampered signatures', async () => {
    const kp = await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify']);
    const spki = new Uint8Array(await crypto.subtle.exportKey('spki', kp.publicKey));
    const pubB64 = btoa(String.fromCharCode(...spki));

    const payloadJson = JSON.stringify({ holder: 'MC VTV Pro', plan: 'pro', expiresAt: '2028-01-01' });
    const payloadB64 = btoa(payloadJson);
    const sig = new Uint8Array(
      await crypto.subtle.sign('Ed25519', kp.privateKey, new TextEncoder().encode(payloadB64))
    );
    const sigB64 = btoa(String.fromCharCode(...sig));

    const validToken = `ICTC-SIG.${payloadB64}.${sigB64}`;
    const res = await verifyEd25519LicenseToken(validToken, pubB64);
    expect(res.valid).toBe(true);
    expect(res.holder).toBe('MC VTV Pro');
    expect(res.plan).toBe('pro');

    // Tampered payload must fail cryptographic verification
    const tampered = `ICTC-SIG.${btoa(JSON.stringify({ holder: 'Hacker', plan: 'pro' }))}.${sigB64}`;
    const badRes = await verifyEd25519LicenseToken(tampered, pubB64);
    expect(badRes.valid).toBe(false);
  });
});
