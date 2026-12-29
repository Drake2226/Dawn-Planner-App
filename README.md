# Dawn-Planner-App

Dawn Planner is an offline-first, claymorphism personal life planner for Android, iOS and the web, built with Quasar, Vue 3 and Capacitor.

## Development

```bash
npm install
npm run dev
npm test
npm run build
```

The web build is deployed to GitHub Pages under `/Dawn-Planner-App/` by `.github/workflows/deploy-pages.yml`. Local builds use `/` as the base path.

## App lock and biometric unlock

App lock protects the planner with a 4–6 digit PIN or with Face ID / Touch ID. On iPhone (native app and web / PWA), when Face ID is set up on the device, Settings → Privacy & app lock can turn on Face ID lock without an app PIN first. On the web the app checks the iPhone platform authenticator before offering Face ID; on the native app it checks Face ID enrollment. Settings → Privacy & app lock can also add a PIN as a backup at any time:

- **iPhone (Face ID only):** turning on "Unlock with Face ID / Touch ID" turns on app lock right away. The lock screen then shows Face ID login only, and turning off app lock asks for Face ID. The same Face ID-first setup works on iPhone with Touch ID too.

- **iOS builds:** Face ID or Touch ID.
- **Android builds:** fingerprint, face or iris unlock (shown as "Biometrics" when several are available). The native prompt accepts weak Android biometry, so convenience-class face unlock works.
- **Web / installed PWA:** Face ID, Touch ID or Android biometrics through the browser's WebAuthn platform authenticator with a local device credential. This works on HTTPS (including GitHub Pages) and localhost. On Android, WebAuthn exposes fingerprint or device screen lock (face unlock only on devices where the browser treats it as strong biometrics); a native build is needed for weak face unlock.

The PIN always remains available as a fallback. Turning off app lock clears the saved biometric setting. After loading, the lock screen first shows a choice between biometric unlock (when enabled) and the app passcode. A successful unlock opens the dashboard and shows a normal app toast notification. Biometrics only start from the login button, so WebAuthn on iOS always has the user tap it requires.

### Native project setup

The `android/` and `ios/` Capacitor projects are generated locally and are not committed to this repository. To build a native app with biometric unlock:

```bash
npm run build
npx cap add android   # or: npx cap add ios
npx cap sync
```

Then add the platform permissions:

- **iOS:** add `NSFaceIDUsageDescription` to `ios/App/App/Info.plist`, for example:
  ```xml
  <key>NSFaceIDUsageDescription</key>
  <string>Use Face ID to unlock Dawn Planner.</string>
  ```
  Then run `npx cap sync ios` and rebuild the app. Without this key, Settings → Privacy & app lock shows that the build is missing the Face ID usage description. The Face ID setting for Dawn Planner itself is under Settings → Face ID & Passcode, not Settings → AutoFill & Passwords.
- **Android:** the `@aparajita/capacitor-biometric-auth` plugin adds `USE_BIOMETRIC` to the merged manifest automatically. If you manage the manifest manually, declare `<uses-permission android:name="android.permission.USE_BIOMETRIC" />` in `android/app/src/main/AndroidManifest.xml`.

Native biometrics are implemented with `@aparajita/capacitor-biometric-auth@9.0.0` (compatible with Capacitor 7; later releases target Capacitor 9+). On the web the plugin is never loaded; WebAuthn is used instead.

The native apps use Capacitor 7. If your local `android/` or `ios/` folder was created with Capacitor 6, run `npx cap migrate` (or delete the folder and run `npx cap add` again), then run `npx cap sync`.

### Phone steps (Apple Health / Health Connect)

Wellness → Steps can copy today's step total from the phone with `@capgo/capacitor-health@7.2.15`. This works only in the native iOS and Android apps. The web app and installed PWA cannot read the phone's step counter, so they keep manual steps entry. In the native app, tap **Use phone steps** once and allow access. After that, the Wellness page syncs today's steps from the phone each time it opens. Tap **Turn off** to go back to manual entry.

- **iOS:** in Xcode open the app target and add the HealthKit capability (Signing & Capabilities → + Capability → HealthKit). Add both keys to `ios/App/App/Info.plist`:
  ```xml
  <key>NSHealthShareUsageDescription</key>
  <string>Read your step count to fill in your daily steps.</string>
  <key>NSHealthUpdateUsageDescription</key>
  <string>Dawn Planner only reads steps. HealthKit requires this text.</string>
  ```
- **Android:** the plugin declares the Health Connect step permissions. Health Connect is built in on Android 14+; on older phones install *Health Connect by Android* from the Play Store. The phone also needs a step source, such as Google Fit or Samsung Health, that writes steps to Health Connect. The plugin needs Android 8.0 (API 26) or newer with compileSdk 35 and Java 21.
- **Both platforms:** the step total is the sum of today's step samples from the health store. If two health apps record the same walk, the total can be higher than the true count.

## Appearance

- **Theme:** System, Light or Dark. The theme is applied before settings are persisted, and CSS transitions are skipped for one painted frame so low-end phones repaint instead of animating every card and shadow. The root canvas, `theme-color`, `color-scheme`, and a matching light/dark web manifest (`site.webmanifest` / `site-dark.webmanifest`) are updated before first paint on launch so the Android status bar and navigation/gesture strip follow the saved theme. The background glow fades out at the top and bottom edges, so the page edge matches the system bars for a full-screen look. An installed Android PWA draws its system bars from `theme-color`; it keeps the page between the bars unless Chrome's edge-to-edge flag is on. To draw the glow behind both bars, open `chrome://flags/#web-app-short-edges-cutout-mode` in Chrome on the phone, choose "Enabled (Standalone also enabled)", relaunch Chrome, then reopen the app. The page already has `viewport-fit=cover` and safe-area padding for this. After a `theme-color` change, an installed Android PWA may need to be reopened, updated, or reinstalled before the system bar picks up the new color.
- **Text size:** Small, Default, Large or Extra large, stored locally with your settings and applied before first paint.
- **Layout:** pages use the full screen width with responsive padding, full-width navigation and sheets, and a two-column home/progress layout on wide screens.
