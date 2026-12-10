/**
 * The latest Android app release. Bump versionCode/versionName here together with
 * frontend/android/app/build.gradle every time a new APK is published; installed apps
 * compare their own versionCode with this one and offer the update.
 * (APP_LATEST_VERSION / APP_LATEST_VERSION_CODE / APP_RELEASE_NOTES env vars still override.)
 */
module.exports = {
  versionCode: 7,
  versionName: '1.4.0',
  notes: [
    'JMK Social is back in the bottom bar, next to Messages',
    'Apply Leave is now on the Home screen',
    'The app tells you when a new version is ready and updates in one tap'
  ]
};
