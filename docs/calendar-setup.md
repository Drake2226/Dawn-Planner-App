# Batch 7 — Calendar configuration & credentials

Dawn Planner's calendar features are offline-first. Local events, tasks, conflict detection, saved places and ICS import/export work without any external configuration. Live Google Calendar and Microsoft Outlook synchronization require OAuth client ids configured at build time. Never put client secrets in the app; this integration uses OAuth 2.0 Authorization Code with PKCE in the system browser and encrypted on-device token storage.

## Build-time environment variables

Create a `.env` file (or configure your CI/build environment) with:

```dotenv
# Google Calendar (OAuth 2.0 Web / Android client, PKCE)
VITE_GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
VITE_GOOGLE_REDIRECT_URI=https://localhost/oauth/callback

# Microsoft Outlook Calendar (Microsoft Entra / Azure app registration)
VITE_MICROSOFT_CLIENT_ID=your-azure-application-client-id
VITE_MICROSOFT_TENANT=common
VITE_MICROSOFT_REDIRECT_URI=https://localhost/oauth/callback
```

The redirect URI must match the provider console exactly. For the Capacitor Android app, register a custom scheme or use the app's `https://localhost` origin depending on your Capacitor deep-link setup, and add it to the provider console. In the browser build the app reads `?code=&state=` on the redirect URL and completes the sign-in; on native devices the callback is delivered through `App.appUrlOpen` (`@capacitor/app`).

### Google Cloud setup

1. Enable the **Google Calendar API** in Google Cloud Console.
2. Configure the OAuth consent screen (External/Internal as appropriate) and add the scopes used by Dawn Planner:
   - `openid`, `email`, `profile`
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.readonly`
3. Create an OAuth 2.0 Client ID (Web application for the browser/PWA build, or Android with your package name + SHA-1 for a native build). No client secret is stored in Dawn Planner.
4. Add the redirect URI exactly as configured in `VITE_GOOGLE_REDIRECT_URI`.
5. Rebuild the app (`npm run build`).

Synchronization uses the Calendar API v3 `events.list` with `singleEvents=false`, `showDeleted=true` and `nextSyncToken` for incremental sync. Writes use `events.insert`, `events.patch` (with `If-Match` ETag) and `events.delete`. Expired `syncToken`s (HTTP 410) trigger a full resync automatically.

### Microsoft Entra / Azure setup

1. Register an application in Microsoft Entra ID (Azure Portal → App registrations).
2. Add a **Mobile and desktop applications** or **Single-page application** platform with the redirect URI matching `VITE_MICROSOFT_REDIRECT_URI`.
3. Delegated Microsoft Graph permissions:
   - `openid`, `email`, `profile`, `offline_access`, `User.Read`
   - `Calendars.ReadWrite`
4. No client secret is required for PKCE; do not embed one in the app.
5. Set `VITE_MICROSOFT_CLIENT_ID` and optionally `VITE_MICROSOFT_TENANT` (defaults to `common`).

Synchronization uses Microsoft Graph `/me/calendars` and `/me/calendars/{id}/events/delta` (following `@odata.nextLink` and storing `@odata.deltaLink` for incremental sync). Updates use `PATCH /me/events/{id}` and deletes use `DELETE /me/events/{id}`.

## ICS feeds and Apple Calendar

Apple Calendar does not expose a public web OAuth calendar API. Dawn Planner supports Apple and other calendar services through:

- **ICS / webcal feeds** added in Calendar settings (read-only; fetched as a full snapshot, deduplicated by UID, and removed locally when they disappear from the feed).
- **ICS file import/export** (works completely offline; recurring events, EXDATE cancellations and RECURRENCE-ID overrides are preserved; UID-based import updates existing events instead of duplicating them).
- **Apple device calendars**: publish/share an Apple Calendar as an ICS feed URL, or export an `.ics` from Apple Calendar and import it into Dawn Planner.

ICS feed URLs must start with `http://` or `https://`. Feed fetching respects the same offline/online handling and error reporting as OAuth providers.

## Permissions and native platforms

### Android (Capacitor)

Dawn Planner's Android platform folder is generated on the build machine (`npx cap add android`). Add these permissions to `android/app/src/main/AndroidManifest.xml`:

```xml
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<!-- Required for background geofencing on Android 10+ if/when a native geofence service is enabled -->
<uses-permission android:name="android.permission.ACCESS_BACKGROUND_LOCATION" />
<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
```

For OAuth callbacks add an intent filter for your custom scheme (for example `dawnplanner://oauth/callback`) on the main activity, and register the same redirect URI with the provider.

Location reminders use `@capacitor/geolocation` with **foreground monitoring** (`watchPosition`) and `@capacitor/local-notifications` action types (Open, Complete, Snooze, Dismiss). The current build does not ship a background geofence plugin; reminders persist in SQLite, are evaluated whenever the app is open/resumed and on manual "Check now", and show a clear notice explaining the background limitation. When a Capacitor 7-compatible OS geofencing plugin is added later, register/unregister calls can be wired into `LocationReminderService.startMonitoring()` / `stopMonitoring()` without changing stored data.

### iOS (Capacitor)

Add to `ios/App/App/Info.plist`:

```xml
<key>NSLocationWhenInUseUsageDescription</key>
<string>Dawn Planner uses your location to trigger reminders when you arrive at or leave saved places.</string>
<key>NSLocationAlwaysAndWhenInUseUsageDescription</key>
<string>Background location lets Dawn Planner trigger location reminders while the app is in the background where supported.</string>
```

If background location is enabled later, add the `location` value to `UIBackgroundModes`.

### Web

- Geolocation requires a secure context (`https://` or `localhost`) and user permission; denied/unavailable permission errors are shown in the reminder editor and settings.
- Notification actions are native-only; web notifications open the reminder and do not show action buttons.
- Map tiles and place search use OpenStreetMap (Leaflet + Nominatim) and need internet access. Saved places and manual coordinates work offline.

## Offline behavior

- All calendar accounts, calendars, imported events, recurrence overrides, saved locations, location reminders, geofence state/logs, conflicts and resolution history live in SQLite (migration v19 `calendar_batch7`).
- Conflicts created/edited/imported while offline are detected and stored locally.
- Events created or edited in a writable connected calendar while offline are stored with `sync_status = pending` and queued in `calendar_sync_queue`. When internet returns (or on app resume/startup/manual sync) the queue is pushed to the provider.
- Failed pushes stay in the queue with `attempts` and `last_error` for retry. Authentication errors mark the account `needs_reauth`; network/rate-limit errors keep it connected with a readable last-sync error.
- Remote changes that collide with local edits are never overwritten automatically: they become entries in `calendar_sync_conflicts` where you choose **Keep local** or **Keep external**.

## Testing

Run `npm test` (Node test runner) and `npm run build`. Batch 7 tests cover pure calendar rules, engines, sync orchestration with a fake provider, provider adapters with mocked HTTP, migration v19 and restart persistence:

- `tests/unit/calendar-utils.test.mjs`
- `tests/unit/calendar-engine.test.mjs`
- `tests/unit/calendar-sync.test.mjs`
- `tests/unit/calendar-providers.test.mjs`
- `tests/unit/calendar-persistence.test.mjs`
- `tests/unit/finance-migrations.test.mjs` (updated for migration v19)

Live provider API tests and physical Android geofence/notification tests require real OAuth credentials and a device build, and are not runnable in this repository workspace (no `android/` platform folder is checked in).
