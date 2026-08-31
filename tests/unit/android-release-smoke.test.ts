import { readFileSync } from 'fs';
import path from 'path';

const repoRoot = path.resolve(__dirname, '../..');

const readRepoFile = (relativePath: string) => readFileSync(path.join(repoRoot, relativePath), 'utf8');

describe('Android release smoke gate', () => {
  it('builds release APKs with the production environment and arm64 ABI', () => {
    const packageJson = JSON.parse(readRepoFile('package.json')) as { scripts?: Record<string, string> };
    const releaseScript = packageJson.scripts?.['android:apk:release'] ?? '';

    expect(releaseScript).toContain('NODE_ENV=production');
    expect(releaseScript).toContain('-PreactNativeArchitectures=arm64-v8a');
    expect(releaseScript).not.toContain('x86_64');
    expect(releaseScript).toContain('assembleRelease');
  });

  it('keeps the diagnostic APK separate from normal release artifacts', () => {
    const packageJson = JSON.parse(readRepoFile('package.json')) as { scripts?: Record<string, string> };
    const releaseScript = packageJson.scripts?.['android:apk:release'] ?? '';
    const diagnosticsScript = packageJson.scripts?.['android:apk:diagnostics'] ?? '';

    expect(diagnosticsScript).toContain('EXPO_PUBLIC_FROGS_DIAGNOSTICS=1');
    expect(diagnosticsScript).toContain('outputs/apk/diagnostics');
    expect(diagnosticsScript).toContain('assembleDiagnostics');
    expect(diagnosticsScript).not.toContain('assembleRelease');
    expect(diagnosticsScript).toContain('verify-diagnostics-signing.cjs');
    expect(diagnosticsScript).not.toContain('FROG_UPLOAD_');
    expect(releaseScript).not.toContain('EXPO_PUBLIC_FROGS_DIAGNOSTICS');
  });

  it('uses a dedicated diagnostics build type with the stable debug signing identity', () => {
    const buildGradle = readRepoFile('android/app/build.gradle');

    expect(buildGradle).toContain("applicationId 'com.frogworkouttracker.app'");
    expect(buildGradle).toContain('diagnosticsSigning');
    expect(buildGradle).toContain('diagnostics {');
    expect(buildGradle).toContain('signingConfig signingConfigs.diagnosticsSigning');
    expect(buildGradle).toContain('initWith release');
    expect(buildGradle).toContain('tasks.named("preDiagnosticsBuild")');
    expect(buildGradle).toContain('dependsOn("verifyDiagnosticsSigning")');
    const signingVerifier = readRepoFile('scripts/verify-diagnostics-signing.cjs');
    expect(signingVerifier).toContain('DIAGNOSTICS_CERT_SHA256');
    expect(signingVerifier).toContain('FAC61745DC0903786FB9EDE62A962B399F7348F0BB6F899B8332667591033B9C');
    expect(buildGradle).not.toContain('signingConfig signingConfigs.release\n        }\n        diagnostics');
  });

  it('packages the JavaScript bundle generated for the diagnostics variant', () => {
    const buildGradle = readRepoFile('android/app/build.gradle');

    expect(buildGradle).toContain('sourceSets {');
    expect(buildGradle).toContain('diagnostics {');
    expect(buildGradle).toContain('generated/assets/createBundleDiagnosticsJsAndAssets');
    expect(buildGradle).toContain('tasks.named("mergeDiagnosticsAssets")');
    expect(buildGradle).toContain('dependsOn("createBundleDiagnosticsJsAndAssets")');
  });

  it('ships explicit keep rules for native-sensitive release surfaces', () => {
    const proguardRules = readRepoFile('android/app/proguard-rules.pro');

    [
      'expo.modules.sqlite',
      'expo.modules.kotlin',
      'expo.modules.notifications',
      'java.io.Serializable',
    ].forEach((expected) => {
      expect(proguardRules).toContain(expected);
    });
  });
});
