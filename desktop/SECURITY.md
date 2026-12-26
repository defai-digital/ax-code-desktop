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
LAN binding, reverse proxies to Desktop and public tunnels are disabled at runtime.

[Remote Control](../docs/remote-control.md) is disabled by default. When configured, pairing opens a scoped
outbound connection to the specified relay. The relay serves executable browser assets and must be trusted.
Report any cross-session disclosure, consent bypass, stale approval or failure to revoke through the private
reporting process above. Remove invitations, codes and session text from reports.

## Supported Versions

Security fixes are applied to the latest release. There is no LTS or backport policy at this time.
