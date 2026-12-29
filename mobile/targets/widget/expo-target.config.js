/** Live Activity: the heart rate on the lock screen and in the Dynamic Island while the watch session runs. */
/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = () => ({
  type: 'widget',
  name: 'OpenRowAppWidget',
  displayName: 'OpenRowApp',
  bundleIdentifier: '.widget',
  deploymentTarget: '18.0',
  frameworks: ['WidgetKit', 'SwiftUI', 'ActivityKit'],
});
