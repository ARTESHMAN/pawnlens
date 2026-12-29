import fs from 'node:fs';
import path from 'node:path';

const stylesPath = path.join('android', 'app', 'src', 'main', 'res', 'values', 'styles.xml');
fs.mkdirSync(path.dirname(stylesPath), { recursive: true });

const xml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="colorPrimary">#12161f</item>
        <item name="colorPrimaryDark">#12161f</item>
        <item name="colorAccent">#10b981</item>
        <item name="android:windowBackground">#0e1116</item>
        <item name="android:statusBarColor">#12161f</item>
        <item name="android:navigationBarColor">#0e1116</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowDrawsSystemBarBackgrounds">true</item>
        <item name="android:fitsSystemWindows">true</item>
        <item name="android:windowOptOutEdgeToEdgeEnforcement">true</item>
    </style>

    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:windowBackground">#0e1116</item>
        <item name="android:statusBarColor">#12161f</item>
        <item name="android:navigationBarColor">#0e1116</item>
        <item name="android:windowLightStatusBar">false</item>
        <item name="android:windowDrawsSystemBarBackgrounds">true</item>
        <item name="android:fitsSystemWindows">true</item>
        <item name="android:windowOptOutEdgeToEdgeEnforcement">true</item>
    </style>

    <style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">
        <item name="android:background">#0e1116</item>
        <item name="android:statusBarColor">#12161f</item>
        <item name="android:navigationBarColor">#0e1116</item>
    </style>
</resources>
`;

fs.writeFileSync(stylesPath, xml, 'utf8');
console.log('Patched Android styles.xml for non-overlapping dark status bar.');

// Also copy app icon into mipmap launcher directories when available
const iconSrc = path.join('build', 'icon.png');
const resDir = path.join('android', 'app', 'src', 'main', 'res');
if (fs.existsSync(iconSrc) && fs.existsSync(resDir)) {
  for (const entry of fs.readdirSync(resDir)) {
    // Skip adaptive XML folders like mipmap-anydpi-v26 to avoid duplicate resource errors
    if (entry.startsWith('mipmap-') && !entry.includes('anydpi')) {
      const targetDir = path.join(resDir, entry);
      if (fs.statSync(targetDir).isDirectory()) {
        fs.copyFileSync(iconSrc, path.join(targetDir, 'ic_launcher.png'));
        fs.copyFileSync(iconSrc, path.join(targetDir, 'ic_launcher_round.png'));
        fs.copyFileSync(iconSrc, path.join(targetDir, 'ic_launcher_foreground.png'));
      }
    }
  }
  console.log('Copied build/icon.png into Android density mipmap directories.');
}

// Ensure AndroidManifest.xml declares INTERNET permission for Chess.com PubAPI & online features
const manifestPath = path.join('android', 'app', 'src', 'main', 'AndroidManifest.xml');
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  if (!manifest.includes('android.permission.INTERNET')) {
    manifest = manifest.replace(
      '<application',
      '    <uses-permission android:name="android.permission.INTERNET" />\n    <application',
    );
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log('Added INTERNET permission to AndroidManifest.xml.');
  }
}
