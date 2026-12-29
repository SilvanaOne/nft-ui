# MinaNFT Frontend (2.0)

Web interface for launching NFT collections and minting, buying, selling, approving, and transferring NFTs on Mina Protocol (`mina:mainnet` and `mina:devnet`).

Built with Next.js 16 (App Router), React 19, Tailwind CSS v4, `@silvana-one/api` 2.0, Radix UI, Biome, and Auro Wallet.

## Prerequisites

- **Node.js 26** (see `.nvmrc` and `package.json`)
- **npm** (`npm ci --ignore-scripts` installs locked dependencies)
- Copy `.env.local.example` to `.env.local` and fill in the required server secrets and Algolia / Upstash Redis / Pinata / OpenAI / MinaTokens API settings for local development.

## Local Development

```bash
npm ci --ignore-scripts
npm run dev
```

The development server listens on [http://localhost:3000](http://localhost:3000).

## Typecheck, Lint, and Unit Tests

```bash
# TypeScript type check
npm run typecheck

# Biome lint check (lint-only; formatting is disabled in biome.json)
npm run lint

# Unit tests (Node.js native test runner)
npm test
```

## Production Builds

Production builds should run in a clean environment without `.env.local` present (matching `.github/workflows/ci.yml`):

```bash
# Offline build verification (placeholder secrets)
NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_CHAIN=mina:devnet \
  MINATOKENS_JWT_KEY=placeholder NFT_ALGOLIA_PROJECT=placeholder \
  NFT_ALGOLIA_KEY=placeholder npm run build

# Mainnet offline build verification
NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_CHAIN=mina:mainnet \
  MINATOKENS_JWT_KEY=placeholder NFT_ALGOLIA_PROJECT=placeholder \
  NFT_ALGOLIA_KEY=placeholder npm run build
```

## Deployment

See [docs/deploy.md](./docs/deploy.md) for the GitHub Actions + Vercel OIDC deployment setup (`devnet` branch -> `devnet.minanft.io`, `mainnet` branch -> `mainnet.minanft.io`, and `minanft.io` once moved to Vercel).
