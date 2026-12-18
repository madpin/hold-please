# Security policy

## Reporting a vulnerability

Please report security problems privately. Do not open a public issue.

Use GitHub's private reporting: open the
[Security tab](https://github.com/madpin/hold-please/security/advisories/new) of this
repository and choose **Report a vulnerability**. Include what you found, how to
reproduce it, and which version or commit it affects.

You can expect an acknowledgement within a few days. Fixes land on the default branch
and ship in the next release. Reporters are credited in the advisory unless they prefer
not to be.

## Supported versions

Only the latest release and the default branch receive security fixes.

## Scope

In scope: the server in `apps/server` (API, streaming, the LLM connection and its
SSRF guard, the Alexa endpoint), the web app in `apps/web`, and the container image.

The public instance at https://hold-please.madpin.dev runs this code. Please do not run
load tests or automated scanners against it; test against your own deployment.
