# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| 5.x     | Yes       |
| < 5.0   | No        |

## Reporting a Vulnerability

Email: **64996768+mcp-tool-shop@users.noreply.github.com**

Include:
- Description of the vulnerability
- Steps to reproduce
- Version affected
- Potential impact

### Response timeline

| Action | Target |
|--------|--------|
| Acknowledge report | 48 hours |
| Assess severity | 7 days |
| Release fix | 30 days |

## Scope

This tool operates **locally only**.
- **Data touched:** user-created world project files (JSON) on local disk
- **No network egress** — published `@world-forge/*` packages, CLIs, and the local editor make zero external API calls
- **No secrets handling** — does not read, store, or transmit credentials
- **No telemetry** is collected or sent
- **Development & CI:** GitHub Actions CI (`.github/workflows/ci.yml`) uploads automated test coverage and JUnit test results to Codecov via OIDC (`codecov/codecov-action` and `codecov/test-results-action`). This applies only to repository CI runs and never executes in installed packages or user builds.
