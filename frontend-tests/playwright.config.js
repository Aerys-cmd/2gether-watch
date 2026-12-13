const { defineConfig } = require("@playwright/test");

const launchArgs = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  "--autoplay-policy=no-user-gesture-required"
];

module.exports = defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  retries: 1,
  // A test that only passes on its retry still fails the run (it used to show green in CI).
  failOnFlakyTests: true,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5188",
    headless: true,
    // The UI animates; tests ask for reduced motion so transitions finish at once (no half-faded elements).
    // Contexts made with browser.newContext() don't inherit this: pass reducedMotion there too.
    reducedMotion: "reduce",
    launchOptions: {
      args: launchArgs
    }
  },
  webServer: {
    command: "cd .. && ASPNETCORE_URLS=http://127.0.0.1:5188 dotnet run --no-launch-profile --project ./2gether-watch/2gether-watch.csproj",
    url: "http://127.0.0.1:5188/",
    timeout: 60_000,
    reuseExistingServer: false
  }
});

