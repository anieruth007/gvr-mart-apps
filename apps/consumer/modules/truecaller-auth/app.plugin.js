// Expo config plugin: adds the Truecaller client id and the phone permissions the SDK's
// missed-call verification needs to the generated AndroidManifest.xml.
//
// app.json:  ["./modules/truecaller-auth/app.plugin.js", { "missedCall": true }]
// Client id: TRUECALLER_CLIENT_ID env var at prebuild time (it is not secret, but stays out of git).
const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const MISSED_CALL_PERMISSIONS = [
  'android.permission.READ_PHONE_STATE',
  'android.permission.READ_CALL_LOG',
  'android.permission.ANSWER_PHONE_CALLS',
];

module.exports = function withTruecaller(config, props = {}) {
  const clientId = props.clientId || process.env.TRUECALLER_CLIENT_ID;
  const missedCall = props.missedCall !== false;

  if (!clientId) {
    console.warn('[truecaller-auth] TRUECALLER_CLIENT_ID not set: Truecaller login will be unavailable in this build.');
  }

  if (missedCall) {
    config = AndroidConfig.Permissions.withPermissions(config, MISSED_CALL_PERMISSIONS);
  }

  return withAndroidManifest(config, (cfg) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(cfg.modResults);
    if (clientId) {
      AndroidConfig.Manifest.addMetaDataItemToMainApplication(app, 'com.truecaller.android.sdk.ClientId', clientId);
    } else {
      AndroidConfig.Manifest.removeMetaDataItemFromMainApplication(app, 'com.truecaller.android.sdk.ClientId');
    }
    return cfg;
  });
};
