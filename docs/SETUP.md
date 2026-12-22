# Setup guide

Everything needed to run, add and maintain client sites, in one place. For
changing the engine's code, see the [README](../README.md). For clients editing
their own site, see `EDITING.md` in their repo.

## The pieces

| Piece | Where it lives | What it does |
|---|---|---|
| **Engine** | GitHub `Lemon-Grove-Mgmt/lemon-real-estate-engine` (public) | Design, page templates, content rules and editor setup shared by every site |
| **Content template** | GitHub `Lemon-Grove-Mgmt/lemon-real-estate-template` (public, template repo) | Starter content repo. Every client repo is created from it |
| **Client repo** | GitHub, one per client, all in the `Lemon-Grove-Mgmt` org (private) | That client's text, images and settings. Editor saves are commits here |
| **Pages project** | Cloudflare, one per client, all in the Lemon Grove account | Builds the client repo + engine and serves the site |
| **Sign-in Worker** | Cloudflare Worker `lemon-grove-auth` in the Lemon Grove account, `https://lemon-grove-auth.clients-lemon-grove.workers.dev`. Config in GitHub `Lemon-Grove-Mgmt/lemon-cms-auth` (private) | Handles "Sign in with GitHub" for every site's editor |
| **OAuth app** | GitHub, Lemon-Grove-Mgmt org → Settings → Developer settings → OAuth Apps → *Lemon Grove Site Editor* | The app clients approve when they sign in |
| **Build check** Action | Engine repo, `.github/workflows/build.yml` | Builds the engine against the template on every push and PR |
| **Deploy all clients** Action | Engine repo, `.github/workflows/deploy-all.yml` | Rebuilds every client site after an engine change |

The sign-in Worker and the OAuth app are shared. There is one of each, no
matter how many clients there are.

## How it fits together

```
 Client edits in https://their-site/admin/
        │  1. "Sign in with GitHub" opens a popup to the sign-in Worker
        ▼
 lemon-grove-auth Worker ──▶ GitHub login ──▶ back to Worker /callback
        │  2. Worker checks the site is in ALLOWED_DOMAINS, hands the editor a token
        ▼
 Editor saves ──▶ commit to the client repo on GitHub
        │  3. GitHub tells Cloudflare about the commit
        ▼
 Cloudflare Pages build: clone client repo → clone engine (main) → build → publish
        │  4. live in ~1–2 minutes; a failed build leaves the old site up
        ▼
 https://their-site/

 You merge to engine main ──▶ Build check ──▶ Deploy all clients
        └── rebuilds every Lemon Grove site that clones main, plus each hook
            in DEPLOY_HOOKS ──▶ every site rebuilds with the new engine

 You push to engine develop ──▶ Build check ──▶ Deploy stage
        └── POSTs STAGE_DEPLOY_HOOK ──▶ stage rebuilds with the new develop
```

**Where builds run:** on Cloudflare, not GitHub Actions. Cloudflare builds
every branch at its own preview address (which the editor's preview and review
modes rely on), and client repos then need no workflow files or API keys.
GitHub Actions only checks the engine and sends the rebuild signal.

## Build settings (every Pages project)

| Setting | Value |
|---|---|
| Production branch | `main` |
| Build command | `git clone --depth 1 https://github.com/Lemon-Grove-Mgmt/lemon-real-estate-engine.git engine && cd engine && npx -y pnpm@10.10.0 install --frozen-lockfile && CLIENT_DIR=.. npx -y pnpm@10.10.0 build` |
| Build output directory | `engine/dist` |
| Root directory | *(empty)* |
| Environment variable | `NODE_VERSION=24`; with a `fund` block also `FUND_OWNER`, `FUND_COMPANY_WALLET` and `FUND_MANAGEMENT_FEE_WALLET` |
| Preview deployments | All branches |

Why it looks like this:

- **pnpm via `npx`**: Cloudflare only installs pnpm when the connected repo has
  a pnpm lockfile. Client repos don't, since the lockfile is in the engine.
- **Node 24**: Astro needs Node 22.23.4 or newer.
- **`CLIENT_DIR=..`**: the engine is cloned *inside* the client repo, so the
  client's files are one folder up.

Optional environment variables, which override `site.config.json`:
`CMS_REPO`, `SITE_URL`, `CMS_AUTH_URL`.

## Adding a new client

**The quick way:** the private `Lemon-Grove-Mgmt/lemon-grove-ops` repo has a
script, `scripts/new-client.sh`, and a Claude Code skill, `/real-estate-new-client`,
that do steps 1 to 4 below for a site in the Lemon Grove account, then check
the site. The steps here are the manual reference for what they do.

By hand, allow about 20 minutes. Do the steps in order.

Every client repo lives in the `Lemon-Grove-Mgmt` GitHub org, and every
client site is built and served from the Lemon Grove Cloudflare account. Two
things are set up once for the whole org, not per client:

- [ ] Cloudflare's GitHub app is installed on `Lemon-Grove-Mgmt` (the first
      **Connect to Git** in the Lemon Grove account asks for it; give it access
      to all repos, or add each new client repo as you go)
- [ ] The **Lemon Grove Site Editor** sign-in app is owned by `Lemon-Grove-Mgmt`,
      so the org doesn't need to approve it. A repo in another org (stage, in
      `lumen8-labs`) may need that org to approve it at
      `https://github.com/organizations/<org>/settings/oauth_application_policy`;
      otherwise the editor says "you don't have access to the repository".

### 1. GitHub

1. Create the client repo from the template: on
   `Lemon-Grove-Mgmt/lemon-real-estate-template` click **Use this template**,
   choose `Lemon-Grove-Mgmt` as the owner, and make it **private**. Name it
   after the client, e.g. `acme-realty`.
2. In the new repo, edit `site.config.json`:

   ```json
   {
     "repo": "Lemon-Grove-Mgmt/acme-realty",
     "branch": "main",
     "siteUrl": "https://www.client-site.com",
     "authUrl": "https://lemon-grove-auth.clients-lemon-grove.workers.dev",
     "listingsPath": "properties"
   }
   ```

   `listingsPath` is the URL prefix for listing pages (`/properties/harbor-view-lofts/`).
   The editor and the site call these **Projects**; "listing" in this guide, in
   `content/listings` and in the code is the same thing, a project's page.
   Until the custom domain is live, `siteUrl` can be the `*.pages.dev` address.

   **Only for a client with on-chain investing**, add a `fund` block. It turns
   on the wallet pages and the "Investment" group in the listing editor (see
   [WALLET_PLAN.md](WALLET_PLAN.md)). Leave it out otherwise: without it the
   site is built exactly as before.

   ```json
   "fund": {
     "chainId": 97,
     "factories": ["0x4F0810b75e9703FB44528144A52113bF1f829fCb"],
     "lens": "0x1a6a4698994443De3366216607B5aB8e92E7ec24",
     "walletConnectProjectId": "…",
     "indexerUrl": "https://…",
     "walletFactory": "0x61F3Cc24ee669A89c4CC67c6363F7df63046Db42"
   }
   ```

   `chainId` is 97 (BSC testnet) or 56 (BSC). `factories` and `lens` come
   from real-estate-fund's `contracts/deployments/`: `bsc-latest.json` for
   mainnet, `bscTestnet*-latest.json` for testnet. For mainnet that's
   VERSION 6, on the factory redeployed 2026-11-30 for the new Loans pool:

   | Mainnet (`chainId` 56) | Value |
   |---|---|
   | `factories` | `["0x77E9dCdc28691a016f5B4e1ef7A2C4e6f5CD9a68"]` |
   | `lens` | `0x1Ebe90dF6d4F620A8A4f4d223C880d392ca5D34f` |
   | `indexerUrl` | `https://real-estate-indexer-mainnet.clients-lemon.workers.dev` |

   The earlier mainnet factories (`0x7bB9…CF79`, VERSION 6, and
   `0xA3cC…d00c`, VERSION 5) are tied to the Loans contracts retired on
   2026-11-29, which no longer answer: don't use them. The example above is the testnet sandbox that the stage
   site and the testnet indexer use.

   `walletConnectProjectId` is loans-dapp's Reown project ID. It has no
   domain allowlist, so there's nothing to set up per site. Without it, only
   browser wallets can connect.

   `indexerUrl` is real-estate-fund's indexer Worker for the same chain and
   factory: `real-estate-indexer-mainnet` for mainnet, `real-estate-indexer`
   for testnet. It feeds the lists and history on `/manage/`. Add the site's
   domains, including its `*.pages.dev` address, to that indexer's
   `DASHBOARD_ORIGIN` (real-estate-fund `docs/MAINNET_HANDOFF.md`). Both
   indexers stay where they are: a site in the Lemon Grove account uses them
   across accounts by its domain alone. Without `indexerUrl`, `/manage/`
   works but says those lists are unavailable, and it only finds projects a
   listing links to or that were created in that browser.

   `walletFactory` is optional: real-estate-fund's WalletFactory, for a
   company that holds funds for its investors and wants one address for
   each of them. With it, a project on `/manage/` gets an **Investor
   wallets** page (create a wallet, approve it, add funds, deposit, pay
   out) and `/portfolio/` shows the positions those wallets hold. The page
   shows only to the site's trusted owners, to an address holding the
   factory's creator role, and to an address that already owns a wallet. Investors who come on their own are unaffected. The
   example is the BSC testnet factory; on mainnet (`chainId` 56) it is
   `0x077785b9d103c17e454a163CD3510cf2ddD9729e`. Two things have to be true before an owner can
   create wallets:

   - The factory's admin has given the owner's address the creator role
     (`grantRole(keccak256("CREATOR_ROLE"), owner)` on the factory). Without
     it the page says so and **Create wallet** stays off. The role alone
     is enough to see the page: the address doesn't have to be one of the
     site's trusted owners.
   - The owner's address is the one that will own the wallets. Whoever
     controls it controls every investor wallet, so use a multisig in
     production.

   The site keeps no record of which wallet belongs to which investor. The
   owner picks a reference for each (such as `INV-0001`); the wallet's
   address is worked out from it, so it can't be changed afterwards. It
   also becomes the wallet's name on the page, which the owner can change
   at any time; names are remembered in that browser only. Keep the list of references in the company's own records.
   On another computer, typing a whole reference in **Find a wallet** shows
   its wallet and offers to name it (all capitals or all lower case is
   also tried); part of a reference only finds
   wallets already named in that browser.
   A wallet can also be created without a reference: the factory then
   picks its address, which can't be worked out again from a reference, so
   the company has to record the address itself.

   A mistake in this block fails the build with a message naming the field.

   **The owner wallet** is the one wallet that owns this client's projects.
   It's the `FUND_OWNER` environment variable on the client's Pages project
   (Settings → Variables and secrets), not anything in the client repo or the
   editor, so nobody with editor or repo access can change it. A project
   shows on the site only if that wallet owns it, and only that wallet sees
   **New project** on `/manage/`, where the Owner is fixed to it. One site,
   one company: there is no list.

   `FUND_COMPANY_WALLET` and `FUND_MANAGEMENT_FEE_WALLET`, set the same way, are the
   company wallet (receives development funds) and the management fee wallet
   of every project created on `/manage/`: the form shows them and they can't
   be edited there. Without one, the form asks for that wallet and defaults
   to the connected wallet.

   The client sees all three in the editor under **Site settings → Project
   owners**, which only displays them.

   A wrong address in any of them fails the build with a message naming the
   variable. A site with no `FUND_OWNER` yet falls back to a
   `"trustedOwners": ["0x…"]` list in this `fund` block, with a build
   warning; set the variable, then remove the list. Changing a variable needs
   a rebuild (Deployments → Retry).

   Role holders manage their projects at `/manage/` on the client's site. It
   isn't in the navigation; a **Manage** link appears in the header once
   their wallet connects. The owner wallet also creates projects there (**New
   project**), then links each one to a listing from the editor. `/manage/`
   lists every project the owner wallet created and owns, whether or not a
   listing links to it yet. When a project's ownership moves, change
   `FUND_OWNER` to the new owner and rebuild before they accept. The site then
   follows the new owner, so move every project together.

   Then fill in **Site settings → Investor disclosures** in the client's
   editor, with text counsel has reviewed ([SAMPLE_DISCLOSURES.md](SAMPLE_DISCLOSURES.md)
   is a starting point). Investing stays off until the acknowledgments and
   the deposit confirmation are there.
3. Have each of the client's editors create their own GitHub account with
   two-factor sign-in. Add them to **their repo only** as outside
   collaborators with **Write** access (repo → Settings → Collaborators →
   Add people). Don't make them org members: every client shares the org, and
   members can see other clients' repos.

   **Don't add branch protection to `main`**: it blocks saving in "publish
   straight away" mode.

### 2. Cloudflare Pages

1. In the Lemon Grove Cloudflare account, go to **Workers & Pages → Create →
   Pages → Connect to Git**.
2. Choose `Lemon-Grove-Mgmt`. If the new repo isn't listed, Cloudflare's GitHub
   app only has access to some repos: add this one in the app's settings on
   GitHub.
3. Pick the client repo and enter the [build settings](#build-settings-every-pages-project) above.
4. Save and deploy. The first build takes about two minutes.
5. Add a custom domain under the project's **Custom domains** tab, then update
   `siteUrl` in `site.config.json` to match.

### 3. Sign-in Worker: allow the site

Add the site's hostnames to `ALLOWED_DOMAINS` in `wrangler.toml` in the
`Lemon-Grove-Mgmt/lemon-cms-auth` repo (cloned at `~/Sites/lemon-cms-auth`),
commit and push, then redeploy:

```toml
ALLOWED_DOMAINS = "lemon-real-estate-stage.pages.dev,*.lemon-real-estate-stage.pages.dev,www.client-site.com,client-project.pages.dev,*.client-project.pages.dev"
```

```sh
cd ~/Sites/lemon-cms-auth && wrangler deploy
```

Include the `*.<project>.pages.dev` wildcard so editors work on preview
addresses too. A site that isn't on the list gets "Your domain is not allowed
to use the authenticator".

### 4. Engine updates (Deploy all clients)

**A site in the Lemon Grove Cloudflare account needs nothing here.** Deploy all
clients asks that account for every Pages project whose build command clones
this engine's main, and rebuilds each one. This uses two engine secrets, set
once: `CLOUDFLARE_API_TOKEN` (a Cloudflare API token with Account →
Cloudflare Pages → Edit, limited to the Lemon Grove account) and
`CLOUDFLARE_ACCOUNT_ID`. A project whose build command clones another branch
with `--branch` (stage) is skipped.

Only a site in **another** Cloudflare account needs a deploy hook:

1. In the Pages project: **Settings → Builds → Deploy hooks**, then add a hook
   named `deploy-all` on branch `main`.
2. Add a line to the engine's `DEPLOY_HOOKS` secret. Setting the secret
   replaces the whole value, so include every existing line:

   ```
   new-company-demo https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/…
   client-name      https://api.cloudflare.com/client/v4/pages/webhooks/deploy_hooks/…
   ```

   ```sh
   gh secret set DEPLOY_HOOKS -R Lemon-Grove-Mgmt/lemon-real-estate-engine
   ```

   GitHub never shows the secret again, so keep the full list somewhere safe,
   such as your password manager.
3. Test it: engine repo → **Actions → Deploy all clients → Run workflow**. The
   log should show `✓ client-name: build queued`.

### 5. Check and hand over

- [ ] Site loads at its live address, including a listing page and `/about/`
- [ ] `https://<site>/admin/` → **Sign in with GitHub** works for you and the client
- [ ] `curl -sI https://<site>/` shows a `content-security-policy` header
- [ ] Save a small edit, and it's live within about two minutes
- [ ] With a `fund` block: the site's domains are in the indexer's
      `DASHBOARD_ORIGIN` (when it has an `indexerUrl`), and a wallet
      connects on a linked listing
- [ ] Send the client their `/admin/` link and point them to `EDITING.md`

## The stage site

A test client for trying engine changes and the editor without touching real
sites or the template.

| | |
|---|---|
| Site | <https://lemon-real-estate-stage.pages.dev> (editor at `/admin/`) |
| Content repo | `lumen8-labs/lemon-real-estate-stage` (private, made from the template) |
| Pages project | `lemon-real-estate-stage`, Lumen8 Team Cloudflare account |
| Engine branch | `develop`: its build command clones with `--branch develop`, so stage (and its branch previews) runs the engine's develop, not main |
| Deploy hook | `engine-develop`, saved in the engine secret `STAGE_DEPLOY_HOOK`. Not in `DEPLOY_HOOKS`: a merge to main doesn't need to rebuild a site that runs develop |

Every push to the engine's `develop` that changes the built site runs the
**Deploy stage** Action (`.github/workflows/stage.yml`): the build check, then
the stage hook. Stage is live with the new develop about two minutes later, with
no commit to the stage repo needed. To rebuild by hand once this workflow is on
main: engine repo → Actions → Deploy stage → Run workflow (pick `develop`).

Stage holds a full fake demo, *Keystone Estates* (8 sample properties with
illustrations), so layout changes can be checked against realistic content.
The template itself only has generic placeholders. Edits in the stage editor
change only the stage repo. To undo test edits, revert the commits in the
stage repo.

## Shared sign-in: how it's set up

Already done. This is the record, for rebuilding it if needed.

**OAuth app** (Lemon-Grove-Mgmt org → Settings → Developer settings → OAuth Apps):

| Field | Value |
|---|---|
| Application name | Lemon Grove Site Editor |
| Homepage URL | <https://lemon-real-estate-stage.pages.dev> (only shown on GitHub's approval screen) |
| Authorization callback URL (OAuth "redirect URI") | `https://lemon-grove-auth.clients-lemon-grove.workers.dev/callback`, the only one needed for every site |
| Allow wildcard matching | Off |
| Enable Device Flow | Off |
| Expire user access tokens | On (editors sign in again about once a day) |

**Worker** (`lemon-grove-auth`, Lemon Grove Cloudflare account; config repo `lemon-cms-auth`):

- Code is Sveltia's official [sveltia-cms-auth](https://github.com/sveltia/sveltia-cms-auth),
  unmodified. Only `wrangler.toml` is ours. It sets the Worker name, the
  account, `ALLOWED_DOMAINS` and `GITHUB_CLIENT_ID`.
- `GITHUB_CLIENT_SECRET` is a Worker secret, never in a file. To rotate it,
  generate a new secret on the OAuth app page, then run
  `wrangler secret put GITHUB_CLIENT_SECRET` in `~/Sites/lemon-cms-auth` and
  delete the old secret on GitHub.
- To rebuild from scratch: clone `Lemon-Grove-Mgmt/lemon-cms-auth`, run
  `wrangler deploy`, then set the secret. Pull upstream updates with
  `git pull upstream main` (see `LEMON.md` in that repo).
- **Never leave `ALLOWED_DOMAINS` empty.** Empty means any website could
  receive sign-in tokens.

**What the sign-in can access:** the token acts as the signed-in person's own
GitHub account, and only reaches repos they can already reach. It's stored in
their browser, not on our servers.

## Day-to-day

| Task | How |
|---|---|
| Change the design or features | Branch in the engine, open a PR, make sure Build check passes, merge. Deploy all clients rebuilds every site. See the README's rules: content changes must stay backwards compatible. |
| Rebuild every site manually | Engine repo → Actions → Deploy all clients → Run workflow |
| Rebuild one site | Cloudflare → the Pages project → Deployments → Retry, or make any commit to its repo |
| Add or change a client domain | Pages project → Custom domains, then `siteUrl` in `site.config.json` and `ALLOWED_DOMAINS` in the Worker |
| Remove a client | Remove their hostnames from `ALLOWED_DOMAINS` (then redeploy the Worker). Deleting their Pages project takes them off Deploy all clients; a site outside the Lemon Grove account also needs its line removed from `DEPLOY_HOOKS` |
| A client leaves and takes the site | Transfer their repo from `Lemon-Grove-Mgmt` to their own GitHub org or account (repo → Settings → Transfer), and update `repo` in `site.config.json`. They need their own Pages project (same build settings), and either stay on the shared sign-in or set up their own OAuth app and Worker copy (about 10 minutes) and change `authUrl`. Then remove them as above |

## Troubleshooting

| Symptom | Cause / fix |
|---|---|
| Editor: "you don't have access to the repository" after signing in | The repo's org hasn't approved the OAuth app (only needed outside `Lemon-Grove-Mgmt`; see the one-time setup under [Adding a new client](#adding-a-new-client)), or the person isn't a collaborator on that client's repo |
| Sign-in popup: "Your domain is not allowed to use the authenticator" | Add the hostname to `ALLOWED_DOMAINS` and redeploy the Worker |
| Sign-in popup: "OAuth app client ID or secret is not configured" | Worker is missing `GITHUB_CLIENT_ID` or the `GITHUB_CLIENT_SECRET` secret |
| Cloudflare build: `No preset version installed for command pnpm` | Build command isn't using `npx -y pnpm@…`. Copy it from [build settings](#build-settings-every-pages-project) |
| Cloudflare build: `Node.js … is not supported by Astro` | Set `NODE_VERSION=24` on the Pages project |
| Cloudflare build fails after a client's save | Usually content the engine's schema rejects. The build log names the file. The old site stays live meanwhile |
| A save isn't showing on the site | Check the Pages project's Deployments tab. Builds take 1–2 minutes and queue behind each other |
| Editor still in the old publish mode | The mode changes after the next build. Wait about 2 minutes and reload the editor |
| Drafts disappeared after switching to "straight away" | They're still there as branches. Switch back to a preview mode, publish or delete them, then switch |
| Deploy all clients shows `deploy hook failed` | The hook was deleted or mistyped. Recreate it in the Pages project and update `DEPLOY_HOOKS` |
| Deploy all clients skips a Lemon Grove site | Its build command doesn't clone `github.com/Lemon-Grove-Mgmt/lemon-real-estate-engine.git`, or it has `--branch`. Copy the command from [build settings](#build-settings-every-pages-project) |
| Deploy all clients: "couldn't start a build" | The `CLOUDFLARE_API_TOKEN` has expired or lost Pages Edit on the Lemon Grove account. Make a new one and update the secret |
| A linked listing says "Investing opens here once this site's investor disclosures are set up" | Fill in the acknowledgments and the deposit confirmation under Site settings → Investor disclosures |
| A project disappeared from `/manage/` or its listing after an ownership transfer | The new owner isn't the site's owner wallet. Set `FUND_OWNER` on the Pages project to the new owner and rebuild |
| A trusted owner doesn't see **New project** on `/manage/` | Their wallet isn't the owner wallet the site was built with. Check `FUND_OWNER` on the Pages project (or `fund.trustedOwners` on a site without it), then rebuild |
| A new project doesn't show on `/manage/` in another browser | The indexer hasn't listed it yet, or the site has no `indexerUrl`. It shows once a listing links to it |
| A trusted owner's project doesn't show on `/manage/` | It was created by a wallet that isn't the owner wallet (the fund dashboard's operator wallet, say). `/manage/` only finds projects the owner wallet created; link it from a listing instead |
| `/manage/` says the fund indexer stopped updating | The indexer Worker for that chain isn't reading new blocks: check its logs and its RPC endpoints (`RPC_URLS`) in real-estate-fund. Balances and actions don't depend on it |
| Buy LEMX is off, saying LEMX has no market | The exchanges the swap service uses have no USDT/LEMX market. It turns on by itself once one exists |
| The site won't show inside another site's frame | On purpose: every build sends headers that allow only the site itself and, with a `fund` block, Safe{Wallet} (`scripts/security-headers.mjs`). A client's own `public/_headers` adds to them, it can't loosen them |
| `/admin/` stays blank, and the browser console says the script failed its integrity check | The CDN's copy of the editor isn't the one in the lockfile, so the browser refused it. Don't remove the check: find out why the file changed |
| A manage page button says the pool's BNB fee can't be priced | The pool's price feed has no BNB price right now, so the fee can't be quoted. Try again later, or ask the Loans team to check the feed |
| A linked listing says "Investing isn't available for this project" | The project failed the link check. The browser console says which part: not a fund project on this network, a factory missing from `fund.factories`, or an owner who isn't the site's owner wallet |

## Open items

- **Build limits in the Lemon Grove account**: every client site shares the
  one account. On the free plan that's 500 builds a month, one at a time, and
  each editor save and each deploy-all is a build per site. Move to a paid
  plan once there are enough clients for builds to queue.
- **Stage and the new-company demo** are still in `lumen8-labs` and the Lumen8
  Team Cloudflare account. They work as they are; move them to Lemon Grove
  only if it's useful to test there.
- **Token expiry**: check how the editor behaves when the 8-hour sign-in
  expires mid-edit.
