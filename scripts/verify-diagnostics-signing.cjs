#!/usr/bin/env node

const { execFileSync } = require('child_process');
const { existsSync } = require('fs');
const path = require('path');

const DIAGNOSTICS_CERT_SHA256 = 'FAC61745DC0903786FB9EDE62A962B399F7348F0BB6F899B8332667591033B9C';
const DIAGNOSTICS_KEYSTORE_PATH = path.resolve(__dirname, '..', 'android', 'app', 'debug.keystore');
const DIAGNOSTICS_KEY_ALIAS = 'androiddebugkey';
const DIAGNOSTICS_KEYSTORE_PASSWORD = 'android';

function normalizeFingerprint(value) {
  return String(value).replace(/[^0-9a-f]/gi, '').toUpperCase();
}

function extractCertificateFingerprint(output) {
  const match = String(output).match(/SHA256:\s*([0-9a-f: -]+)/i);
  return match ? normalizeFingerprint(match[1]) : null;
}

function assertDiagnosticsKeystore({
  filePath = DIAGNOSTICS_KEYSTORE_PATH,
  keyAlias = DIAGNOSTICS_KEY_ALIAS,
  storePassword = DIAGNOSTICS_KEYSTORE_PASSWORD,
  expectedFingerprint = DIAGNOSTICS_CERT_SHA256,
  keytoolPath = 'keytool',
  execFileSyncImpl = execFileSync,
} = {}) {
  if (!existsSync(filePath)) {
    throw new Error(`Keystore de diagnóstico não encontrado: ${filePath}`);
  }

  let output;
  try {
    output = execFileSyncImpl(
      keytoolPath,
      [
        '-J-Duser.language=en',
        '-J-Duser.country=US',
        '-list',
        '-v',
        '-keystore',
        filePath,
        '-storepass',
        storePassword,
        '-alias',
        keyAlias,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (error) {
    throw new Error(`Não foi possível ler o certificado do keystore de diagnóstico: ${error instanceof Error ? error.message : 'erro desconhecido'}`);
  }

  const actualFingerprint = extractCertificateFingerprint(output);
  if (!actualFingerprint) {
    throw new Error('O keystore de diagnóstico não contém um fingerprint SHA-256 legível.');
  }

  const normalizedExpected = normalizeFingerprint(expectedFingerprint);
  if (actualFingerprint !== normalizedExpected) {
    throw new Error(
      `Fingerprint do keystore de diagnóstico diferente: esperado ${normalizedExpected}, encontrado ${actualFingerprint}.`,
    );
  }

  return { filePath, fingerprint: actualFingerprint };
}

if (require.main === module) {
  try {
    const result = assertDiagnosticsKeystore();
    process.stdout.write(`Assinatura diagnóstica validada: ${result.fingerprint}\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  DIAGNOSTICS_CERT_SHA256,
  DIAGNOSTICS_KEYSTORE_PATH,
  assertDiagnosticsKeystore,
  extractCertificateFingerprint,
  normalizeFingerprint,
};
