import { mkdirSync, rmSync, writeFileSync } from 'fs';
import os from 'os';
import path from 'path';

const {
  DIAGNOSTICS_CERT_SHA256,
  assertDiagnosticsKeystore,
  extractCertificateFingerprint,
  normalizeFingerprint,
} = require('@/scripts/verify-diagnostics-signing.cjs') as {
  DIAGNOSTICS_CERT_SHA256: string;
  normalizeFingerprint(value: string): string;
  extractCertificateFingerprint(output: string): string | null;
  assertDiagnosticsKeystore(options: {
    filePath: string;
    execFileSyncImpl?: (...args: unknown[]) => Buffer;
  }): { filePath: string; fingerprint: string };
};

describe('diagnostics signing identity', () => {
  let tempDirectory: string;

  beforeEach(() => {
    tempDirectory = path.join(os.tmpdir(), `frogs-diagnostics-signing-${Date.now()}-${Math.random()}`);
    mkdirSync(tempDirectory, { recursive: true });
  });

  afterEach(() => {
    rmSync(tempDirectory, { recursive: true, force: true });
  });

  it('normalizes keytool fingerprints before comparison', () => {
    expect(normalizeFingerprint('fa:c6 17-45')).toBe('FAC61745');
  });

  it('extracts the SHA-256 certificate fingerprint from keytool output', () => {
    expect(extractCertificateFingerprint('Owner: CN=Android Debug\n\t SHA256: FA:C6:17:45\n')).toBe('FAC61745');
    expect(extractCertificateFingerprint('Owner: CN=Android Debug')).toBeNull();
  });

  it('rejects a missing diagnostics keystore', () => {
    expect(() =>
      assertDiagnosticsKeystore({
        filePath: path.join(tempDirectory, 'missing.keystore'),
      }),
    ).toThrow(/keystore.*não encontrado/i);
  });

  it('rejects a keystore signed by a different certificate', () => {
    const keystorePath = path.join(tempDirectory, 'diagnostics.keystore');
    writeFileSync(keystorePath, 'fixture');

    expect(() =>
      assertDiagnosticsKeystore({
        filePath: keystorePath,
        execFileSyncImpl: () => Buffer.from('SHA256: 00:11:22:33\n'),
      }),
    ).toThrow(/fingerprint.*diferente/i);
  });

  it('accepts only the pinned diagnostics certificate', () => {
    const keystorePath = path.join(tempDirectory, 'diagnostics.keystore');
    writeFileSync(keystorePath, 'fixture');

    expect(
      assertDiagnosticsKeystore({
        filePath: keystorePath,
        execFileSyncImpl: () => Buffer.from(`SHA256: ${DIAGNOSTICS_CERT_SHA256.match(/.{2}/g)?.join(':')}\n`),
      }),
    ).toEqual({
      filePath: keystorePath,
      fingerprint: DIAGNOSTICS_CERT_SHA256,
    });
  });
});
