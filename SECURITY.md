# Security policy

TooMoney keeps people's financial data, so security reports matter a lot.

## Reporting a vulnerability

Please **don't open a public issue**. Report it privately through GitHub instead: the repository's **Security** tab → **Report a vulnerability**. Include what's affected, how to reproduce it, and what an attacker could do with it.

You'll get a reply within a week. Once a fix is out, the report can be made public, with credit to you if you'd like.

Problems in the API, the database or authorization belong to the [backend repository](https://github.com/NetZhizni/TooMoney-backend/security), but reporting them here is fine too.

## Supported versions

Only the latest release gets security fixes. Self-hosted servers should track the `latest` Docker images, or the newest `X.Y` tag.

## Scope

In scope: this web app, its Docker image and nginx config, and how it handles sign-in, synced data and backups.

Out of scope: data on a device someone else already controls, a self-hosted server set up without HTTPS, and problems in third-party services (Firebase, exchange-rate providers) that don't come from how TooMoney uses them.
