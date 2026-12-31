# CommandX

[Русский](README.md) · [Roadmap](ROADMAP.md) · [Project board](https://github.com/users/edselyoun89/projects/2/views/1) · [Architecture](docs/ARCHITECTURE.md) · [Releases](https://github.com/edselyoun89/CommandX/releases) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

A browser workspace for developers who manage Linux servers for websites, bots and APIs. Organize hosts by project, check SSH access, run commands, manage files and review resource usage. The interface supports English and Russian, light and dark themes, keyboard shortcuts and reduced motion.

![CommandX landing page](docs/images/commandx.png)

## Run locally

Use Python 3.13, Node.js 24 and npm. The first launch installs dependencies and creates a private environment file and a SQLite database.

- **Windows** — run `Start-CommandX.bat` from the project directory.
- **Linux** — run `bash start.sh` from the project directory.
- Open [the local panel](http://127.0.0.1:8765/), select **EN** and create an account. Leave the launcher running. Press Ctrl+C to stop.

## Verify an email address

Local sign-up works offline. A hosted installation requires [SMTP and an HTTPS origin](DEPLOY.md). New accounts and existing users with unverified addresses receive a six-digit code and a link. Use either in the browser that requested the email within ten minutes, then sign in. Email verification does not replace authenticator-based two-factor protection.

Under **Profile → Sign-in & security**, review the last 15 successful sign-ins and enable an authenticator app. Store the 10 single-use recovery codes separately from your phone. Generating new codes invalidates the previous set and ends all sessions. If you lose your phone, use one recovery code to sign in and a different one to disable two-factor authentication. If your email is unverified, the email challenge consumes an additional code even if delivery fails.

## Connect a host

Open **My servers → Add server** and provide the address, port and SSH login details. Select **Fetch host key** and compare the entire SHA256 fingerprint with the one displayed by your provider’s trusted console. This step sends no SSH credentials. Hosted panels can fetch keys from public addresses on port 22. For other ports, paste or import the verified host key manually. Save and select **Test SSH**. Use **Ctrl+K** to jump to a server, folder or page.

Background monitoring is opt-in. Set thresholds in the server’s Monitoring tab. The overview links recent CPU, memory and disk readings to the corresponding host. Monitoring stops when the backend stops.

![Overview with isolated browser test data](docs/images/overview.png)

## Operating modes

Local installations bind to loopback. Personal servers are unlimited. Local checkout saves a private history of balance changes and subscription periods without charging a card, contacting a merchant or provisioning infrastructure. Hosted service requires separate configuration. See the [deployment guide](DEPLOY.md), [billing guide](BILLING.md) and [verification scope](AUDIT.md).

Before updating, back up the database, environment file and user files together. Never share credentials, private keys or database copies.

Based on [bendyou/CommandX](https://github.com/bendyou/CommandX).
