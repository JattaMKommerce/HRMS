/**
 * The latest Android app release. Bump versionCode/versionName here together with
 * frontend/android/app/build.gradle every time a new APK is published; installed apps
 * compare their own versionCode with this one and offer the update.
 * (APP_LATEST_VERSION / APP_LATEST_VERSION_CODE / APP_RELEASE_NOTES env vars still override.)
 */
module.exports = {
  versionCode: 9,
  versionName: '1.5.1',
  notes: [
    'Half the download size, and the Download button always gets the latest version',
    'Tap the bell to open your Inbox: filter, search, mark read or unread, and delete notifications',
    'Tapping a phone notification opens that exact message',
    'JMK Social is back in the bottom bar, and Apply Leave is on the Home screen',
    'The app now tells you when a new version is ready and updates in one tap'
  ]
};
