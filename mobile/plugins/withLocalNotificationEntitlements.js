const { withEntitlementsPlist } = require("@expo/config-plugins");

/**
 * This app schedules local reminders only. Expo's iOS template adds the APNs
 * entitlement by default, which requires a Push Notifications provisioning
 * capability even though local notifications do not use APNs.
 */
module.exports = function withLocalNotificationEntitlements(config) {
  return withEntitlementsPlist(config, (config) => {
    delete config.modResults["aps-environment"];
    return config;
  });
};
