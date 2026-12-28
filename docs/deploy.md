# Deployment

A push to `devnet` deploys `devnet.minanft.io`, and a push to `mainnet` deploys `mainnet.minanft.io` (and `minanft.io` once the apex domain is moved from Netlify to Vercel).

| | Devnet | Mainnet |
|---|---|---|
| Site | [devnet.minanft.io](https://devnet.minanft.io) | [mainnet.minanft.io](https://mainnet.minanft.io) |
| Branch | `devnet` | `mainnet` |
| GitHub Environment | `devnet` | `production` |
| Vercel project | `nft-ui-devnet` | `nft-ui-mainnet` |
| Workflow | [deploy-devnet.yml](../.github/workflows/deploy-devnet.yml) | [deploy-mainnet.yml](../.github/workflows/deploy-mainnet.yml) |

Both workflows run [ci.yml](../.github/workflows/ci.yml) first (`typecheck`, Biome `lint`, unit `tests`, offline `next build`, and `npm audit`), then install the pinned Vercel CLI from [ci/vercel/package.json](../ci/vercel/package.json) with `--ignore-scripts`, authenticate via GitHub OIDC (`vercel/authenticate-cli-action`), and upload the workspace directly to Vercel. Vercel has no access to this repository, and no long-lived Vercel API token is stored on GitHub.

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

## Set up once

You need admin rights for this repository and for the Vercel team.

### 1. Remove Vercel's GitHub app
On GitHub, open **Settings → Applications → Installed GitHub Apps**. If Vercel is listed, uninstall it. Sign in to Vercel by email or with a passkey, so that the app does not come back.

### 2. Check your commit address
Vercel deploys a commit only if its author is a member of the team. Compare `git log -1 --format=%ae` with **Account Settings → Emails** in Vercel.

### 3. The Vercel projects
The projects `nft-ui-devnet` and `nft-ui-mainnet` are managed as code with Pulumi, outside of this repository. This covers their settings, domains and the rule that lets the workflows sign in. Don't change them by hand on Vercel: the next Pulumi run undoes it.

- **A new environment variable** must be added to the Pulumi configuration before the code that needs it is deployed. [.env.local.example](../.env.local.example) lists all of them.
- **A changed value** works only after a new deployment.
- **The sign-in rule** accepts only this repository, only the branch of the site, only the command `deploy`, and only the project of the site. So the workflows need no secrets and no variables on GitHub.

If you rename a project, change its name after `--project` in the workflow too.

### 4. Protect the branches
Open **Settings → Rules → Rulesets** and add a ruleset for `devnet` and `mainnet` with **Restrict deletions** and **Block force pushes**. Don't require a status check: GitHub would refuse the push of a merge commit, because it has no check yet. The deployment waits for the checks anyway.

### 5. Verify a deployment
1. On GitHub, open **Actions**: the jobs `ci` and `deploy` are green.
2. In Vercel, open **Deployments**: the newest one is **Ready** (Production).
3. The build log shows `Node …: patched (eMudhra)`. This confirms that the Node.js of Vercel does not trust the compromised certificate authority.

## Troubleshooting

| Symptom | Cause and Fix |
|---|---|
| `Failed to exchange OIDC token for Vercel access token` | The sign-in rule in Vercel must fit the repository and the branch. Only one rule may fit. |
| `Command "vercel deploy" requires confirmation` | The project after `--project` does not exist, or the sign-in rule does not include it. |
| `Vercel couldn't match the commit author` | Verify commit email in Vercel **Account Settings → Emails** (Step 2) and merge locally rather than via GitHub web merge commits. |
| Server logs or `/api/log` events are missing in Better Stack | Confirm both `LOGTAIL_SOURCE_TOKEN` and `LOGTAIL_URL` (`https://<ingesting-host>`) are set for the project. |
| Do not run `vercel` directly from your local working tree | Even with `.vercelignore`, deploy exclusively through GitHub Actions so builds are reproducible and clean. |
