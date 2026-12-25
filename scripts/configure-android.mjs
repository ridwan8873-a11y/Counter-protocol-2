import fs from 'node:fs';
import path from 'node:path';

const resDir = path.resolve('android/app/src/main/res');
const manifestPath = path.resolve('android/app/src/main/AndroidManifest.xml');
const appBuildGradlePath = path.resolve('android/app/build.gradle');

if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  // Ensure INTERNET and ACCESS_NETWORK_STATE permissions are explicitly declared for Firebase + WebRTC
  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  ];
  for (const permTag of requiredPermissions) {
    const permNameMatch = permTag.match(/android:name="([^"]+)"/);
    if (permNameMatch && !manifest.includes(permNameMatch[1])) {
      manifest = manifest.replace(/(<manifest\b[^>]*>)/, `$1\n    ${permTag}`);
    }
  }

  // Lock gameplay to landscape on Android phones while supporting flipping left/right
  if (!manifest.includes('android:screenOrientation=')) {
    manifest = manifest.replace(
      /(<activity\b[^>]*android:name="\.MainActivity")/,
      '$1\n            android:screenOrientation="sensorLandscape"'
    );
  } else {
    manifest = manifest.replace(
      /android:screenOrientation="[^"]*"/,
      'android:screenOrientation="sensorLandscape"'
    );
  }

  // Ensure hardware acceleration is explicitly enabled for Three.js WebGL performance
  if (!manifest.includes('android:hardwareAccelerated=')) {
    manifest = manifest.replace(
      /<application\b/,
      '<application\n        android:hardwareAccelerated="true"'
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Updated AndroidManifest.xml (INTERNET, ACCESS_NETWORK_STATE, sensorLandscape, hardwareAccelerated)');
}

// Configure Android Release APK signing from CI environment variables when present
if (fs.existsSync(appBuildGradlePath) && process.env.RELEASE_STORE_FILE) {
  let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  if (!gradle.includes('signingConfigs')) {
    const signingBlock = `
    signingConfigs {
        release {
            storeFile file(System.getenv("RELEASE_STORE_FILE"))
            storePassword System.getenv("RELEASE_STORE_PASSWORD")
            keyAlias System.getenv("RELEASE_KEY_ALIAS")
            keyPassword System.getenv("RELEASE_KEY_PASSWORD")
        }
    }`;
    gradle = gradle.replace(/(buildTypes\s*\{)/, `${signingBlock}\n    $1`);
    gradle = gradle.replace(
      /(release\s*\{)/,
      '$1\n            signingConfig signingConfigs.release'
    );
    fs.writeFileSync(appBuildGradlePath, gradle, 'utf8');
    console.log('Configured Android Release signingConfigs in app/build.gradle');
  }
}

// Match adaptive icon background color to game dark theme (#0B0E14)
const valuesDir = path.join(resDir, 'values');
fs.mkdirSync(valuesDir, { recursive: true });
const bgPath = path.join(valuesDir, 'ic_launcher_background.xml');
fs.writeFileSync(
  bgPath,
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#0B0E14</color>
</resources>
`,
  'utf8'
);

// Ensure adaptive icon foreground XML references our generated launcher icons
const anyDpiDir = path.join(resDir, 'mipmap-anydpi-v26');
fs.mkdirSync(anyDpiDir, { recursive: true });
const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
`;
fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8');
fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8');
console.log('Configured Android adaptive launcher icon resources (#0B0E14)');
