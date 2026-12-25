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

  // Ensure singleTask launchMode so deep-link OAuth return resumes existing activity
  if (!manifest.includes('android:launchMode=')) {
    manifest = manifest.replace(
      /(<activity\b[^>]*android:name="\.MainActivity")/,
      '$1\n            android:launchMode="singleTask"'
    );
  }

  // Register custom scheme deep link for Android APK OAuth return (com.rafkastudios.counterprotocol2://auth)
  if (!manifest.includes('android:scheme="com.rafkastudios.counterprotocol2"')) {
    const deepLinkFilter = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.rafkastudios.counterprotocol2" android:host="auth" />
            </intent-filter>`;
    manifest = manifest.replace(
      /(<activity\b[^>]*android:name="\.MainActivity"[\s\S]*?)(<\/activity>)/,
      `$1${deepLinkFilter}\n        $2`
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Updated AndroidManifest.xml (INTERNET, ACCESS_NETWORK_STATE, sensorLandscape, hardwareAccelerated, deep-link auth)');
}

// Configure MainActivity.java with external browser launcher & deep-link auth bridge
const mainActivityPath = path.resolve(
  'android/app/src/main/java/com/rafkastudios/counterprotocol2/MainActivity.java'
);
if (fs.existsSync(path.dirname(mainActivityPath))) {
  const javaCode = `package com.rafkastudios.counterprotocol2;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private String pendingAuthUrl = null;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new Cp2AndroidBridge(), "Cp2AndroidBridge");
        }
        handleIncomingIntent(getIntent());
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        if (pendingAuthUrl != null) {
            deliverAuthUrl(pendingAuthUrl);
        }
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (
            data != null &&
            "com.rafkastudios.counterprotocol2".equals(data.getScheme()) &&
            "auth".equals(data.getHost())
        ) {
            pendingAuthUrl = data.toString();
            deliverAuthUrl(pendingAuthUrl);
        }
    }

    private void deliverAuthUrl(final String url) {
        if (url == null || this.bridge == null) return;
        final String escaped = JSONObject.quote(url);
        runOnUiThread(() -> {
            if (this.bridge != null) {
                this.bridge.eval(
                    "(function(){ if (typeof window.__cp2DeliverAuthUrl === 'function') { window.__cp2DeliverAuthUrl(" +
                    escaped +
                    "); return 'handled'; } return 'pending'; })()",
                    value -> {
                        if (value != null && value.contains("handled")) {
                            pendingAuthUrl = null;
                        }
                    }
                );
            }
        });
    }

    public class Cp2AndroidBridge {
        @JavascriptInterface
        public void openExternalUrl(String url) {
            if (url == null) return;
            Uri parsed = Uri.parse(url);
            String scheme = parsed.getScheme();
            if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) {
                return;
            }
            runOnUiThread(() -> {
                Intent browserIntent = new Intent(Intent.ACTION_VIEW, parsed);
                startActivity(browserIntent);
            });
        }

        @JavascriptInterface
        public String consumePendingAuthUrl() {
            String out = pendingAuthUrl;
            pendingAuthUrl = null;
            return out;
        }
    }
}
`;
  fs.writeFileSync(mainActivityPath, javaCode, 'utf8');
  console.log('Configured MainActivity.java with Cp2AndroidBridge & deep-link OAuth receiver');
}

// Configure Android Release APK signing from CI environment variables when present
if (fs.existsSync(appBuildGradlePath) && process.env.RELEASE_STORE_FILE) {
  let gradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  if (!gradle.includes('signingConfigs')) {
    const buildTypesIdx = gradle.indexOf('buildTypes');
    if (buildTypesIdx === -1) {
      throw new Error('Could not find buildTypes block in android/app/build.gradle');
    }

    // 1. Add signingConfig inside buildTypes -> release BEFORE inserting signingConfigs
    const beforeBuildTypes = gradle.slice(0, buildTypesIdx);
    const fromBuildTypes = gradle.slice(buildTypesIdx).replace(
      /(release\s*\{)/,
      '$1\n            signingConfig signingConfigs.release'
    );
    gradle = beforeBuildTypes + fromBuildTypes;

    // 2. Insert signingConfigs right before buildTypes
    const signingBlock = `    signingConfigs {
        release {
            def ksPath = System.getenv("RELEASE_STORE_FILE")
            if (ksPath) {
                storeFile file(ksPath)
                storePassword System.getenv("RELEASE_STORE_PASSWORD")
                keyAlias System.getenv("RELEASE_KEY_ALIAS")
                keyPassword System.getenv("RELEASE_KEY_PASSWORD")
            }
        }
    }\n`;
    gradle = gradle.replace(/(buildTypes\s*\{)/, `${signingBlock}    $1`);

    fs.writeFileSync(appBuildGradlePath, gradle, 'utf8');
    console.log('Configured Android Release signingConfigs & buildTypes.release in app/build.gradle');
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
