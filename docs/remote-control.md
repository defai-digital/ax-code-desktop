# Remote Control

Use a phone browser to watch one AX Code Desktop conversation, propose a follow-up or suggest a reply to one
free-form question. Desktop shows the proposed text for review. Each send or answer requires a separate local
decision. The computer must stay awake with Desktop running on the shared session.

## Share a session

1. In AX Code Desktop choose **Share session** in the conversation title bar or the session menu in the sidebar.
   Desktop selects that conversation and prepares a temporary Cloudflare Quick Tunnel. No account, domain or
   server setup is needed. The first share downloads a pinned cloudflared release from GitHub. Desktop verifies
   its SHA-256 before use and caches it under the Desktop data directory.
2. Wait for Desktop to reach the temporary address. This can take several minutes. You can close the dialog
   while waiting. It reopens when the code is ready. Choose **End access** to cancel. If startup fails, check
   network access to GitHub and Cloudflare and choose **Retry**.
3. Check the session title. Anyone you approve sees recent conversation text and live updates, including private
   content in messages. The projection excludes tool frames, attachments and synthetic parts. Credential filtering
   is best effort. An assistant can quote a file or tool result in ordinary text.
4. Scan the QR code with your phone camera within five minutes. Keep the QR private. Compare
   all six digits on both screens, then choose **Allow** on Desktop. If they differ, select **End access**.
5. On the phone, read the latest activity. When the session can accept a follow-up or a single free-form answer,
   enter up to 2,000 characters and tap **Request**. Reopen the highlighted desktop control to review the exact
   text. Reject the proposal or choose **Send** or **Answer**. A confirmed prompt runs under the session's current
   agent, model and normal permission policy, including any existing automatic permissions. Review tools and
   stop agent execution on Desktop. A pending tool permission blocks new phone requests.
6. Leave the phone tab open. After a network interruption it tries to resume with a separate in-memory credential.
   Desktop ends the share if the phone fails to reconnect within 45 seconds of disconnecting.
   Leaving or reloading the phone page clears its view and requires a new QR code. A draft is cleared when
   the question changes or the composer switches between a follow-up and an answer.
   A stale request, a pending proposal from a disconnected phone or an outdated
   question loses its approval opportunity. An uncertain runtime receipt blocks further submissions for the grant.
   Inspect the desktop transcript before starting another grant. No operation is automatically replayed.
7. Choose **End access** to revoke, or **Disconnect** on the phone. Switching sessions, closing the owning view,
   losing the desktop heartbeat for 20 seconds, or reaching the one-hour deadline ends sharing. Closing the dialog
   leaves access active. Revocation blocks future requests. An action already accepted for execution can continue.

## Boundaries and verification

A dedicated loopback listener serves just the phone page, its assets and one phone WebSocket. The local
Desktop API and runtime stay private. Cloudflare delivers the browser code over HTTPS and must be trusted.
[Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) provide temporary access
with best-effort availability. Routing uses a random room identifier. The invitation key travels in
the QR fragment, which the phone removes from browser history. The AkiTTY-derived channel uses Web Crypto, fresh
connection nonces, HKDF-SHA-256, directional AES-GCM keys and ordered counters. Traffic metadata, including frame
sizes, addresses and timing, remains visible to Cloudflare. The desktop owner token stays on the local API. Room
IDs, invitation links, confirmation codes, live transcripts and proposals must stay out of logs and screenshots.

The projection covers the last 24 loaded records and up to 12,000 text characters plus truncation marks. The
phone receives fresh state after reconnect. Only a single request can be pending. The local host checks the
request ID and session revision and claims it once. The desktop rechecks the selected directory and session,
then uses the ordinary message or question client. Permissions, policy changes, terminal input, file APIs, native
bridges and session-wide abort are outside the phone protocol.

Run the focused checks from the repository root:

```sh
pnpm --dir desktop/packages/web run test server/lib/remote-control
pnpm --dir desktop/packages/ui run test src/components/remote
```

For a browser check, use an isolated fixture session with a configured model and a second session with different
test text. Verify the phone has no transcript before consent, shows only the selected fixture after approval,
receives a decline, and sends exactly one follow-up after desktop confirmation. Check a brief network drop,
revocation and expiry. Capture only sanitized DOM assertions outside the pairing screen.
