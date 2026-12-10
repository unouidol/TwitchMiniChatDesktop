# Welcome and Windows release checks

The local welcome page opens once on first use, after an installed version
increase, and once for each newer stable release: when a check finds it while the
app runs, or at the next start if it was cached but never announced. A banner at
the top names the available version while one is known.
It can always be reopened from the header's **••• → About TMC** menu. It includes
desktop sign-in/channel guidance, the shared PCG/video web login, the project website,
Discord (`#tmc-ticket`) and voluntary Ko-fi support. Public community links and
the welcome structure follow the Android project's `welcome` package and
`ProjectLinks.kt`; Android application behavior is not imported.

This is bundled local DOM, not a remote website with access to the preload.
Before showing the dialog, native PCG/video surfaces are hidden, with the player
muted as needed; closing restores bounds/audio without destroying sessions.
Welcome initializes independently of chat history. A failed initial opening
does not retry itself indefinitely; the menu provides an explicit retry.

## One release source per platform

The existing site is `https://tmc.ircminichat.party/`, maintained in
`https://github.com/unouidol/tmc-site` and deployed on Cloudflare Pages. Its
Android version labels already query Android GitHub Releases. Desktop does not
need Cloudflare credentials or an additional server to use the same pattern:

- Desktop metadata: `https://api.github.com/repos/unouidol/TwitchMiniChatDesktop/releases/latest`.
- Stable tag: `vMAJOR.MINOR.PATCH` (legacy tags without `v` are also understood).
- Windows x64 asset: exactly `TMC-desktop-Setup.exe`, in uploaded state.
- Download: the matching versioned GitHub release asset, opened by the existing
  validated browser-link operation. No installer is downloaded or run by the app.

The site now uses that desktop endpoint alongside its independent Android endpoint.
Windows installer, release-note and SHA256SUMS links use GitHub's permanent
`releases/latest` routes, following future stable releases without a redeploy or
JavaScript. Keep the exact installer and checksum asset names in future releases.
An unsigned-package notice is visible beside the download, with no recommendation
to disable Windows protections. Update that notice when signing is introduced.
The first stable `v1.1.0` release and site update were authorized on 2026-11-26;
see [the publication record](releases/1.1.0.md). Future publication and repository
settings changes still require explicit authorization.

## Scheduling, failures and privacy

Main owns one account-independent `welcome.json`, using the existing atomic JSON
store. It records the last seen version, noticed update, validated public release
and attempt time. Writes are serialized by the welcome service; unreadable or
invalid state is preserved rather than silently overwritten. No authentication
is stored there. Snapshot sequence numbers reject stale renderer responses.

Automatic checks run only for **packaged stable versions**, at most once per
hour: at startup, and while the app stays open (a five-minute timer looks whether
an hour has passed, so sleep or clock changes only delay it; the timer never keeps
the process alive). Until 1.1.3 the bound was 24 hours; the maintainer found a day
too slow to learn of a release (2026-12-10). A server push was considered and not
done: the desktop has no channel that reaches a running app (Firebase is Android
only, and there is no persistent backend connection), and a closed app would still
have to check at startup. One request per hour per installation stays far inside
GitHub's limit of 60 unauthenticated requests per hour per IP; only many
installations behind one address could approach it, and a failed check is
recorded as failed, never as up to date. Attempts are recorded before networking, including failed
attempts; a clock moved backwards does not disable checks indefinitely. Dev and
prerelease builds make no automatic request. **Check for updates** works manually
in these builds, coalesces concurrent calls and bounds attempts to one per minute.

The request carries fixed product User-Agent and GitHub Accept headers, no
account/session tokens, cookies or installation identifier. GitHub receives the
source IP and request time. A ten-second deadline covers fetch/body reading,
response size is limited to 256 KiB, redirects are rejected, and shutdown aborts
pending work. Only stable non-draft releases with the exact owned Windows asset
can yield a download. Tags and cached links are revalidated; release notes/HTML
are never rendered. 404 means no published stable release; HTTP/network/format
failures remain distinct from a successful up-to-date result, retaining previous
known metadata.

A newer release found while the app runs is announced once (`noticedVersion` is
stored at that moment) and the page opens at a quiet moment: not over another
dialog, and not while a text field has the keyboard, so a message being typed
keeps its keystrokes; it opens when focus leaves the field. A release found by
**Check for updates** with the page already open counts as seen.

Until 1.1.2 an update found during a session only changed the menu label and the
page waited for the next start, to avoid a modal over an ongoing chat. Because
checks ran only at startup, an app left open never learned of a release, and one
found at startup was shown only at the start after that; users found it only in
the menu. The maintainer asked for the page to announce new releases (2026-12-01);
the quiet-moment rule keeps the original concern about interrupting chat.

## Verification boundaries

Focused tests exercise numeric versions, strict installer identity, anonymous
transport, size/deadline failures, hourly/manual bounds, coalescing, persistence,
offline/corrupt-file behavior, cancellation, trusted IPC and a persistent modal
opening failure. The Windows synthetic scenario substitutes only the public
metadata HTTP boundary with a local fixture; existing network guards remain
active. It covers welcome startup/menu/restart, update status and browser-boundary
download interception, visible/hidden controls and retained native PCG/video.
The packaged smoke test covers actual protected first-launch welcome and no
repeat on restart, without contacting GitHub or completing a real login.

These tests do not establish a live stable-release download, installer upgrade,
real OAuth/PCG/video acceptance, signing or website deployment. Publication-time
anonymous HTTP checks separately verified the stable `v1.1.0` installer route and
checksum bytes. They do not establish an installed-app cold-start update check,
installer execution or upgrade on another machine.
