# Deployment

A push to `devnet` deploys `devnet.minanft.io`, and a push to `mainnet` deploys `mainnet.minanft.io` (and `minanft.io` once the apex domain is moved from Netlify to Vercel).

| | Devnet | Mainnet |
|---|---|---|
| Site | [devnet.minanft.io](https://devnet.minanft.io) | [mainnet.minanft.io](https://mainnet.minanft.io) |
| Branch | `devnet` | `mainnet` |
| GitHub Environment | `devnet` | `production` |
| Vercel Project Variable | `VERCEL_PROJECT_ID` | `VERCEL_PROJECT_ID_MAINNET` |
| Workflow | [deploy-devnet.yml](../.github/workflows/deploy-devnet.yml) | [deploy-mainnet.yml](../.github/workflows/deploy-mainnet.yml) |

Both workflows run [ci.yml](../.github/workflows/ci.yml) first (`typecheck`, Biome `lint`, unit `tests`, offline `next build`, and `npm audit`), then install the pinned Vercel CLI from [ci/vercel/package.json](../ci/vercel/package.json) with `--ignore-scripts`, authenticate via GitHub OIDC (`vercel/authenticate-cli-action`), and upload the workspace directly to Vercel. Vercel has no access to this repository, and no long-lived Vercel API token is stored on GitHub.

> **Note on `ci-kit`:** This repository currently uses standalone workflows matching `ci-kit` standards (SHA-pinned actions, `ubuntu-24.04`, `ignore-scripts=true`, `min-release-age=7`, `ci/vercel/` lockfile, OIDC deployment). Once `ci-kit` finishes development, `ci/repo.toml`, `ci/kit/*`, `Makefile`, and `security-audit.yml` can be synced in without changing the Vercel OIDC policies below.

## Releasing to mainnet

1. Verify all changes on `devnet.minanft.io` using Auro Wallet on Mina Devnet (launch collection, mint NFT, sell/buy/transfer/approve, AI artwork generation, encrypted key backup and decryption).
2. Inspect what will be released: `git fetch && git log --oneline origin/mainnet..devnet`
3. Fast-forward or merge `devnet` into `mainnet` locally and push:

   ```bash
   git checkout mainnet && git pull --ff-only &&
   git merge --no-edit devnet &&
   git push &&
   git checkout devnet
   ```

4. Confirm the GitHub Actions **Deploy mainnet** workflow is green and the deployment on Vercel is **Ready** (Production) on `mainnet.minanft.io` (and `minanft.io` once moved to Vercel).

**To undo a release**, open the mainnet project in Vercel and choose **Instant Rollback**. After a rollback, new deployments do not go live automatically until you promote one in Vercel. **Do not roll back the first release deployed by this workflow**, as earlier deployments predate this setup.

## One-time setup

You need admin rights on `SilvanaOne/nft-ui` and on the Vercel team.

### 1. Uninstall Vercel's GitHub App and revoke OAuth

On GitHub, open **Settings → Applications → Installed GitHub Apps**. If **Vercel** is listed, choose **Configure → Uninstall**. Also revoke Vercel under **Authorized GitHub Apps** if present.

- Sign in to Vercel using email or a passkey so GitHub OAuth is not re-authorized.

### 2. Verify your commit email in Vercel

Vercel deploys a commit only if it matches the commit author email to a Vercel team member:

1. Check your commit email: `git log -1 --format=%ae`
2. In Vercel, open **Account Settings → Emails** and verify that address is listed and confirmed.

### 3. Configure both Vercel projects and disconnect Git

Select the devnet Vercel project (`devnet.minanft.io`) and the mainnet Vercel project (`mainnet.minanft.io`) under the same Vercel team:

1. In each project, open **Settings → Git → Connected Git Repository → Disconnect**.
2. Confirm Node.js version `26.x` is selected in **Settings → Build and Deployment → Node.js Version**.
3. Configure environment variables in each project's **Settings → Environment Variables** (see [.env.local.example](../.env.local.example)):
   - **Devnet project:** `NEXT_PUBLIC_CHAIN=mina:devnet` plus devnet `MINATOKENS_JWT_KEY`, `NFT_ALGOLIA_PROJECT`, `NFT_ALGOLIA_KEY`, `PINATA_JWT`, `OPENAI_API_KEY`, `RATE_LIMIT_KV_URL`, `LOGTAIL_SOURCE_TOKEN`, `LOGTAIL_URL` (`https://` plus the Better Stack source ingesting host), and optional `NEXT_PUBLIC_BETTER_STACK_LOG_LEVEL`, `OPENAI_IMAGE_MODEL`, `MINATOKENS_API_URL`, `NFT_ALGOLIA_INDEX_SUFFIX`, `NEXT_PUBLIC_GOOGLE_ANALYTICS_ID`.
   - **Mainnet project:** `NEXT_PUBLIC_CHAIN=mina:mainnet` plus mainnet keys and dedicated Upstash Redis (`RATE_LIMIT_KV_URL`) and Better Stack (`LOGTAIL_SOURCE_TOKEN` and `LOGTAIL_URL`).
   - Note: `@logtail/next` 0.5.1 sends logs to Better Stack only when **both** `LOGTAIL_SOURCE_TOKEN` and `LOGTAIL_URL` are set; otherwise server logs and `/api/log` events go only to the console.

### 4. Recreate GitHub Environments before pushing deploy workflows

1. Ensure both `devnet` and `mainnet` branches exist on GitHub.
2. Open **Settings → Environments** in `SilvanaOne/nft-ui` and **first delete any existing environments created by Vercel's app** (such as `Production` or `Preview`). GitHub treats environment names case-insensitively, so creating `production` while `Production` still exists would reuse `Production` and cause the case-sensitive Vercel OIDC `sub` claim below to mismatch.
3. Create the two fresh lowercase environments:
   - `devnet` — Deployment branches: selected branches → `devnet`.
   - `production` — Deployment branches: selected branches → `mainnet` (optionally add required reviewers).

### 5. Add Vercel CLI OIDC Policies (Custom provider)

In **each** Vercel project, open **Settings → Build and Deployment → OIDC Policies → Add** next to **Vercel CLI Policies**.

Choose **Custom provider** (do **not** choose *GitHub Actions*, which prompts to install the Vercel GitHub App).

| Field | Devnet project (`devnet.minanft.io`) | Mainnet project (`mainnet.minanft.io`) |
|---|---|---|
| Policy name | `deploy-devnet` | `deploy-mainnet` |
| Provider | Custom provider | Custom provider |
| Issuer URL | `https://token.actions.githubusercontent.com` | `https://token.actions.githubusercontent.com` |
| Claim `aud` | `https://github.com/SilvanaOne` | `https://github.com/SilvanaOne` |
| Claim `sub` | `repo:SilvanaOne/nft-ui:environment:devnet` | `repo:SilvanaOne/nft-ui:environment:production` |
| Claim `repository` | `SilvanaOne/nft-ui` | `SilvanaOne/nft-ui` |
| Claim `ref` | `refs/heads/devnet` | `refs/heads/mainnet` |
| Commands | `deploy` | `deploy` |
| Token lifetime | `20 minutes` (or next longer option) | `20 minutes` (or next longer option) |

Because both workflows set `environment:` on the `deploy` job, GitHub emits `repo:<owner>/<repo>:environment:<env>` as `sub` instead of `ref:refs/heads/...`. The values above must match exactly.

### 6. Add GitHub Actions Variables

Open **Settings → Secrets and variables → Actions → Variables** and add:

| Variable | Value | Where to find it in Vercel |
|---|---|---|
| `VERCEL_ORG_ID` | `team_...` | Team **Settings → General** |
| `VERCEL_PROJECT_ID` | `prj_...` | Devnet project **Settings → General** |
| `VERCEL_PROJECT_ID_MAINNET` | `prj_...` | Mainnet project **Settings → General** |

Add these as **Variables**, not Secrets.

### 7. Protect branches with Repository Rulesets

Open **Settings → Rules → Rulesets** and add a ruleset targeting `mainnet` and `devnet`:

- Restrict deletions.
- Block force pushes.
- Do **not** add *Require status checks to pass* (`gate`) to the ruleset: local merges pushed directly to `devnet` or `mainnet` do not yet have a check on the new merge commit, so GitHub would reject the push. Both deploy workflows already gate deployment on `ci` (`needs: [ci]`).
- Enable **Dependabot alerts** and disable automatic Dependabot pull requests (upgrades follow the 7-day release-age cooldown in `.npmrc`).

### 8. Verify first deployment

1. Check **GitHub → Actions**: both `ci` (`gate`) and `deploy` jobs are green.
2. Check **Vercel → Deployments**: latest deployment is **Ready** (Production) on the expected domain (`devnet.minanft.io` or `mainnet.minanft.io`).
3. Check the Vercel build log for `Node …: patched (eMudhra)` (confirming Vercel's Node runtime does not trust the compromised CA).

## Troubleshooting

| Symptom | Cause and Fix |
|---|---|
| `Failed to exchange OIDC token for Vercel access token` | Verify Issuer URL and all four claims (`aud`, `sub`, `repository`, `ref`) match Step 5, especially `sub` using `:environment:devnet` / `:environment:production` (make sure any old capitalized `Production` environment was deleted in Step 4), and ensure only one policy matches. |
| `The "team" input must be a canonical Vercel team ID` | `VERCEL_ORG_ID` is missing, stored as a Secret instead of a Variable, or is a slug rather than `team_...`. |
| `Project not found` / missing `VERCEL_PROJECT_ID` | Confirm `VERCEL_PROJECT_ID` (devnet) and `VERCEL_PROJECT_ID_MAINNET` (mainnet) are saved as GitHub Variables and match the project holding the OIDC policy. |
| `Vercel couldn't match the commit author` | Verify commit email in Vercel **Account Settings → Emails** (Step 2) and merge locally rather than via GitHub web merge commits. |
| Server logs or `/api/log` events are missing in Better Stack | Confirm both `LOGTAIL_SOURCE_TOKEN` and `LOGTAIL_URL` (`https://<ingesting-host>`) are set in Vercel Environment Variables. |
| Do not run `vercel` directly from your local working tree | Even with `.vercelignore`, deploy exclusively through GitHub Actions so builds are reproducible and clean. |
