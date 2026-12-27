# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in AX Code Desktop, please report it responsibly.

**Email:** [techsupport@defai.digital](mailto:techsupport@defai.digital)

Please include:

- Description of the vulnerability
- Steps to reproduce
- Affected version(s)
- Potential impact

I'll acknowledge receipt within 48 hours and aim to provide a fix or mitigation as quickly as possible.

**Please do not open public GitHub issues for security vulnerabilities.**

## Scope

AX Code Desktop handles sensitive context including:

- UI authentication (password-protected sessions, JWT tokens)
- Loopback-only server and IPC boundaries
- Terminal access (PTY sessions)
- Git credentials and SSH keys
- File system operations

Security reports related to any of these areas are especially appreciated.

The UI, server, native bridges and runtime listen on loopback. SSH instance access, remote host switching,
LAN binding and public tunnels to Desktop APIs are disabled at runtime.

[Remote control](../docs/remote-control.md) starts a temporary Cloudflare Quick Tunnel to a separate phone-only
listener after a local gesture. Cloudflare delivers executable browser assets and must be trusted.
The phone receives conversation text only after the owner compares a code and allows it locally. For up to one hour it
can then send instructions to that one conversation, answer its questions, allow a fully shown tool request once, and
stop its run, without another local decision.
Report any cross-session disclosure, consent bypass, stale approval or failure to revoke through the private
reporting process above. Remove invitations, codes and session text from reports.

## Supported Versions

Security fixes are applied to the latest release. There is no LTS or backport policy at this time.
