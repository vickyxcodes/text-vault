# Text Vault

Text Vault is a private snippet workspace. Save, search, tag, pin, favorite, copy, and edit snippets across devices. You can restore earlier versions or recover a deleted snippet from Trash. Text Vault is intended for ordinary snippets. Use a dedicated password manager for credentials, API keys, and recovery codes.

## Use the workspace

- Press Ctrl or Cmd + K to search titles, content, shortcuts, and tags. Use a tag filter like `#email` alongside search words.
- Star a snippet to move it into Favorites, or pin it within a tag. Switch between grid and list and light and dark themes on each device.
- Start from a template or add placeholders such as `{{first_name}}` to any snippet. Fill values when copying. The saved snippet keeps its placeholders.
- Open Settings for JSON backups and the Windows shortcut export.

## Run locally

Use Node.js 24, npm, and Java 25 or later. The local app uses disposable Firebase emulators when no project is configured.

```sh
npm ci --ignore-scripts
npm run emulators
```

In another terminal:

```sh
npm run dev -- --mode emulator
```

Open the local URL printed by Vite. Create a test account. The Auth emulator prints the verification and password-reset links in the terminal. Use those links and select **Check verification** in the app. Local emulator data is discarded when the emulators stop unless you explicitly import or export it.

## How the vault stores data

| Firestore path | Purpose |
| --- | --- |
| `vaults/{uid}` | Read-only legacy document with the original `texts` array. |
| `vaults/{uid}/snippets/{snippetId}` | One document per snippet, with schema version, nickname, content, shortcut, tags, tag pins, favorite state, dates, trash state, version history, revision, and a server write timestamp. |
| `vaults/{uid}/migration/legacy-v1` | Per-account migration progress. Each transaction writes one group of snippets and advances the checkpoint together. |

Only a verified Firebase Auth user with the matching UID can read or write their current vault. Firestore rules validate the stored shape and require revisions to increase one step at a time. The app uses transactions to catch concurrent edits and keeps the draft open when a save fails. The vault listens for confirmed changes while signed in. Search and sort run on the current vault in the browser.

A snippet holds up to 12,000 UTF-8 bytes of text, 12 tags, and 15 historical versions. To recover disk space, the app attempts to remove expired Trash entries when the vault loads. A concurrent restore takes precedence. Backups are plaintext JSON. Import adds copies and preserves current snippets. A backup import accepts up to 400 entries and 4 MiB per file. Split larger exports into multiple JSON files with a `texts` array in each. A shortcut already used by an active snippet is cleared from the imported copy.

## Verify

Stop any manually running emulators before the full integration command. The command starts isolated emulators and runs database rules, migration, and Chromium tests against them.

```sh
npm test
npm run build
npm audit --omit=dev --audit-level=high
npx --no-install playwright install chromium
npm run test:integration
```

On a Linux host without browser OS dependencies, add `--with-deps` to the Playwright install command. To use installed Chrome for local browser tests, set `PLAYWRIGHT_CHANNEL=chrome`. The browser suite covers desktop and mobile sizes. CI runs the same verification on pushes to main and pull requests.

## Configure a release

1. Start with a separate staging Firebase project. Enable email/password sign-in, configure authorized domains and email templates, and set a Firebase password policy and email enumeration protection. Create Firestore in the intended location and configure appropriate usage and budget alerts.
2. Copy `.env.example` to `.env.local` and fill it with the Firebase Console’s Web App values. Build for each environment using the environment’s own values. The browser bundle includes Vite’s public variables, so keep service account credentials and deployment tokens out of them.
3. Run the checks above, then build with staging values and deploy the Firestore rules and index settings followed by the app. Use an explicit project ID each time. If the Firestore project serves other apps, review and integrate its existing rules and indexes before deploying.
4. On staging, test email delivery and recovery, sign in from two devices, and migrate a representative legacy vault. Take a Firestore backup or export before a production cutover and keep the prior app build, rules, and indexes.
5. For an existing Text Vault deployment, use its original Firebase project so accounts keep the same UIDs. Before cutover, give users time to download backups and stop clients from writing the legacy document. Deploy the reviewed rules and indexes, then serve the new build. Confirm a pilot account can migrate, edit, and reload before wider use.

The new rules make the old document read-only. Migration runs on the verified user’s first vault load. It uses repeatable IDs and a transactional checkpoint, leaving the source data available for comparison and recovery. If an old entry exceeds the new schema limits, the app stops before copying that vault’s entries and offers a **Download legacy backup** button. Keep the raw export, then validate a cleaned copy in staging before changing production data.

For Firebase Hosting, the repository includes security and cache headers. Apply equivalent headers if hosting elsewhere. A production build with missing Firebase configuration displays a setup message.

For GitHub Pages, build with `npm run build:pages` and the production Firebase Web App values before publishing the prebuilt files to `gh-pages`. This command fails if any required Firebase value is missing.

## Rollback

A rollback to a prior build using the per-snippet schema can continue against the compatible Firestore rules. If reverting to the original whole-vault app, pause edits and export the new per-snippet records first. The original app reads only the legacy document, so it will miss changes made after migration. Prepare and verify a merged backup for affected accounts before re-enabling legacy writes. Keep both data stores until reconciliation is complete.
