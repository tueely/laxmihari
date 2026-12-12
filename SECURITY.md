# Security

This code runs a real shop's till and takes real customers' orders, so please
report security problems privately.

## Reporting a vulnerability

Use GitHub's private reporting:
[Report a vulnerability](https://github.com/tueely/laxmihari/security/advisories/new).
Only the maintainers can see the report.

Please don't open a public issue, and don't test against the live site at
https://laxmihari.tuee.ly. Reproduce the problem on a local copy (see
[CONTRIBUTING.md](CONTRIBUTING.md)).

Include:

- what an attacker could do
- the steps to reproduce it locally
- the files or routes involved, if you know them

We'll reply within a week and tell you what happens next.

## What counts

For example: signing in without a valid PIN, getting past a role's
permissions, seeing another customer's orders or receipts, changing prices or
stock without permission, or getting around the limits on wrong PINs.
