# Security

## Report a vulnerability

Please do not open a public issue. On this repository's GitHub page, choose
**Security → Report a vulnerability** to send a private report. Say what an attacker could
do, the steps to reproduce it, and the SiteGraph version.

Fixes go into the latest release. Older versions are not patched.

## What SiteGraph protects

A site's file describes a real network: what is where, how it is cabled and how it is
addressed. SiteGraph is built so that the file never leaves the device by itself.

- The app makes no network request. The single file's Content-Security-Policy forbids every
  connection and runs only the script that was built into it.
- There is no server, no account and no telemetry. Nothing is sent anywhere, because there is
  nowhere to send it.
- A file that is opened is treated as untrusted. Validation never throws, whatever it is
  given, and a file that breaks a rule is refused with the reason.
- Everything from a file is escaped before it is shown, so text in a file cannot become
  markup or script.
- The app has no runtime dependencies, so there is no third-party code in it to go wrong.

[AGENTS.md](AGENTS.md) names the test that holds each of these.

## What it does not protect against

- Someone who can use your browser profile or your device. The browser's copy of the site
  and the file are not encrypted.
- Where you put the file and how you send it. A file share, an email or a chat keeps its own
  copy under its own rules.
- What you write into it. Do not keep passwords or keys in notes or custom fields; say where
  they are kept instead.
- A changed copy of the app. Download `sitegraph.html` from this repository's releases and
  compare it with the checksum published beside it.
- Browser extensions. They can read any page, this one included.
