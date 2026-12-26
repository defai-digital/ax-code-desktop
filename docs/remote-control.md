# Remote Control

Use a phone browser to watch one AX Code Desktop conversation, propose a follow-up or suggest a reply to one
free-form question. Desktop shows the proposed text for review. Each send or answer requires a separate local
decision. The computer must stay awake with Desktop running on the shared session.

## Set up a relay

This preview is off by default. You need a dedicated HTTPS origin you trust to deliver the phone application.
The relay serves the browser code, so someone who controls that origin can change what runs on the phone and
read shared content. Choose an origin you operate. Do not serve unrelated apps, analytics or third-party scripts
there. No account or managed service is provisioned by Desktop.

1. On the relay machine, use a checkout with the pinned dependencies installed and Node 26 or later. Start the
   separate relay from the repository root. Set the external origin to the exact URL the phone will open.

   ```sh
   AX_CODE_DESKTOP_REMOTE_RELAY=https://phone.example.org node desktop/packages/web/bin/remote-relay.js
   ```

2. The relay binds to 127.0.0.1 on port 8789. Set AX_CODE_RELAY_PORT to change that port. Configure your existing
   HTTPS frontend on the same host to serve this dedicated origin from the **relay port only**. Support WebSocket
   upgrades on /host/ and /phone/, preserve the browser Origin, disable caching and access logging of room paths,
   and rate limit connections. Keep both peers on the same relay process. The relay keeps rooms in memory.
3. Quit Desktop, then launch it with AX_CODE_DESKTOP_REMOTE_RELAY set to the same public origin. For a source
   build, use the normal development setup and run:

   ```sh
   AX_CODE_DESKTOP_REMOTE_RELAY=https://phone.example.org pnpm run dev
   ```

For a same-computer browser test, use http://127.0.0.1:8789 in both processes. A phone needs a reachable HTTPS
origin. Only the relay serves phone assets. Desktop, the renderer API, the terminal and AX Code stay on loopback.
Unset the variable and restart Desktop to disable the feature.

## Pair and work

1. Open the session you want to share. In its title bar choose **Remote control**. Check the session and origin.
   Anyone you approve sees the session title, recent conversation text and new updates, including private content
   in those messages. The projection excludes tool frames, attachments and synthetic parts. Credential filtering
   is best effort. An assistant can quote a file or tool result in ordinary text.
2. Select **Create QR code** and scan with your phone camera within five minutes. Keep the QR private. Compare
   all six digits on both screens, then choose **Allow** on Desktop. If they differ, select **End access**.
3. On the phone, read the latest activity. When the session can accept a follow-up or a single free-form answer,
   enter up to 2,000 characters and tap **Request**. Reopen the highlighted desktop control to review the exact
   text. Reject the proposal or choose **Send** or **Answer**. A confirmed prompt runs under the session's current
   agent, model and normal permission policy, including any existing automatic permissions. Review tools and
   stop agent execution on Desktop. A pending tool permission blocks new phone requests.
4. Leave the phone tab open. After a network interruption it can resume with a separate in-memory credential.
   A reload requires a new QR code. A stale request, a pending proposal from a disconnected phone or an outdated
   question loses its approval opportunity. An uncertain runtime receipt blocks further submissions for the grant.
   Inspect the desktop transcript before starting another grant. No operation is automatically replayed.
5. Choose **End access** to revoke, or **Disconnect** on the phone. Switching sessions, closing the owning view,
   losing the desktop heartbeat for 20 seconds, or reaching the one-hour deadline ends sharing. Closing the dialog
   leaves access active. Revocation blocks future requests. An action already accepted for execution can continue.

## Boundaries and verification

Desktop and the phone both connect outbound. Routing uses a random room identifier. The invitation key travels in
the QR fragment, which the phone removes from browser history. The AkiTTY-derived channel uses Web Crypto, fresh
connection nonces, HKDF-SHA-256, directional AES-GCM keys and ordered counters. Traffic metadata, including frame
sizes, addresses and timing, remains visible to the relay. The desktop owner token stays on the local API. Room
IDs, invitation links, confirmation codes, live transcripts and proposals must stay out of logs and screenshots.

The projection covers the last 24 loaded records and up to 12,000 text characters plus truncation marks. The
phone receives fresh state after reconnect. Only a single request can be pending. The local host checks the
request ID and session revision and claims it once. The desktop rechecks the selected directory and session,
then uses the ordinary message or question client. Permissions, policy changes, terminal input, file APIs, native
bridges and session-wide abort are outside the phone protocol.

Run the focused checks from the repository root:

```sh
pnpm --dir desktop/packages/web run test server/lib/remote-control/remote-control.test.js
pnpm --dir desktop/packages/ui run test src/components/remote/projection.test.ts
```

For a browser check, use an isolated fixture session with a configured model and a second session with different
test text. Verify the phone has no transcript before consent, shows only the selected fixture after approval,
receives a decline, and sends exactly one follow-up after desktop confirmation. Check a brief network drop,
revocation and expiry. Capture only sanitized DOM assertions outside the pairing screen.
