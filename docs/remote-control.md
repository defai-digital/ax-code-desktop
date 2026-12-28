# Remote Control

Use a phone browser to work in one AX Code Desktop conversation while you are away from the computer. You approve the
phone once. After that it can send messages, answer questions, allow or deny a tool request and stop a run without
anyone at the desktop. The computer must stay on with Desktop running.

## Connect a phone

1. In AX Code Desktop choose **Remote control** in the conversation title bar or the session menu in the sidebar.
   Desktop prepares a temporary Cloudflare Quick Tunnel. No account, domain or server setup is needed. The first use
   downloads a pinned cloudflared release from GitHub. Desktop verifies its SHA-256 before use and caches it under the
   Desktop data directory.
2. Wait for Desktop to reach the temporary address. This can take several minutes. You can close the dialog
   while waiting. It reopens when the code is ready. Choose **End access** to cancel. If startup fails, check
   network access to GitHub and Cloudflare and choose **Retry**. If the phone cannot open the page, check that its
   network can reach the temporary `trycloudflare.com` address. If the page opens but no code appears, check that
   the phone network allows secure WebSockets, then start a new invitation.
3. Check the conversation title and whether the dialog says that automatic tool approval is on. With it on, work started
   from the phone can use tools without asking anyone.
4. Scan the QR code with your phone camera within five minutes. Keep the QR private. Compare
   all six digits on both screens, then choose **Allow** on Desktop. If they differ, select **End access**.

## Work from the phone

- **Message.** Enter up to 2,000 characters and tap **Send**. The message runs under the conversation's current agent,
  model and permission policy, as if it were typed on the desktop. While a run is working the message joins the
  conversation's queue. An `@` mention stays text: it attaches no file. Messages that start with `/` or `!` are refused, because commands work only on the desktop.
- **Question.** Tap an option or type an answer. A question with several parts or several choices, or one that
  contains a credential, is answered on the desktop.
- **Tool request.** **Allow once** or **Deny**. The phone shows the full command, address or path. Allow is available only
  when that is complete. Project browser actions, destructive commands, sandbox exceptions, shortened or redacted
  commands and unknown tools can only be denied from the phone. A large edit shows its path and says that the change is
  missing. There is no "always" choice.
  When one request replaces another, the buttons pause briefly, so a tap cannot reach the wrong one.
- **Stop.** Ends the current run of the conversation. A stop that arrives late can end a newer run.
- **Locking the phone.** You can lock it, switch apps or reload the page and return at any time during the hour. A
  message sent just before still runs. Leaving the page clears the conversation from it.

The phone reports each action as sent, queued, not sent or uncertain. If you reload while waiting, the tab keeps
the pending request number to match the result. It does not store the message text or replay the request.
After an uncertain result, read the conversation before you send again.

On Desktop you can open other conversations meanwhile. The dialog lists the last five phone actions. Turn on
**Ask here before each phone message** to review messages and answers on the desktop first. Tool requests then stay on
the desktop too. The option is off for every new connection. Finish reviewing a waiting message or answer before
changing this setting. The phone waits for a fresh view after reconnecting before enabling its controls.

Choosing **End access** on the phone immediately clears its view and reconnect credential while it notifies Desktop.
Access ends after one hour, or earlier with **End access** on either device, when the conversation is deleted, archived
or moved, or when the desktop window that started it closes. Ending it blocks new requests. Work that already started
continues. A phone that is offline at that moment cannot be told; it clears the conversation from its screen within
45 seconds and its reconnect credential no longer works.

## Boundaries and verification

Consent is given once, by comparing the codes. Until **End access**, whoever holds the unlocked phone can give this
conversation instructions, so treat it like the unlocked desktop. While a phone is connected Desktop keeps the
computer from going to sleep when idle and keeps its windows running when hidden. Closing a laptop's lid still
suspends it; the phone reconnects after it wakes if the hour has not passed.

A dedicated loopback listener serves just the phone page, its assets and one phone WebSocket. The local
Desktop API and runtime stay private. Cloudflare delivers the browser code over HTTPS and must be trusted: a changed
page could send its own instructions during the hour.
To avoid caching a missing DNS record while Cloudflare is still publishing the address, Desktop queries Cloudflare
DNS over HTTPS for the temporary hostname alone. It checks the phone page over HTTPS with the original hostname
and certificate verification before showing the QR code. The system resolver remains available as a fallback.
The phone retries a failed WebSocket upgrade twice, only before the pairing handshake starts.

[Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) provide temporary access
with best-effort availability. Routing uses a random room identifier. The invitation key travels in
the QR fragment, which the phone removes from browser history. The AkiTTY-derived channel uses Web Crypto, fresh
connection nonces, HKDF-SHA-256, directional AES-GCM keys and ordered counters. Traffic metadata, including frame
sizes, addresses and timing, remains visible to Cloudflare. After approval the phone tab keeps a separate reconnect
credential in its session storage until access ends. The desktop owner token stays on the local API. Room
IDs, invitation links, confirmation codes, live transcripts and requests must stay out of logs and screenshots.

The projection covers the last 24 loaded records and up to 12,000 text characters plus truncation marks. It leaves out
tool output, attachments and synthetic parts. Credential filtering is best effort, and an assistant can quote a file or
tool result in ordinary text. The host accepts one request at a time, checks it against what the conversation is waiting
for and hands it out once. The desktop checks the conversation, directory and target again, then uses the ordinary
message, queue, question, permission or stop client. Policy changes, terminal input, file APIs and native bridges are
outside the phone protocol.

Run the focused checks from the repository root:

```sh
pnpm --dir desktop/packages/web run test server/lib/remote-control
pnpm --dir desktop/packages/ui run test src/components/remote
pnpm --dir desktop/packages/electron run test src/remote-control-presence.test.mjs
```

For a browser check, use an isolated fixture session with a configured model and a second session with different
test text. Verify the phone has no transcript before consent, shows only the selected fixture after approval, sends
exactly one message without a desktop decision, and reconnects after the phone was locked. Hide the desktop window for
longer than five minutes and send again. Check revocation and expiry. Capture only sanitized DOM assertions outside the
pairing screen.
