# Distribution checklist

## Self-hosted

Use the original Dockerfile and compose.yaml for a workshop. Start-BenchOS.cmd
launches Compose on Windows. The native Windows installation can keep its existing
.env.native and port 8081. Do not set DEMO_ONLY for a workshop.

## Hosted demo

1. Create a separate empty Neon PostgreSQL database for synthetic data only.
   Copy the direct connection string with TLS settings from Connect.
2. Create a Render web service from the repository. Choose Docker, main,
   repository root, Dockerfile path ./Dockerfile.demo and health path /api/health.
   Set DATABASE_URL as a secret. Do not import your workstation environment.
   Use one instance. Leave the Docker start command blank.
3. Deploy after the demo CI job passes. Use the HTTPS URL. No admin password or
   simulator token is required. The dedicated image initializes the first schema
   on an empty public schema, rejects an unmarked nonempty database, and generates
   an ephemeral worker token on each boot. Future database schema changes require
   an explicit migration plan. Never reuse workshop credentials or databases.
4. Verify Explore demo, Studio PC, validation, storage retest and report.
   From a local terminal with Node 22+ you can run the API smoke test against
   your own deployment using BASE_URL set to its HTTPS origin without a trailing slash
   and running node deploy/check.mjs. This creates a temporary demo session.
5. Add the HTTPS URL to the GitHub About website and README. The dashboard uses
   synthetic readings. Demo records expire after two hours and are cleaned up
   while the service runs. Sessions are limited to 40 active workspaces. Review
   resource limits, provider logs, billing and dependency alerts before sharing.

The demo runtime excludes the Prisma CLI configuration packages effect and
deepmerge-ts. This does not resolve the advisories in the development lockfile
or original Compose build. Keep the self-hosted stack local and review npm audit
before exposing any service. The Windows agent is not intended for this demo.

## Release

Run BenchOS checks on the exact main commit you plan to tag. Wait for integration,
windows and demo. Download BenchOS-Windows.zip from the workflow run. Verify
the checksum after extracting and run the inventory smoke test on a Windows PC.
Publish a GitHub prerelease on that same commit with a version such as v0.1.0.
Attach the original Windows artifact ZIP and publish the executable SHA256 in the
notes. Explain that the executable is unsigned and needs a separate BenchOS server.
GitHub generates the source archive. Do not upload .env files or the personalized
installer. Link the release from the repository README.
