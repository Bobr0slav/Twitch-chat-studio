# Twitch Chat Studio

Desktop-beta project for a heavily customizable Twitch chat client built with Electron.
The project includes a local demo mode so the UI, themes and overlay can be explored before connecting Twitch.

## Included in this project

- **Viewer Mode** and **Streamer Mode**. Streamer Mode hides the composer by default; it can be re-enabled in Settings.
- **Independent visual profiles** for Viewer and Streamer. You can apply the streamer's message look while remaining in Viewer Mode and keeping the ability to write.
- **Free desktop workspace** with movable, resizable, hideable and pinnable panels.
- **Advanced Appearance Studio** for message bubbles, usernames, username plates, badges, message text, emotes, timestamps, composer, chat background and app background.
- Separate background image slots for the workspace, chat area, message bubbles and username plates. PNG/JPG/WebP/GIF are accepted.
- Custom fonts (TTF/OTF/WOFF/WOFF2), custom CSS, gradients, opacity, borders, glow, radii, padding, message density, and animation controls.
- Theme save, import and export; independent Viewer/Streamer style snapshots.
- Multi-Chat panel with multiple channel subscriptions.
- Twitch global/channel emotes and external provider adapters for 7TV, BetterTTV and FrankerFaceZ, plus favorites and search.
- Moderation actions: timeout, ban/unban, delete message, clear chat, warning, chat modes, Shield Mode and unban-request review, subject to Twitch permissions.
- Local filters for blocked words/users, links and repeated messages.
- Always on Top, whole-window opacity, a separate transparent overlay window, click-through option, and OBS Browser Source URL.
- A sandboxed HTTPS widget slot for compatible external widgets.

## Requirements

- Windows 10/11 (64-bit) for the intended desktop use.
- Node.js 22.12 or newer and npm.
- A Twitch account.
- A Twitch Developer application (Client ID) to enable live Twitch features.

## Run the application on Windows

1. Install Node.js from <https://nodejs.org/>.
2. Extract this project folder.
3. Open PowerShell in the `twitch-chat-studio` folder.
4. Install dependencies:

   ```powershell
   npm install
   ```

5. Launch the app:

   ```powershell
   npm start
   ```

The app opens in local demo mode without a Twitch Client ID. You can test panel movement, editing, local themes, sample chat, and settings first.

## Connect your Twitch account

1. Open the Twitch Developer Console: <https://dev.twitch.tv/console/apps>.
2. Register an application with a unique name and an appropriate application category. Twitch requires the developer account to have 2FA enabled.
3. In the application's settings, use a **Public** client type for the PKCE flow. Do not generate or enter a Client Secret in this desktop client.
4. Add this exact OAuth redirect URL to the application's OAuth Redirect URLs:

   ```text
   http://localhost:17563/auth/callback
   ```

5. Copy the application's **Client ID** (not a Client Secret).
6. In Twitch Chat Studio, open **Settings → Twitch connection**, paste the Client ID and click **Connect account**.
7. Approve the requested scopes in the Twitch authorization page.
8. Enter a channel login in the top bar and click **Connect chat**.

This app uses the Authorization Code flow with PKCE. It does not ask you to paste your Twitch password or Client Secret into the app. If OS-backed Electron `safeStorage` encryption is unavailable, the token is kept in memory for the current app session instead of being written as plain text.



### Alternative: sign in with an existing OAuth access token

If you already have a Twitch **User Access Token**, enter the same app's Client ID and paste the token into **Settings → Alternative OAuth token login**. The app validates it with Twitch's `/oauth2/validate` endpoint and checks that its `client_id` matches the configured Client ID before accepting it. Tokens are credentials: never paste browser passwords, session cookies, or tokens from untrusted token-generation websites. A manually imported access token may not have a refresh token; when it expires or is revoked, import a new one or use the PKCE sign-in flow. The token is stored using Electron `safeStorage` when OS encryption is available; otherwise it is memory-only for the current app session.

The requested scopes cover chat reading/writing and the moderation features included in the client. Twitch may deny a particular operation when the signed-in account is not the broadcaster/moderator for that channel, or when the token has not been granted the required scope. The app surfaces Twitch's response rather than pretending that a failed operation succeeded.

## Build a one-click Windows installer

The installer is configured for a simple per-user installation:
- one-click install (no folder selection);
- no administrator elevation requested;
- Start Menu and Desktop shortcuts;
- the app launches when setup finishes;
- app settings and user data are kept when the app is uninstalled.

To build on Windows, double-click `build-windows.bat`. If Node.js is not found, the script downloads a portable Node.js copy into the project `tools` folder, then installs npm dependencies and builds the installer. No system-wide Node.js installation is needed for this build script.

The finished installer bundles Electron and the app's production dependencies. End users do not need Node.js, npm, or a separate dependency installation.

The build requires internet access. A prebuilt Windows EXE is not included in this source archive; the installer must be built and tested on Windows before distribution.

## OBS overlay

- In the app, open **Settings → OBS Overlay** and click **Open window** to show the separate transparent desktop overlay.
- Or add a Browser Source in OBS with this local URL while the app is running:

  ```text
  http://127.0.0.1:17564/overlay
  ```

- The overlay server is local to your PC; Twitch messages and styling are sent from the running desktop client.
- The overlay click-through switch affects the separate desktop overlay window, not OBS's Browser Source input.

## Compatibility notes / current beta limits

- **Twitch chat:** inbound messages use EventSub WebSocket; outgoing messages use Twitch's Chat Messages API. These features require a Twitch Client ID, an authorized user token, an internet connection, and channel access.
- **Moderation:** actions use Twitch's Helix moderation endpoints. Ban/unban, warning, settings and Shield Mode require the appropriate moderator role and OAuth permission. Twitch's Get Banned Users endpoint requires the broadcaster ID to match the token's user ID, so the full ban-list view is available for the connected account's own channel; direct moderation actions in another channel still depend on moderator permissions.
- **Emotes:** Twitch, 7TV, BTTV and FFZ are separate provider integrations. Their remote APIs/CDNs must be reachable. Providers can change their APIs or asset formats, so an update may be needed if an upstream service changes.
- **Twitch Extensions:** arbitrary Twitch Extensions are not guaranteed to run in a standalone desktop client because some depend on Twitch's embedded iframe and Extension Helper context. The widget panel accepts compatible HTTPS widgets in a sandboxed iframe; specialized integrations need their own adapter.
- **Multi-Chat:** the current beta subscribes to messages from multiple channels and displays activity in channel cards. The central chat view follows the selected primary channel.
- **Persistence:** UI settings and theme data are stored locally in the app's renderer storage; OAuth tokens are stored separately using Electron safeStorage when supported. Very large GIF backgrounds or font files may exceed the browser storage quota; use optimized images if a save fails.
- **Not yet independently verified:** live OAuth approval, real messages and moderation against your account/channel cannot be tested from this environment because no Twitch Client ID or account authorization was supplied. Test those paths with your account after setup.

## Project files

- `main.cjs` — Electron main process, OAuth callback, Twitch API/EventSub, window and overlay server.
- `preload.cjs` — context-isolated IPC bridge.
- `index.html`, `styles.css`, `renderer.js` — desktop UI and client-side behavior.
- `overlay.html`, `overlay.css`, `overlay.js` — transparent overlay / OBS Browser Source.

## License

MIT for this project code. Twitch, 7TV, BTTV and FFZ names, trademarks, emote artwork and other third-party assets remain the property of their respective owners and are used through their published interfaces.
