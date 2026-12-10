# Retro Chibi Inventory — web

Next.js App Router + TypeScript (strict) frontend for Retro Chibi Inventory. This is the FND-01
scaffold: tooling, design tokens and a placeholder page. There is no authentication, API client,
app shell or product feature in this app yet.

## Prerequisites

- Node.js 22 LTS
- pnpm 12 (`packageManager` is pinned in `package.json`)

## Install

```bash
cd apps/web
pnpm install
```

Create a local environment file from the example and fill in values from the new Supabase project:

```bash
cp .env.example .env.local
```

Only `NEXT_PUBLIC_*` variables belong here. Never add a service-role key, database URL or other
secret to the web app.

## Commands

| Command             | What it does                                             |
| ------------------- | -------------------------------------------------------- |
| `pnpm dev`          | Start the dev server at <http://localhost:3000>          |
| `pnpm build`        | Production build                                         |
| `pnpm start`        | Serve the production build                               |
| `pnpm lint`         | ESLint (Next.js core-web-vitals + TypeScript + Prettier) |
| `pnpm lint:fix`     | ESLint with autofix                                      |
| `pnpm format`       | Format with Prettier                                     |
| `pnpm format:check` | Check formatting without writing                         |
| `pnpm typecheck`    | Generate Next.js route types, then `tsc --noEmit`        |
| `pnpm test`         | Run Vitest once (jsdom, React Testing Library, MSW)      |
| `pnpm test:watch`   | Run Vitest in watch mode                                 |

Full verification:

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## Structure

```
apps/web/
├─ src/
│  ├─ app/
│  │  ├─ globals.css      # Tailwind import, token → utility mapping, base typography
│  │  ├─ layout.tsx       # Root layout, Manrope via next/font
│  │  └─ page.tsx         # Placeholder `/` page
│  ├─ lib/
│  │  └─ query.ts         # Placeholder TanStack Query client factory
│  ├─ styles/
│  │  └─ tokens.css       # CSS-variable design tokens (only file with literal colours)
│  └─ test/
│     ├─ msw/             # MSW handlers and test server
│     └─ setup.ts         # Testing Library + MSW lifecycle
├─ postcss.config.mjs
├─ vitest.config.mts
└─ prettier.config.mjs
```

## Design tokens

`src/styles/tokens.css` holds the colours, type scale, radii, shadows and layout values from
`docs/specs/07-design-system.md`. `src/app/globals.css` maps them to Tailwind utilities through
`@theme inline`, so components use classes such as `bg-surface`, `text-ink-muted`,
`border-border`, `rounded-lg` and `shadow-raised`. Do not add hex colours outside `tokens.css`;
`src/test/scaffold-policy.test.ts` enforces this, along with the public-only `.env.example` rule.

The brand pink (`--brand-pink`) is reserved for the logo asset. It must not be used for UI
controls, links, focus rings or backgrounds.

## Toolchain notes

- Tailwind CSS v4 is processed by `@tailwindcss/postcss` through `postcss.config.mjs`. Next.js 16
  also offers a Turbopack-only Tailwind loader; this scaffold keeps the PostCSS path so webpack
  builds and the documented setup stay valid.
- `pnpm typecheck` runs `next typegen` first because Next.js 16 generates the route types that
  `next-env.d.ts` references.
- Tests run in jsdom. MSW uses `onUnhandledFrame: "error"` so an unstubbed request fails the
  suite instead of silently hitting the network.

## Out of scope here

Authentication, Supabase session handling, API calls, the app shell/navigation, feature pages and
business components belong to later tickets (FND-04 onward).
