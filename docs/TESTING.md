# End-to-end testing on BSC testnet

This plan tests a client site's wallet pages and the real-estate-fund
contracts behind them together, from start to finish, on the
**bscTestnet sandbox**: the listing's invest panel, `/portfolio/`, the
header's Manage link, and every page and action of `/manage/`, with every
transaction checked on the chain against the contract code.

It includes every case of the fund repo's dashboard test plan,
[`DASHBOARD_TESTING.md`](https://github.com/AllThingsLemon/real-estate-fund/blob/develop/docs/DASHBOARD_TESTING.md),
because `/manage/` follows that dashboard page for page. Its IDs (G, D1–D11)
are kept, so a result can be compared with the dashboard's, and the
[coverage table](#coverage-of-dashboard_testingmd) maps every dashboard case
to its case here. Contract behaviour the site drives but doesn't show
directly has its own section, [C](#c-contract-behaviour-through-the-site).

## How the contract is checked

The site is built on our reading of the contract, so a page that looks right
proves nothing about the contract on its own. Each case is also checked
independently:

1. **On the chain, after every transaction.** The live-check tool decodes the
   transaction's events (`tx <hash>`) and checks that its closing
   `ProjectSnapshot` equals the chain at that block, and recomputes the
   project's bookkeeping from its deposits and balances (`state`: the token
   balance equals the buckets, interest and fee per cycle and the reserve
   targets match the deposits, repayment is first in first out, nothing is
   paid ahead of its cycles…). The **On-chain** column says what each case
   should show. Expected values come from the contract source
   (`contracts/contracts/Project.sol`), never from the page.
2. **Refusals, by simulation.** The site stops a call the contract would
   refuse before MetaMask opens, so the contract's own refusal is never sent.
   `refusals` simulates the refusal cases of real-estate-fund's
   [`TESTING.md`](https://github.com/AllThingsLemon/real-estate-fund/blob/develop/docs/TESTING.md)
   that apply to the project's current state, from the right wallets, for
   free (the ones a simulation can reach without moving tokens first). Run it
   at each [checkpoint](#checkpoints). The fund repo's
   `sandbox-negative-cases.ts` replays all 79 on a local copy of the sandbox.
3. **The site's own wording of refusals.** All 44 TESTING.md refusal cases
   were replayed through the site's error messages on an anvil fork on Nov 3
   (see [WALLET_PLAN.md](WALLET_PLAN.md), phase 6). Rerun after any change to
   `src/fund/errors.ts` or a new factory version.

The live-check tool, the case-by-case map against real-estate-fund's
TESTING.md, the run logs, the findings log and the report for the contract
team are kept in the **private** real-estate-fund repo
(`docs/engine-e2e/`). Anything found in the contracts goes there, never in
this public repo.

## Setup

1. **A test site with a `fund` block.** Point a client folder's
   `site.config.json` at the sandbox, link at least one listing to a project
   (CMS → Projects → Investment → project address), then run it:

   ```json
   "fund": {
     "chainId": 97,
     "factories": ["0x4F0810b75e9703FB44528144A52113bF1f829fCb", "0x8f2548d8d41394BA2c8Cc1bc364CD24EC2eA7FC1"],
     "lens": "0x1a6a4698994443De3366216607B5aB8e92E7ec24",
     "trustedOwners": ["<W1>"],
     "indexerUrl": "http://localhost:8787"
   }
   ```

   ```bash
   pnpm install
   pnpm client ../<test-client>    # makes ./client
   pnpm dev                        # http://localhost:4321
   ```

   `trustedOwners` is the fallback for a site without the wallet variables.
   To test them (D1.8), leave it out and start the site with
   `FUND_OWNER=<W1> FUND_COMPANY_WALLET=<W2> FUND_MANAGEMENT_FEE_WALLET=<W3> pnpm dev`.

   For the WalletConnect cases add loans-dapp's Reown project ID as
   `walletConnectProjectId`. The project has no domain allowlist.
2. **The indexer** (lists and history on `/manage/`). Use the deployed
   indexer, with the test site's origin in its `DASHBOARD_ORIGIN`, or run one
   locally from real-estate-fund:

   ```bash
   cd indexer && cp .dev.vars.example .dev.vars    # set DASHBOARD_ORIGIN=http://localhost:4321
   npm ci && npm run dev                           # http://localhost:8787
   ```

   It catches up with the sandbox in under a minute (`/v1/status`: `cursor`
   reaches `head`).
3. **The fund's test console** (real-estate-fund `ui/`, see its TESTING.md) in
   a second tab. The site has no mock controls, like production, so the
   console mints tokens and pool earnings, fills LEMX slices, sets the LEMX
   price, toggles the pool's fee and funds pool withdrawals.
4. **The live-check tool** (real-estate-fund `docs/engine-e2e/`): `npm install`
   once, and fill in W1–W5 and the project in `wallets.json`.
5. **Wallets, gas and funds.** One MetaMask (or Rabby) with five accounts, the
   same as the fund's plans:

   | Label | Plays |
   |---|---|
   | **W1** | Owner / Admin. Also the project's company and fee wallet |
   | **W2** | Manager + Operations + Company (given in D2.1) |
   | **W3** | US investor |
   | **W4** | International investor |
   | **W5** | No roles |

   Each needs tBNB (https://www.bnbchain.org/en/testnet-faucet) and tUSDT
   (**+1M tUSDT** in the console's header).
6. **Projects.** Create them on `/manage/` as W1 (D1), which makes W1 the
   owner, company wallet and fee wallet by default, then link each to a
   listing from the editor (D1.5). The fund dashboard or the console works
   too, then add W1 as a trusted owner. Some cases need a project of their own: closing
   the raise (D3.8, C.13) is permanent, filling the cap (C.3, C.4) needs a
   small cap, and full repayment (D8.6, C.14, C.15) needs every deposit
   repaid.

   | | |
   |---|---|
   | Engine QA project | `0x7fAB1DA7b651c3056131F4AD0067276763B365EE` (owner W1, linked to Example Listing One) |
   | Factory / lens | Version 6: `0x4F0810b75e9703FB44528144A52113bF1f829fCb` / `0x1a6a4698994443De3366216607B5aB8e92E7ec24`. The QA project above is from the version 5 factory `0x8f2548d8d41394BA2c8Cc1bc364CD24EC2eA7FC1`, which stays in `fund.factories` so it still shows |
   | tUSDT | `0xb3414bB6e640783931360833765E4d565D5bfF01` |

7. **Timing.** Sandbox cycles are 5 minutes, the pool lock 30 minutes and the
   term 2 hours, so interest comes due while you test. The pages re-read the
   chain every 30 seconds (a project in `/manage/` every 12) and right after
   each transaction. Indexer lists and history are re-read again 6 seconds
   after it, once the indexer has caught up.

## Checkpoints

Run `state` and `refusals` at each of these, and keep the output in the run
log. Each state switches on a different set of refusal cases.

| Checkpoint | Reached in |
|---|---|
| Start, before any deposit | Setup |
| Deposits in, principal placed, payments current | D3.4 |
| A cycle due, not yet paid | D5.2 |
| A payment waiting for funds, fees deferred | D5.4 |
| A LEMX purchase running | D7.1 |
| Deposits stopped / paused | D3.7, D6.5 |
| A pool withdrawal queued | D9.1 |
| Raise closed or filled; fully repaid | D3.8, D8.6 |

## Reading the test tables

| Mark | The case **passes** when… |
|---|---|
| ✅ | The action succeeds: MetaMask asks once (plus once to allow tokens, where the action takes them), the toast says **Confirmed** with a link to BscScan, the page shows what **Expected** says, and the chain shows what **On-chain** says. |
| 🔒 | The button is **dimmed for this wallet** with "🔒 *Role* only" under it, and its tooltip says what it would do. Pressing it does nothing and MetaMask doesn't open. **On-chain:** the simulated call is refused with `MissingRole`. |
| ❌ | The action is **stopped before MetaMask opens**: either the button is dimmed with the reason under it, or pressing it shows the plain-English message in **Expected** in the toast (bottom right). **On-chain:** the simulated call is refused with the error named. |

A raw error (`0x…`, a custom error name, "execution reverted"), a MetaMask
prompt for a transaction that then fails, a figure on the page that disagrees
with the chain, an event or amount that disagrees with the contract code, or
a bookkeeping check that fails is always a failure. Log it (see
[Reporting](#reporting)).

---

## S. Site and header

| # | Steps | Expected |
|---|---|---|
| S.1 ✅ | Build a site **without** a `fund` block on this branch and on `main`; compare the two `dist/` folders | Byte-identical. No React, wallet code or `/manage/` |
| S.2 ✅ | Fund site, any page (home, About, a listing) | Header shows **Connect wallet**. On pages with nothing on-chain it appears once the page is idle |
| S.3 ✅ | Connect W1, then W3, then W5 | **Manage** appears next to the wallet for W1 (a role, and a trusted owner), not for W3 or W5. It's highlighted on `/manage/` |
| S.4 ✅ | W5 is offered ownership (D2.3) or is the current wallet in a handover (D2.4) | **Manage** appears for W5 while the handover waits |
| S.5 ✅ | Connected, move between home, a listing, `/portfolio/`, `/manage/` and About ten times, waiting about a minute between some | The wallet stays connected on every page (no "Connect wallet" while MetaMask is connected) |
| S.6 ✅ | Connect on another network, then send any action | MetaMask asks to switch to BNB Smart Chain Testnet, then continues |
| S.7 ✅ | Any wallet page on testnet | The orange **Test network** banner shows |
| S.8 ❌ | Link a listing to a project from another factory, or owned by a wallet that isn't a trusted owner | The listing shows no panel, `/manage/` doesn't list it, and the browser console says why |
| S.9 ✅ | Phone width (375 px): header with Manage and the wallet | Logo, menu, Manage and the wallet fit on one row; nothing scrolls sideways |

## L. Listing: investing

| # | Steps | Expected | On-chain |
|---|---|---|---|
| L.1 ✅ | No wallet, a linked listing | Live raise progress, rates per cycle, cycle length, term, minimum, status, payment health. **Connect wallet to invest** | The figures equal `state` |
| L.2 ❌ | W5 (not approved) | "This wallet isn't approved for *project* yet", W5's address with **Copy**, and how approval works (the client's text from Site settings → Investor disclosures, or the default) | Sim `deposit` from W5: `NotApprovedInvestor` |
| L.3 ✅ | W3 after D3.1 | Invest form shows "Approved as a US investor" and the US rate. Balance and minimum under the amount | `investorClass(W3)` = US |
| L.4 ❌ | W3: an amount below the minimum, then above the balance | The form says why and **Invest** stays dimmed | Sim below the minimum: `BelowMinimumDeposit` |
| L.5 ✅ | W3: first investment of 10,000 | The disclosure acknowledgements must be ticked. MetaMask asks to allow exactly 10,000, then to invest. The position appears under **Your investment**; the allowance is back to 0 | `DepositRecorded` (kind 0, US, rate 2%, principal = tUSDT in = 10,000, maturity = start + term); waiting principal +10,000; interest per cycle +200; allowance 0 |
| L.6 ✅ | Reject in MetaMask | Toast: "You cancelled in your wallet." Nothing else changes | No transaction |
| L.7 ✅ | After a cycle comes due: **Collect interest due** | Pays this deposit (and any older ones due first). "Paid N tUSDT to this wallet" | `payDue` from the oldest unpaid deposit: `InterestPaid` per whole cycle (principal × rate), `MgmtFeePaid` or `MgmtFeeDeferred` per cycle; W3's balance + the interest |
| L.8 ❌ | Reserves short of what's owed up to W3's deposit | **Collect** is dimmed with "needed / available". The status says **Waiting on the reserve** only while the reserve can't cover it; after funds are added it says **Interest due** | `state`: interest owed through W3's deposit > reserve + net earnings |
| L.9 ✅ | Deposit past maturity, then repaid (D8.2) | Status **Matured**, then **Repaid**. Its date row reads "Matured", never "Matures" with a past date | `BalloonPaid`; the deposit `repaid`; `nextPayoffId` +1 |
| L.10 ❌ | Deposits stopped (D3.7), paused (D6.5), raise closed or filled | The status reads **Deposits stopped**, **Paused**, **Raise closed** or **Fully funded**, and there's no way to invest. Positions and Collect still work | Sim `deposit`: `ProjectIsKilled` / `ProjectPaused` / `ProjectNotOpen` |
| L.11 ✅ | Phone width | The panel sits after the summary; the sticky **Invest** bar shows while it's off screen | — |
| L.12 ❌ | Approve an investment in the wallet, then reject the investment itself (or have it refused). Reload the listing. Then press **Remove it** | Under the form: "This wallet still allows this project to take up to … from an approval no investment used." with **Remove it**, which asks the wallet to set the allowance to 0; the line goes once it confirms. It also shows on a listing whose raise has closed. The next investment uses the allowance, with one wallet prompt |
| L.13 ✅ | Two wallets invest at once in a raise with less left than both ask for | The second gets only what was left. Its toast says "Invested X, not Y: that was all that was left in the raise. The rest stays in your wallet." and stays until closed |

## P. /portfolio/

| # | Steps | Expected |
|---|---|---|
| P.1 ✅ | W3 with deposits on two listings, one of them hidden in the CMS | Both projects' positions, with totals. The hidden listing's has no link |
| P.2 ✅ | W5 | "This wallet has no investments on this site yet." and "Showing wallet …" |
| P.3 ✅ | After L.7 and D8.2 | Interest received and **Repaid** match the listing and `state` (cycles paid × interest per cycle) |
| P.4 ✅ | A wallet with a deposit in a project a trusted owner created and owns, which no listing links to (unlink its listing, or never link it). Open `/portfolio/`. Repeat with the indexer stopped | The position shows under the project's name with no link and "This project has no page on this site at the moment. Your investment and its payments are unaffected." It counts in the totals. A project someone else created naming a trusted owner doesn't show. With the indexer stopped, a line says projects without a page couldn't be looked up |

---

## G. General (`/manage/`)

| # | Steps | Expected |
|---|---|---|
| G.1 ✅ | Open `/manage/` and a project with **no wallet** | Every page renders with live data. Action buttons say "Connect a wallet to act" and open the connect dialog |
| G.2 ✅ | Connect W1 on another network, send any action | The toast says "Switch your wallet to BNB Smart Chain Testnet…" while MetaMask switches (it may do so without asking for a network the site has used), then continues |
| G.3 ✅ | `/manage/` with W2 | **Your projects** lists only this site's projects where W2 holds a role (or has a handover), with role chips. **All** lists every linked project on this site. Each card: health, raised of cap, outstanding, next payment, matured count |
| G.4 ❌ | A listing linked to a project the site doesn't trust (S.8) | Not listed; the browser console says why. (There's no "Open by address": a site manages only its own linked listings) |
| G.5 ✅ | Stop the indexer (or remove `indexerUrl`) and reload | Header: **History unavailable** (or no history status without `indexerUrl`). Balances, Needs attention and every action still work. The allowlist, payment histories, Activity, the chart and role lists say why they're missing, and stay that way (no flicker every few seconds); Settings offers **Check a wallet** |
| G.6 ✅ | A dark client theme; window at 375 px | Readable in both; nothing scrolls sideways; tables scroll inside their cards; inline forms stack |
| G.7 ✅ | Any action → reject in MetaMask | Toast: "You cancelled in your wallet." Nothing else changes |
| G.8 ✅ | Hover every button; tab through a page with the keyboard | Every button has a tooltip saying what it does; every page, section and unclear figure has an ⓘ. Tooltips open on keyboard focus, close with Escape, and don't cover the button on a tap. Dimmed buttons still take focus and say why |
| G.9 ✅ | Send an action, reload before it confirms | The toast comes back and follows it to **Confirmed** |
| G.10 ✅ | A multi-step action (Pay investors with several runs; an action that needs a token allowance) | One toast for the job, showing each step, then a closing line saying what happened, with a link to each transaction ("transaction 1", "transaction 2"). **On-chain:** one transaction per step, each snapshot equal to the chain |
| G.11 ✅ | Reject an action in MetaMask, then run another | The cancelled toast stays until closed; the new one stacks above it (up to six). Confirmed toasts close after 8 seconds |
| G.12 ✅ | Connected, open a project; then open `#<project>/investors/0xnot` | Your wallet's tUSDT balance shows beside your roles. The bad link says "That isn't a wallet address" with a link back to the investors |
| G.13 ✅ | Open a project that has deposits and no listing linking to it (create one on `/manage/`, take a recorded deposit, don't link it) | A warning above the pages: **Investors are in, and no project page links to this project**, with what investors are owed and **Link to a project page**. It goes once a listing links to the project |
| G.14 ✅ | In any amount field (Invest, Split earnings, New project), type `10500`, then `1000,500`, then `10500.5`. Put the caret after the first digit and type or delete a digit. Paste `$10,500.00` | The field shows `10,500`, `1,000,500`, `10,500.5`: commas are put between thousands as you type, wherever they were typed, and only a period is a decimal (`10,5` shows `105`). The caret stays where it was. The paste shows `10,500.00`. **Max** fills in a grouped amount |
| G.15 ❌ | Have the indexer report an unlisted project with a creation transaction the chain doesn't have (or block the receipt request). Open `/manage/`, then put it right and press **Check again** | Under the projects: "One project isn't listed because the network didn't answer when this page checked who created it." **Check again** shows "Checking…" while it retries; once the receipt can be read the project is listed and the line goes. A project whose creator isn't trusted is left out and not counted |
| G.16 ❌ | In the browser's storage (`fund-pending-tx`), put a pending record for a transaction hash the chain doesn't have, `sent` 25 hours ago. Reload. Repeat with a mined transaction's hash, then with `sent` an hour ago | 25 hours and never mined: one toast, "Not confirmed yet… most likely dropped", with the explorer link, and the record is gone (a reload shows nothing). Mined: "Confirmed", record gone. An hour old: "Sent. Waiting…" and the record stays |
| G.17 ❌ | Send an action that will revert (prepare it, make it invalid from another wallet, then confirm), and reload the page before it's mined | After the reload the toast names the refusal, as it does without one: "Didn't go through. Nothing was changed. …" with the contract's reason and the explorer link. A reason that needs an amount falls back to the plain message |
| G.18 ✅ | A project with 1,000 deposits (fill one on a fork). Open its **Investors** page with the browser's network panel, let it load, then count RPC requests over 32 seconds | The page loads and keeps refreshing. Deposits are read 250 to a request: about 14 requests to load and about 27 in 32 seconds (it was 46 and 121). One 250-read request is about 55 KB out, 110 KB back and 4.4 million gas |

## D1. Create a project

Trusted owners create projects on `/manage/` (**New project**, `#new`), then
link them to a listing in the editor. D1.1–D1.4 follow the dashboard's cases.

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D1.1 ✅ | W1 (a trusted owner): `/manage/` → **New project** → fill in every term | Each card checks its own fields. The lock choices are only the pool's enabled periods, each with its earnings weight against the shortest ("· 1× earnings" on the sandbox, whose periods weigh the same; 360 days 1× to 3,600 days 3× on the BSC Loans pool). Review lists every term, says "Checking the terms with the factory…", then **Ready to create** with the address the project will have | `validateParams` passes; `predictProjectAddress(W1, owner, salt)` is the address shown |
| D1.2 ✅ | **Create project** | One MetaMask prompt. "*Name* is created" with its address, **Give it a project page**, then **What's next** (give it a project page, grant Manager, approve investors) with **Continue to the project** and **All projects**. The project opens with Owner and Admin chips and **Not on a listing yet**; `/manage/` lists it under **Your projects**, marked **Not on a listing** | `ProjectCreated` (owner W1, creator W1), `ProjectInitialized`, `OwnershipTransferred(0x0 → W1)`, `RoleGranted` OWNER and ADMIN to W1; `config()` equals every term typed; factory `isProject` true |
| D1.3 ❌ | Raise cap above 80% of the valuation; then the minimum above the cap; US rate `0`; slippage `100` | Each field says why ("At most 80% of the valuation (…)", "Can't be more than the raise cap.", "Enter more than zero.", "Less than 100%."), and pressing **Create project** says some terms need fixing. A `0` management or renewal fee passes | Sims of `validateParams`: `RaiseCapAboveLimit`, then `InvalidParam` |
| D1.4 ❌ | **Create project** with the form empty. Then fill it in and reject in MetaMask | Every required field says what it needs, and MetaMask doesn't open. After the reject: "You cancelled in your wallet." and the form keeps what was typed | |
| D1.5 ✅ | **Give it a project page** → **New project page in the editor** (signed in to the editor). Add text, publish, wait for the rebuild | The editor opens a new listing with the name filled in and Investment → Project contract address set to the project. After the rebuild the listing shows the invest panel, and `/manage/` shows the listing's title, no longer marked Not on a listing | |
| D1.6 ✅ | The same from an existing listing: choose it, **Open that page**, paste into Investment → Project contract address | The editor opens that listing and the address is on the clipboard. Only listings with no project yet are offered | |
| D1.7 ❌ | Connect W5 (not a trusted owner), open `/manage/#new` | "This wallet can't create projects here", saying who can add it and where. No **New project** on `/manage/`, and no Manage link in the header unless W5 holds a role | |
| D1.8 ✅ | Run the site with `FUND_OWNER=<W1>`, `FUND_COMPANY_WALLET=<W2>` and `FUND_MANAGEMENT_FEE_WALLET=<W3>`. As W1 open **New project**; then open the editor → Site settings → Project owners. Not yet run with these variables | Owner, Company wallet and Management fee wallet are filled in with W1, W2 and W3 and can't be edited, and the review and the created project's `config()` carry them. W5 gets "Connect the owner wallet" wording and no **New project**. The editor page shows the three wallets and has nothing to add, remove or save. With `FUND_COMPANY_WALLET` or `FUND_MANAGEMENT_FEE_WALLET` unset, that field is editable and defaults to the connected wallet. A malformed address in any of the three fails the build, naming the variable | |
| D1.9 ✅ | With the indexer unreachable: create a project, reload, then open `/manage/` in another browser | This browser still lists it; the other doesn't until a listing links to it or the indexer is back. `/manage/` says projects no project page links to come from the indexer | |
| D1.10 ❌ | From W5 (or the fund console), create a project naming W1 as its owner. Open `/manage/`, then `/manage/#<its address>` | `/manage/` doesn't list it, even though W1 owns it, because W5 isn't a trusted owner. Its link says it's "Not one of this site's projects" | `ProjectCreated` (owner W1, creator W5) |
| D1.11 ✅ | Open a project a listing links to on `/manage/`, then **Edit project page** (signed in to the editor) | A new tab opens that listing in the editor. Unlisted projects don't have the button; they have **Link to a project page** | |
| D1.12 ❌ | Minimum investment below the pool's minimum (sandbox pool: 1,000 tUSDT, no fee), e.g. `999.99`; then a raise cap of `500` | "At least 1,000 tUSDT, so each deposit can go into the pool on its own." and, for the cap, "At least 1,000 tUSDT, the smallest deposit the pool can take." MetaMask doesn't open. With a pool fee the figure is higher (0.25% fee: 1,002.5) | |
| D1.13 ❌ | Company wallet or management fee wallet: the pool's address, then the token's; then the address the review says the project will have | The first two: "That's one of the fund's own contracts, not a wallet." The third: **A payout wallet is the project's own address**, and **Create project** is dimmed | The factory would accept all three; funds paid there could never leave |
| D1.14 ✅ | Fill in interest of `20`% per cycle, a management fee of `6`%, a renewal fee of `100`% and a term of `500` years; then ordinary terms | The review shows **Unusual terms: check them against the signed terms**, naming each one (interest over 10% or a management fee over 5% per cycle, a renewal fee over 10%, a term or renewal over 30 years). **Create project** still works. With ordinary terms the warning isn't shown | The factory accepts them |
| D1.15 ❌ | In the browser's storage (`fund-created-projects`), add another project's address under any name, once with no other fields and once with a made-up `factory`, `creator`, `owner` and `salt`. Separately, have the indexer report a project with a trusted owner as `creator` that someone else created | None of them is listed. A project created from this browser is (its stored details give its address at the factory), and so is one the indexer reports whose creation transaction shows a trusted creator. An entry stored before these details were kept is looked up at the indexer | `predictProjectAddress(creator, owner, salt)` equals the project; the receipt's `ProjectCreated` names the creator |

## D2. Team and roles (Settings & team)

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D2.1 ✅ | W1 → **Add a team member**: Manager, Operations and Company to W2 | Each role card lists W2. With W2 connected, the project header shows its role chips and **Manage** shows in the site header | `RoleGranted` ×3 (no snapshot: roles don't move funds); `state` shows W2's three roles |
| D2.2 🔒 | W5 → Settings: **Grant**, **Pause**, **Transfer**, **Propose** | Dimmed; hints say 🔒 Owner only / Admin only | Sims: `MissingRole(OWNER_ROLE, W5)` / `MissingRole(ADMIN_ROLE, W5)`; granting the owner role is refused for everyone (`OwnerRoleViaTransferOnly`) |
| D2.3 ✅ | W1 → Ownership → transfer to W5 (confirm dialog). First add W5 as a trusted owner (D1.8). Connect W5 | W5's Needs attention: **Ownership offered to you** → **Accept ownership**. After it, W1 has no roles. Transfer back the same way | `OwnershipTransferStarted`, then `OwnershipTransferred(W1 → W5)`; `state`: W1 holds **no** roles, W5 Owner + Admin, W2's untouched. Sim `acceptOwnership` from W3: `NotPendingOwner` |
| D2.4 ✅ | W1 → Payout wallets → propose W3 as company wallet. Connect the *current* company wallet | Its Needs attention: **Company wallet change waiting on you** → **Accept**. Payout wallets shows W3 | `CompanyWalletProposed`, `CompanyWalletChanged`. Sim accept from W5: `NotCurrentWallet`. Same for the fee wallet |
| D2.5 ✅ | W2 → its Manager card → **Leave** (confirm dialog); W1 gives it back. W1 → **Remove** W2's Operations role (confirm), then gives it back | The role cards update after each; both dialogs say what happens before anything is sent | `RoleRevoked`, `RoleGranted` |
| D2.6 ✅ | No indexer (G.5) → **Check a wallet** with W2's address | Lists W2's roles, read from the chain | Matches `state` |
| D2.7 ❌ | W1 → Payout wallets → propose the project's own address, then its token, then its pool, for either wallet | "That's this project's own address, not a wallet." / "That's one of the fund's own contracts, not a wallet." **Propose** stays dimmed. An ordinary wallet is accepted | The contract would accept them |
| D2.8 ❌ | W1 → Ownership → enter a wallet that isn't a trusted owner → **Transfer**, then cancel the dialog. Then offer it for real and reopen Settings. Connect that wallet | The dialog warns "That wallet isn't one of this site's trusted owners": if it accepts first, the project stops showing and investors can't see their positions. With the offer pending, the card shows the same warning and suggests cancelling. The offered wallet's **Accept ownership** asks first (**Accept anyway**). A trusted owner's address shows none of this | The contract accepts any owner |

## D3. Raise

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D3.1 ✅ | W2 → Raise → approve W3 (US) and W4 (International, referrer W2) | Both appear in the allowlist with type and referrer. **Change** → remove one and add it back: it moves to "removed earlier" and returns | `InvestorSet(W3, None → US, 0x0)`, `InvestorSet(W4, None → Global, W2)`; removal `→ None` |
| D3.2 🔒 | W1 (owner, not manager) → Raise | The allowlist form's buttons: 🔒 Manager only | Sim `setInvestor` from a non-manager: `MissingRole(MANAGER_ROLE)` |
| D3.3 ✅ | W3 invests 10,000 and W4 100,000 **from the listing** (L.5) | Raise progress and Investors update. Needs attention: **Principal ready to place in the pool** (or **waiting for the pool's minimum** below 1,000) | Two `DepositRecorded`; `state`: interest per cycle = 200 + 3,000, interest target 2× that, fee target 0.5% × 110,000; all bookkeeping checks pass |
| D3.4 ✅ | Overview → **Place it** | "Waiting to be placed" goes to 0; "Lent in the pool" rises; the task goes | `PrincipalDeployed(amount, feePaid, lock, unlock)`; waiting principal → 0 (or 1 wei after a pool fee); pool: locked + amount |
| D3.5 ✅ | W2 → **Record a deposit made off the site** for W3, credit within the maximum premium | Recorded; the investor's page shows it as "recorded" with "received" under the principal | `DepositRecorded` kind 1, principal = credit, tUSDT in = paid; W2 pays only what's paid in; waiting principal + paid in |
| D3.6 ❌ | Credit above the tUSDT paid in × (1 + max premium) | The field says "The credit can be at most …" and **Record deposit** stays dimmed | Sim: `InvalidCredit` (also for credit below what's paid in) |
| D3.7 ✅ | W1 → **Stop deposits** (confirm), then **Resume deposits** | Header badge **Deposits stopped**; the listing refuses deposits (L.10); investor payments carry on | `KillSwitchActivated`, `KillSwitchCancelled`. While stopped, run `refusals`: deposits `ProjectIsKilled`, payments and collecting still succeed |
| D3.8 ✅ | On a project made for it: W1 → **Close the raise** (confirm) | Badge **Raise closed**; the listing stops taking deposits for good | `ProjectClosed(by, totalRaised)`; sims: deposit `ProjectNotOpen`, closing again `ProjectNotOpen` |
| D3.9 ✅ | A project whose US and International rates are equal, with no International principal | One class everywhere: Overview terms show one "Interest" rate; Investors has no US / International subtotals or filters; the approve form offers US only (an existing International investor keeps its option when changed); Settings shows one "Interest" line | — |
| D3.10 ❌ | Turn the sandbox pool's fee on (`setFeeReceiver`, 0.25%); with 1,001 waiting to be placed, look at Raise and Needs attention; then with 1,003 | At 1,001: **Principal waiting for the pool's minimum** ("1,000 tUSDT, after its fee"), and **Place in the pool** is dimmed. At 1,003: **Principal ready to place**, and placing works | `deployPrincipal` reverts `BelowLpMinimum` at 1,001 (1,001 × 10,000 / 10,025 = 998.5) and succeeds at 1,003 |
| D3.11 ❌ | W2 → Raise → approve the project's own address as an investor, then its token, then its pool; the same in **Record a deposit made off the site** | Each field says it isn't a wallet (as D2.7) and **Approve** / **Record deposit** stay dimmed | The contract would accept them |

## D4. Investors and positions

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D4.1 ✅ | Investors | One row per investor: type, deposits (open/all), outstanding, interest paid, next maturity, status. Filters (All, US, International, Needs attention) and search work | Rows equal `state`'s deposits; interest paid totals equal `interestPaidByClass` |
| D4.2 ✅ | Open W3 | Each deposit: rate, cycles paid and due, next payment, maturity. Payment history lists only W3's events; **Load older** pages back | `getDeposit` / `cyclesOwed` for each |
| D4.3 ❌ | A deposit that owes interest → **Renew** | Dimmed: "Its interest has to be current first…" | Sim `renew`: `InterestNotCurrent(id)` |
| D4.4 ✅ | After paying investors, W2 (Company) → **Renew** | The tooltip shows the fee (paid to the investor) and the new maturity; MetaMask asks to allow the fee, then renew. Maturity updates and shows "(renewed)" | `DepositRenewed(id, investor, W2, fee = principal × renewal rate, newMaturity = later of maturity and now + renewal term)`; investor + fee, W2 − fee. Sims: renewing again `AlreadyRenewed`, a repaid deposit `AlreadyRepaid`, an unknown id `InvalidDeposit` |

## W. Investor wallets

Only on a site with `fund.walletFactory` (SETUP.md). The owner here is a
trusted owner whose address holds the factory's creator role, and who holds
Manager on the project. Each wallet is the fund repo's OwnerWallet, created
through its WalletFactory; the project itself is unchanged.

| # | Steps | Expected | On-chain |
|---|---|---|---|
| W.1 ✅ | The owner opens a project on `/manage/` | **Investor wallets** is in the project's menu, after Investors. With a wallet that is neither a trusted owner nor the owner of a wallet, it isn't there, and the page's address says "Investor wallets are for this site's owner" | `walletCount(owner)`; `hasRole(CREATOR_ROLE, owner)` |
| W.2 ✅ | Type a reference (`INV-0001`) → **Create wallet** | The address it will have shows before sending. After it confirms, the wallet is in the list with its reference and "Not approved here", and its **Approve** button is the filled one. The same reference again is refused under the field: "You already own a wallet with this reference. It is in the list below." | `WalletCreated(owner, wallet, index)`; `predictAddress(owner, keccak256(reference))` is the wallet; `isWalletOwnerPair(wallet, owner)` |
| W.2b ✅ | **Create without a reference** (under the form) | No reference is asked for. The toast gives the new wallet's address; it is in the list as "No name in this browser", with **Add a name** | `WalletCreated(owner, wallet, index)` from `createWallet(owner)` |
| W.3 🔒 | A trusted owner without the creator role | A notice says the address can't create wallets yet, and **Create wallet** is dimmed with the reason. Wallets it already owns still work | `hasRole(CREATOR_ROLE, owner)` false |
| W.4 ✅ | **Approve** on the wallet, pick the type | The form opens under that wallet. Afterwards the wallet shows the investor type | `InvestorSet(wallet, None, class, 0x0, manager)` |
| W.5 ✅ | **Add funds**, an amount | The amount moves from the connected address to the wallet: "In the wallet" goes up by it | Token `Transfer(owner, wallet, amount)` |
| W.6 ✅ | **Deposit**, an amount the wallet holds | One wallet prompt. "In the wallet" goes down and "Invested here" up by the amount. The wallet is the investor on the Investors page | `DepositRecorded` with `investor` = the wallet; the wallet's allowance to the project is 0 afterwards |
| W.7 ❌ | **Deposit** before approving, with nothing in the wallet, or below the minimum | Dimmed, with the reason under it ("Approve this wallet as an investor first.", "The wallet holds no …", "At least …") | Sim through the wallet: `NotApprovedInvestor`, `BelowMinimumDeposit` |
| W.8 ✅ | After a cycle, **Pay investors** (Earnings & payments) | The wallet's "In the wallet" goes up by its interest | `InterestPaid` to the wallet |
| W.9 ✅ | **Pay out**, an address and an amount | A dialog names the amount, the wallet and the address in full. After confirming, "In the wallet" goes down by the amount | OwnerWallet `TokenTransferred(token, to, amount)` |
| W.10 ✅ | The owner opens `/portfolio/` | The wallet's deposit shows under "Held in investor wallet *reference* · 0x…", and counts in the totals. With interest due, its button reads **Collect interest to the wallet**, and pressing it pays the wallet, not the connected address. The line at the foot says the investor wallets are included | The deposits whose `investor` is one of `getWalletsByOwner(owner)` |
| W.12 ✅ | In a browser that hasn't saved it, type the reference of a wallet you own | "You already own the wallet this reference makes…" and **Name it** *reference*: pressing it names the wallet in this browser, and nothing is sent. **Rename** on a wallet changes that name at any time, and says whether what was typed is also the reference the wallet was created from | `predictAddress(owner, keccak256(reference))` is the wallet |
| W.13 ❌ | With a form filled in, change the chain behind the page, then press the button: (a) withdraw the wallet's approval → **Deposit**; (b) revoke the creator role → **Create wallet**; (c) hand the wallet to another owner → **Pay out** | Nothing is sent. The toast says (a) "This wallet isn't approved for this project yet.", (b) "The wallet factory refused it. Check that the connected address still has the creator role…", (c) "The investor wallet refused it. Check that the connected address still owns this wallet…" | (a) `NotApprovedInvestor`, passed on by the wallet; (b) and (c) revert with no reason (the wallet contracts are built without revert strings) |
| W.14 ✅ | Open the page at 375, 768 and 1280 pixels wide with several wallets, one with a 38-character reference | Nothing is cut off and the page doesn't scroll sideways. **Find a wallet** filters by name or address. On the Investors pages a wallet you own is tagged "Your investor wallet *reference*" | |
| W.11 ✅ | An investor with their own approved wallet invests on the project page | Exactly as in section L: nothing about investor wallets shows, and their deposit sits in the same project as the wallets' | `DepositRecorded` with `investor` = their own address |
| W.15 ✅ | Approve a reference's address, and send it funds, before creating the wallet. Then create it | The new wallet is in the list already approved and holding the funds |
| W.16 ✅ | Type a reference with spaces around it, in other capitals, with accents or symbols, 64 characters long, then 65 | Spaces around it are ignored; other capitals give another address; accents and symbols are accepted; 65 characters is refused with "Use 64 characters or fewer." |
| W.17 ✅ | Deposit more than is left to raise; then, with an amount that fits typed in, let someone else take part of what is left and press **Deposit** | The first is refused under the field with what is left. The second deposits what still fits and says the rest stayed in the wallet |
| W.18 ✅ | Once the raise is filled or closed, open the page | **Deposit** says deposits aren't accepted, and **Pay out** is the filled button on a wallet holding funds |
| W.19 ✅ | Pay a wallet's deposit its interest, renew it, then repay it | Interest, the renewal fee and the repaid principal all arrive in the wallet. `/portfolio/` shows the deposit as repaid under the wallet's name |
| W.20 ✅ | In **Pay out**, type the project's address, the token's, the wallet's own, the empty address, then another wallet you own | The first four are refused under the field. Another of your wallets is allowed, with a note naming it there and in the confirmation |
| W.21 ✅ | Hand a wallet to another address from outside the site (grant it the wallet's owner role, then give up the old owner's) | While both hold the role, both see the wallet. Afterwards only the new owner does, with no name, and can pay out from it without the creator role. The site has no control for this |
| W.22 ✅ | Own more than 50 wallets (tried with 153) | The first 50 show, with **Show 50 more** and a count. **Find a wallet** searches all of them. The list reads in about 5 seconds |
| W.23 ✅ | In a browser that has no name for it, type a wallet's whole reference in **Find a wallet**; then part of it, other capitals, and part of an address | The whole reference shows that wallet first, says it was created from that reference, and offers **Name it** *reference* (nothing is sent). Part of a reference finds only wallets named in this browser; the reference in all lower case (or all capitals) still finds it, marked "Found with other capitals", and names it with the reference as created; a wrong mix of capitals finds nothing, and the empty list says why; part of an address always finds it |
| W.24 ✅ | Connect an address that holds the factory's creator role, is not a trusted owner, has no role on a project and owns no wallet | **Manage** shows in the header, and a project's **Investor wallets** page shows with **Create wallet** working. An address with none of those sees neither |

## D5. Earnings and investor payments

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D5.1 ✅ | Console: mint pool earnings for the project | **Pool earnings ready to collect** → **Collect**. Earnings & payments shows where it would go first. The interest reserve fills, then the management reserve, then earnings | `EarningsClaimed`; `Allocated(LpEarnings, amount, toInterestReserve, toMgmtReserve, toNetEarnings)` equal to the preview |
| D5.2 ✅ | Wait a cycle (5 min) | Health **Payments due**; **Interest due on N deposits** → **Pay investors**. Split and development withdrawal are dimmed: investors have to be current | `state`: payments due, cycles owed per deposit; sims: split `PaymentsLate`; withdraw `PaymentsLate` once there are development funds (with none, `ExceedsBalance` comes first) |
| D5.3 ✅ | **Pay investors** | As many runs as needed (a toast per run), then "Investors are current. Paid N cycles". Health **On track**; payment history shows Interest paid and Management fee paid | Each run: `InterestPaid` per due cycle, oldest deposit first, `MgmtFeePaid` per cycle while the management reserve covers it (it holds one cycle of fees; past that a fee shows `MgmtFeeDeferred`, then `DeferredMgmtFeePaid` at the end of the same run); after the last, `nextDue` is ahead and `payCursor` back at the next deposit in line |
| D5.4 ✅ | Drain the reserves (no earnings, several cycles), then **Pay investors** | Stops with what it paid per deposit, the management fees paid and deferred, and "Deposit #N is waiting for X more" in the toast and in a **Last payment run** note on the card. Health **Late**; critical task **Interest payment waiting for funds (deposit #n)** | Net earnings drawn first (`BucketMoved` net → reserve), then `InterestWaiting(id, investor, cycle, needed, available)`; `blockedFrom` = id; no partial payment. Sims: a later deposit `OlderPaymentWaiting(id)`, split and withdraw `PaymentsLate`, repaying that deposit `InterestNotCurrent` |
| D5.5 ✅ | **Add funds** (enough; the preview shows where it goes), then **Pay investors** | Catches up; deferred management fees are paid first; **Management fees deferred** goes | `InjectionApplied(funder, total, toI, toM, toNet)` equal to the preview; then `InterestPaid` for the backlog and `DeferredMgmtFeePaid`; `blockedFrom` cleared, deferred fees 0 |
| D5.6 ✅ | **Fund one bucket instead** → each bucket in turn | The bucket grows; a reserve over its target passes the extra to earnings | `BucketFunded(bucket, funder, amount, after)`; over target: `BucketMoved` reserve → net (Rebalance) |
| D5.7 ✅ | With interest due and fees deferred: **Add funds** → **Fill in X: everything due**, add it, then **Pay investors** | The card's **To pay everything due** (interest due, the fees on it and those deferred, both reserves back at target, less what's held) is X. After adding X and paying: Investors are current, deferred fees 0, both reserves at target, earnings 0 | `inject` fills interest reserve → management reserve → earnings; the run's `_rebalance` refills the reserves before `_settleDeferred` pays the deferred fees |
| D5.8 ✅ | While a payment is waiting for funds (or can't be paid), with fees deferred and the interest reserve low | Needs attention has one payment item saying what adding the **To pay everything due** amount covers (deferred fees and refilling the reserves); **Management fees deferred** and **Interest reserve below target** show only once payments are current | |
| D5.9 ❌ | With deposit #N waiting and the reserve plus earnings short of its cycle (or a due cycle the funds can't cover), try **Pay investors** | The button is dimmed: "Add X or more first: a run now would pay nothing." The card says how much more the cycle needs; Needs attention offers no Pay investors (Collect earnings instead, if the pool has some). After **Add funds** of at least X it's offered again | |

## D6. Surplus and development funds

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D6.1 ❌ | Payments due → try **Split** | Dimmed: "Investors have to be current first." | Sim: `PaymentsLate` |
| D6.2 ✅ | Current → W2 splits earnings into repayment / development / LEMX, using **Use the rest** for the last | The preview matches the result: repayment fund, development funds and LEMX set-aside rise by those amounts | `SplitExecuted(id, W2, repay, dev, compound, netEarningsAfter)`. Sims: above net earnings `ExceedsNetEarnings`, all zero `InvalidAmount` |
| D6.3 🔒 | W5 → Surplus & development | Split, Withdraw and Start buying LEMX: 🔒 Manager only | Sims: `MissingRole(MANAGER_ROLE, W5)` |
| D6.4 ✅ | W2 → **Max** → **Withdraw** | Arrives at the company wallet shown on the card | `DevWithdrawn(to = company wallet, by = W2, amount)` (not to W2). Sim above the balance: `ExceedsBalance` |
| D6.5 ❌ | Project paused (Settings → **Pause**) → Withdraw | Dimmed: "The project is paused." Investor payments still run. **Resume** afterwards | `Paused`, `Unpaused`. While paused, `refusals`: withdraw and deposit `ProjectPaused`, payments and collecting succeed |
| D6.6 ✅ | Split with more to **Repay investors** than investors are still owed less what the repayment fund holds | A dialog names the extra and says it can't be moved back out; **Split anyway** sends it, **Cancel** doesn't. No dialog within what is owed | `SplitExecuted` as D6.2 |

## D7. Buying LEMX (compounding)

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D7.1 ✅ | W2 → **Start buying LEMX** | The card shows 0 of 24 slices, the next slice time, the floor and the market price; header badge **Buying LEMX** | `CompoundStarted(id, swapId, amount, 24, 3600, minPrice)`, minPrice = market × (1 − slippage); set-aside → 0, in flight = amount. Sims: starting again `CompoundInFlight`, finishing now `CompoundNotFinished` |
| D7.2 ✅ | Console: fill a few slices | Progress updates; Overview shows **Buying LEMX: n of 24 slices filled** | The scheduler's swap: slices completed, LEMX bought |
| D7.3 ✅ | Console: fill the rest | **LEMX purchase finished** → **Finish** appears exactly when nothing is left to swap. Finishing locks the LEMX in the pool (version 5, as run). On version 6, not yet re-run: Finish only collects the LEMX, the message says it is held, and **Lock now** locks it | Version 5: `CompoundFinalized`, `LemxDeposited(lemx, credit, unlock)` with credit at the feed price; pool principal + credit. Version 6: `CompoundFinalized` with credit 0 and LEMX held > 0, then `LemxDeposited` from `depositHeldLemx` |
| D7.4 ✅ | Start again → **Lower floor** → **Cancel the purchase** (confirm) | The floor drops; unswapped tUSDT goes back to the LEMX set-aside; Activity reads **LEMX purchase #N ended early** | `CompoundFloorEscalated(id, old, new)`; sim a higher floor `FloorNotLower`. Cancel: `CompoundFinalized` with the unswapped amount returned; set-aside + that amount |
| D7.5 ✅ | LEMX below the pool's minimum when a purchase finishes (on version 6 every purchase leaves LEMX held; this row is the below-minimum case) | **LEMX waiting to be locked** → **Lock now** once it can be locked (until then it says why). The Finish or Cancel message says the LEMX is held, not locked | No `LemxDeposited`; LEMX held > 0; sim `depositHeldLemx` `BelowLpMinimum` until it reaches the minimum, then `LemxDeposited` |
| D7.6 ✅ | A purchase running; console **Set LEMX $** above the start price × (1 + slippage), e.g. 9.5 | The card's badge reads **Below the floor** with a warning; the overview has the to-do **Buying LEMX: the market is below the floor** → **Lower floor** clears both. Set the price back afterwards | Console **Fill slices**: `BelowFloor(price, minPrice)` (the slice is skipped). After lowering: `CompoundFloorEscalated` and slices fill |
| D7.7 ✅ | A purchase running on a version 6 project while the pool's fee can't be priced (its price helper not answering); then with LEMX held, look at **Lock now** | **Cancel the purchase** and **Finish** stay available and go through: on version 6 they send no pool fee. **Lock now** is dimmed with "The pool can't be read right now.", and Needs attention says the same. On a version 5 project Cancel and Finish stay dimmed until the fee can be priced | `CompoundFinalized`; LEMX held, no `LemxDeposited` |
| D7.8 ✅ | Open **Buy LEMX** with a purchase running, and **Start buying LEMX**'s dialog without one | The market row reads "… per … · can be up to 24 hours old", and the dialog says the floor comes from the feed's last price, which can be up to 24 hours old. The feed doesn't say when its price was set, so no age is shown | |

## D8. Repayment (first in, first out)

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D8.1 ✅ | Repayment fund short of the next deposit | The repayment line shows the next deposit, its cover and "… short". No Repay task | Sim `payoffNext`: `InsufficientPayoffPool(principal, fund)` |
| D8.2 ✅ | **Add to the repayment fund** (or split to repayment) to cover it | **The repayment fund covers deposit #n** → **Repay**. The investor receives the principal; the line moves on | `PayoffFunded(source, funder, amount, after)`; then the deposit's due cycles (`InterestPaid`), `BalloonPaid(id, investor, class, principal, fundAfter, …, nextPayoffId)`; targets shrink (`ReserveTargetsUpdated`); reserves over target → net (`BucketMoved`) |
| D8.3 ✅ | Let the next deposit pass maturity without cover (then a second one) | Health **Late**; critical **Deposit #n has matured and isn't repaid** with the shortfall. With two: one item, **2 deposits have matured and aren't repaid**, with the shortfall for both and the order they're repaid in | Lens `overdueBalloons` lists it |
| D8.4 ✅ | Cover a deposit that's past maturity | Still **Late** until repaid; the Repay task is critical | As D8.2 when repaid |
| D8.5 ✅ | The next deposit is the one waiting for interest (D5.4) while the fund covers it | No Repay button; the overdue task says its interest has to be paid first | Sim `payoffNext`: `InterestNotCurrent(id)` |
| D8.6 ✅ | Repay the last deposit of a filled or closed project | Health **Fully repaid**; what was left in the reserves moves to earnings; splits offer only development and LEMX | `ProjectFullyRepaid(at, reservesReleasedToNet)`; `BucketMoved … RepaidRelease`; reserves, fund and waiting principal → 0. Sims: adding repayment funds `ProjectRepaid`, nothing left to repay `NothingToPayOff` |
| D8.7 ✅ | **Add to the repayment fund** with more than investors are still owed less what the fund holds | A dialog names the extra and says it can't be moved back out; **Add it anyway** sends it, **Cancel** doesn't. No dialog within what is owed | As D8.2 |

## D9. Pool principal coming back (30-minute lock)

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D9.1 ✅ | After the principal's pool lock ends | **Pool principal has unlocked** → **Request it** | `LpWithdrawalRequested(id, amount)`; pool principal − amount. Before unlock, sim: `NothingUnlocked` |
| D9.2 ❌ | Before the pool funds the request | The request shows "Waiting for the pool to fund it" and **Claim** is dimmed ("Not funded yet."). The page reads whether it's funded, so it doesn't let you send the claim the dashboard would have refused | Sim `claimLpWithdrawal`: `Reverted("WithdrawalNotFullyFunded")` |
| D9.3 ✅ | Console: fund the queue → **Claim** | Arrives in earnings; the claim task goes | `LpWithdrawalClaimed(id, received)`, `Allocated(LpPrincipalMatured, …)`: net earnings + received. Sim claiming again: `Reverted("WithdrawalAlreadyClaimed")` |
| D9.4 ✅ | Repayment → **Pool principal coming back**, with the indexer running | Each open request says when it was requested; "N claimed earlier." counts the claimed ones. If the pool's requests can't be read, it says so instead of "No open withdrawal requests" | — |

## D10. Activity

| # | Steps | Expected | On-chain |
|---|---|---|---|
| D10.1 ✅ | Activity → each filter (Investor payments, Funds in and out, Buying LEMX, Team and settings) | Plain lines with amounts; each time links to its transaction; **Load older** pages back. ProjectSnapshot bookkeeping events aren't listed | Spot-check three lines against `tx` |

## D11. Data check

| # | Steps | Expected |
|---|---|---|
| D11.1 ✅ | real-estate-fund: `cd indexer && node scripts/check.mjs <indexer URL>` | "all rows match the chain" |
| D11.2 ✅ | At each checkpoint: `state`, and compare a few figures on the pages with it | Every bookkeeping check passes; the pages match |

## C. Contract behaviour through the site

Contract behaviour from real-estate-fund's TESTING.md (its case numbers in
brackets) that the site drives but doesn't show directly. Check each on the
chain.

| # | Steps | Expected | On-chain |
|---|---|---|---|
| C.1 ✅ | (3.5) After W3 has a US deposit, change W3 to International (Raise → Change), then W3 invests again | W3's page shows the first deposit at 2% and the new one at 3% | `InvestorSet(US → Global)`; second `DepositRecorded` rate 3%; the first deposit's rate unchanged |
| C.2 ✅ | (4.1) W3 100,000 US and W4 200,000 International | Overview: per cycle 9,500 (8,000 interest + 1,500 fees); Investor terms: US 100,000 · International 200,000 outstanding | `state`: interest per cycle 8,000, interest target 16,000, fee target 1,500 |
| C.3 ✅ | (4.6) A project with 20,000 left: W3 enters 30,000 | The form says only 20,000 is left and it invests that; then **Fully raised** | `DepositRecorded` requested 20,000 (the site sends only what's left), principal 20,000; `ProjectFilled`; W3 − 20,000 only. The contract's own partial fill (requested above what's left) is in the fund's script |
| C.4 ✅ | (4.7) With 5,000 left (below the minimum): invest 5,000 | Accepted, because it completes the raise | `DepositRecorded` 5,000; `ProjectFilled` |
| C.5 ✅ | (5.5, 5.6) Console: turn the pool's fee on, mint 10,000 earnings, **Collect**; then turn "pull reverts" on and **Collect**. Turn both back off | First: 9,975 collected. Second: refused before MetaMask, in plain words | `EarningsClaimed` 9,975; the next `PrincipalDeployed` has `feePaid` > 0. Sim `sweep`: `Reverted("SweepRequired")` |
| C.6 ✅ | (6.2) Two deposits a few minutes apart; **Pay investors** as each comes due | Each deposit's next payment follows its own clock | `InterestPaid` only for whole cycles of each deposit |
| C.7 ✅ | (6.3) **Pay investors**, then try again in the same cycle | The second time the button is dimmed ("Investors are current") | Sim `payDue(payCursor, 50)` succeeds and pays nothing (no `InterestPaid`) |
| C.8 ✅ | (6.4) Skip three cycles with the reserve funded, then **Pay investors** | One run pays all three | `InterestPaid` for the three cycles of each deposit, in order |
| C.9 ✅ | (6b.10) Be late again; Fund one bucket → Earnings 300,000; try **Split**; **Pay investors**; **Split** | Split stays dimmed while late even though earnings could cover it; after paying it works | Sim split `PaymentsLate`; `payDue` draws on net (`BucketMoved` net → reserve) and pays every due cycle; then `SplitExecuted` |
| C.10 ✅ | (7.4) Interest reserve below target with earnings available; **Pay investors**, then split | The split preview offers only what's left after the reserve refills | `BucketMoved` net → reserve (Rebalance) first; `SplitExecuted` within the rest |
| C.11 ✅ | (10.4) US, International, US deposits; repay each | Repaid strictly in deposit order | `BalloonPaid` ids in order, whatever the class |
| C.12 ✅ | (11.1) Add repayment funds from W2 (Operations), then from W1 | Both land in the repayment fund | `PayoffFunded` source **Operations** for W2, **CompanyFund** for W1 |
| C.13 ✅ | (12.2) An open project: repay every deposit, then **Close the raise** | Fully repaid once closed | `ProjectFullyRepaid` in the close transaction |
| C.14 ✅ | (12.4) After fully repaid: fund the interest reserve 1,000; split 0 / 500 / 500; add funds 1,000 | The reserve flows on to earnings; the split offers development and LEMX only; added funds all goes to earnings | `BucketMoved` reserve → net; `SplitExecuted`; `InjectionApplied` toNet 1,000 |
| C.15 ✅ | (12.5) Filled project, first deposit repaid, the last several cycles behind, some earnings: **Repay** without paying investors first | Repay works and the project is fully repaid | One transaction: `InterestPaid` for the overdue cycles, fees deferred then settled, `BalloonPaid`, `ProjectFullyRepaid` |
| C.16 ✅ | (13.3) Deposits stopped: add repayment funds, add funds, fund a bucket, collect, pay investors, split, start and finish buying LEMX, withdraw, repay, renew, request and claim pool principal | All succeed | Each as in its own case; `refusals` shows only deposits refused |
| C.17 ✅ | (13.4) Deposits stopped on one project | Another project still takes deposits | Sim `deposit` on the other project succeeds for an approved wallet |
| C.18 ✅ | (13.7) Paused: deposit and Withdraw refused; Pay investors, Collect, Repay and Add funds work | As described | Sims `ProjectPaused` for deposit and withdraw; the others' transactions succeed |
| C.19 ✅ | (15) Every transaction in this plan | — | `tx`: every transaction that changes a balance ends with a `ProjectSnapshot` equal to the chain at that block; `state`: all bookkeeping checks pass at every checkpoint |
| C.20 ✅ | Leave a deposit unpaid past maturity, then repay | Interest keeps showing as due after maturity until it's repaid | `cyclesOwed` keeps counting past maturity; record the cycles paid at repayment against the term |

## A. Accessibility and layout

| # | Steps | Expected |
|---|---|---|
| A.1 ✅ | Keyboard only: listing panel, `/portfolio/`, every `/manage/` page | Logical focus order; every focused element shows a focus ring; dialogs trap focus and Escape closes them |
| A.2 ✅ | VoiceOver: the same pages | Every control has a name; tooltips are read as descriptions; task urgency and the menu's to-do counts are read out |
| A.3 ✅ | Contrast check, light and dark client themes | All text passes WCAG AA |
| A.4 ✅ | 1291 px and 375 px, every `/manage/` page | No overlapping elements; fields and buttons one height; buttons beside a field line up with it |

---

## Before mainnet

Every run so far used the sandbox mocks (18-decimal tokens, no pool fees).
From DASHBOARD_TESTING.md: deploy a factory against the live testnet Loans
pool (8-decimal stablecoin, real fees, withdrawal queue and minimums), point a
test site and an indexer at it, walk this plan, and check:

- [ ] Amounts read and enter correctly with the 8-decimal stablecoin on every page, and in approvals. *No page-by-page pass is recorded. A project ran end to end on the real testnet pool on Nov 11 (deposit, 61 cycles paid, repaid, closed).*
- [ ] The LEMX floor (LEMX per stablecoin against the feed price) and **Start buying LEMX** with the real token decimals. *Partly: a purchase ran against the real scheduler and feed on a fork of mainnet on Nov 24, not on a live network.*
- [ ] Payable pool calls: the site quotes the pool's BNB fee exactly through its PriceHelper (plus 5%). Confirm the quote clears the real fee, any extra comes back, and "can't be priced" shows when the PriceHelper has no price. *Not run: the testnet pool charges no fee. The "can't be priced" half was seen on a fork (D7.7).*
- [ ] **Place it** below and above the real minimum deposit. The 1 wei left after the fee shows as 0 and raises no task. *Partly: below and above the minimum passed on live testnet on Nov 12 (400 dimmed, 600 placed). With no fee there, the 1 wei case didn't come up.*
- [x] Matured principal through the real withdrawal queue: request, **Claim** dimmed until funded, then claimed. *A request the pool funds at once passed on live testnet on Nov 11; a queued one passed on a fork on Nov 12.*

And for the site and the contracts:

- [ ] WalletConnect on a phone, with loans-dapp's Reown project ID. *Not run.*
- [ ] The deployed indexer with the site's domains (and preview domain) in `DASHBOARD_ORIGIN`. *Testnet: done for the stage site (seen Dec 2). Mainnet: not confirmed for any client site.*
- [ ] The Safe flow on BSC mainnet: an action from a Safe says "Sent to your Safe" and the page updates once the signers approve. *Not run.*
- [x] A stage deploy with a `fund` block. *The stage site; A.4 ran on it on Nov 10, and it was redeployed from develop on Dec 2.*
- [ ] Every finding marked for the contract team is answered or fixed, and the refusal checks and the fund's `sandbox-negative-cases.ts` pass against the mainnet factory's code. *Open: four findings are still with the contract team, and no replay against the version 6 code is recorded.*

As of Dec 2 nothing has run on live BSC mainnet; the mainnet evidence is from forks.

## Results so far

With Jake's MetaMask (W1–W5), Nov 3–10, on five projects: Engine QA (raised
1,000,000, filled and fully repaid), a second project closed after one
deposit, a third created by W2 for owner W1 (filled, then repaid after
maturity), and a fourth for the payment cases (two deposits on their own
clocks, reserves short, recovery from pool earnings), and on Nov 10 "Engine QA walk Nov 10"
(`0x1e8E…Da02`), created on `/manage/` for the cases added Nov 6–9. Every case below has
run; A.2 from the accessibility tree rather than VoiceOver. Site problems found on the way are
fixed in the commits from 2c67453 on, except those listed as open.

| Case | Result |
|---|---|
| S.1–S.9 | Pass (S.1: develop and main byte-identical without `fund`; S.9 at 389 px, Chrome's narrowest with its side panel) |
| L.1–L.11 | Pass (L.11 needs an open raise for the sticky bar) |
| P.1–P.3 | Pass |
| G.1–G.10 | Pass; G.5 and D2.6 again after 1ac32ec: without an indexer the indexer-backed parts no longer flicker, and Check a wallet keeps its text |
| G.11, G.12, D3.9, D9.4 (Nov 6) | Pass. D3.9 on a build with one class forced (every sandbox project has two rates), including W2 changing an International investor (the option stays) and a US one (US only). D9.4 live on Engine QA: request #2 showed "Requested 9s ago", Claim dimmed until the console funded it, then "2 claimed earlier." G.10 again with the job toast: approve + fund kept both links. G.2's switch toast passes too quickly to read when MetaMask switches without asking |
| P.4 (Dec 3, anvil fork) | Pass with MetaMask (W1) on a local build against an anvil fork, with a stand-in indexer: W1's 1,000 tUSDT deposit in an unlisted project showed with the note and in the totals, and the forged-creator project didn't. The indexer-stopped line was run later the same day: it showed, beside the older "Some projects couldn't load" line |
| Failure paths (Nov 6) | With the indexer stopped, the history status's ⓘ says "Couldn't reach the indexer: …". On a build with the lens's overdue list blanked, deposits past maturity still show as matured and the project as Late (worked out from the deposits); the same build showed the exact-time hover on a maturity date. Not triggered: the pool's own error names and a failed project load |
| D1.5 (old: linking a dashboard-made project), D2.1–D2.6 | Pass; D2.4's company wallet on the second project, its fee wallet on the third |
| D1.1–D1.4, D1.7, D1.9, D1.10 (Nov 6, anvil fork) | Pass on an anvil fork of BSC testnet with an injected test wallet as W1, not MetaMask; the indexer was the stage indexer through a local proxy. D1.2's project read back every term from `config()`. D1.9: listed from this browser while the indexer can't see the fork. D1.10 with the stage indexer's real "Engine QA project" (owner W1, created by W2): not listed, and its link refused. Also: a wallet given Manager on an unlisted project gets the header's Manage link. All of D1 ran again with MetaMask on testnet on Nov 10 (next row) |
| D1.1–D1.12 (Nov 10, testnet) | Pass with MetaMask. W1 created "Engine QA walk Nov 10" (`0x1e8E…Da02`, `0xa7bbb45e…fe56e`) with the indexer stopped: the address was the one predicted, `config()` equals every term, and D1.9 held (listed here, not in another browser until the indexer was back). D1.4's reject: "You cancelled in your wallet.", form kept. D1.5, D1.6, D1.8 and D1.11 used the test site's editor in local-repository mode, with a rebuild after each save: D1.5's link filled in the name and Investment → Project contract address; D1.6 offered only the listing with no project, and the clipboard held the address; D1.11 opened the listing's entry. D1.10: W5 created "W5 for W1 (D1.10)" from the fund console (`0x2a1E…a340`, owner W1): the indexer has it, but neither W1 nor W5 sees it, and its link is refused. D1.12 with the sandbox fee on: "At least 1,002.5 tUSDT". D1.8: W5 got **New project** and Manage, and the Owner list showed its name; a malformed address was left out with a build warning; emptying the list went back to `fund.trustedOwners`. As run, the editor's list replaced `fund.trustedOwners` instead of adding to it, so with W5 alone W1's projects left `/manage/` and every listing said "Investing isn't available"; fixed Nov 11 (6c1182e): the editor's list now adds to it |
| D3.1–D3.8, D4.1–D4.4 | Pass |
| D3.10 (Nov 10) | Pass on "Engine QA walk Nov 10" with the sandbox pool's fee on: at 1,001 waiting, Needs attention said "Principal waiting for the pool's minimum … (1,000 tUSDT, after its fee)", **Place in the pool** was dimmed ("Below the pool's minimum, after its fee.") and `deployPrincipal` simulated `BelowLpMinimum`; after funding 2 more, "Principal ready to place" and **Place it** (`0x2f6d73c2…658f`): 1,000.4988 lent, 2.5012 fee, 1 wei left, shown as 0 with no task. The fee was turned off again |
| G.13, D1.13–D1.15, D2.7, D3.11, D6.6, D7.7, D8.7 (Dec 2, anvil fork) | Pass with MetaMask (W1) on an anvil fork of BSC testnet, with a stand-in indexer. Sent through the wallet: a create (D1.15), a split past the dialog (D6.6), and a Cancel on a version 6 project while the pool's fee couldn't be priced (D7.7: 400 tUSDT back, 100 tLEMX held). D8.7's dialog was shown and cancelled, not sent. D7.7's version 5 half was seen with an injected test wallet only |
| G.14–G.16, D2.8 (Dec 3, anvil fork) | Pass on a local build against an anvil fork of BSC testnet with a stand-in indexer. G.14 typed in Chrome on Split earnings, and later the same day in the Invest form (`1000,500` and `2500.5`), where **Max** filled the 39,000 left in the raise; the paste was not tried. G.15 and G.16 without a wallet. D2.8 with MetaMask (W1) for the dialog and a pending offer made on the fork. **Accept anyway** was read later the same day with the offered account (W2) connected, and cancelled, not sent |
| L.12, G.17, D7.8 (Dec 3, anvil fork) | Pass with MetaMask connected (W1) on a local build against an anvil fork: L.12's line with a 500 tUSDT allowance left on the fork; **Remove it** was confirmed in MetaMask later the same day (allowance 0, line gone), and the line showed on a listing whose raise had filled; G.17 with a reverted deposit and a pending record put in browser storage ("This is below the minimum investment."); D7.8's market row, and later the dialog. L.13 run later the same day: with 39,000 left, a second wallet took 38,000 between W1's approval and investment; W1's became 1,000 and the toast stayed |
| W.24, the creator role alone (Dec 18, anvil fork) | Pass on a local build against an anvil fork of BSC testnet with a stand-in browser wallet: an address given the creator role on the fork, not a trusted owner and with no role on the project, got the link and the page and created a wallet; an address with none of those got neither. The mainnet factory's code is the same as testnet's. Not run: MetaMask, a public chain. |
| W.23, finding a wallet by its reference (Dec 17, anvil fork) | Pass with a stand-in browser wallet, in a browser holding one name out of 153 wallets. "Money" in `/manage/` now reads "funds" throughout. |
| W.15–W.22, the edges (Dec 17, anvil fork) | Pass on a local build against an anvil fork with a stand-in browser wallet. Fixed in this round: paying out to the empty address was allowed; paying one investor wallet from another gave no note; a filled raise still pointed at **Deposit**; all wallets were drawn at once; "a International investor"; the create message said to approve a wallet that was approved already. Not run: MetaMask, a Safe as the owner, a phone wallet, a failed read of the network, a public chain. |
| W.12–W.14 and the wallet list rebuilt (Dec 17, anvil fork) | Pass on a local build against an anvil fork with a stand-in browser wallet. The list had been a table whose buttons were cut off at 1280 pixels, and a form opened below the whole table: it is now one block per wallet with the form under it. W.2 to W.6 and W.9 run again on the new list (create with and without a reference, approve, add 2,500, deposit 2,000). W.13's three refusals forced on the fork, then undone. Not run: these with MetaMask, a failed read of the network |
| W.1–W.11 with MetaMask (Dec 17, anvil fork) | Pass with MetaMask on a local build against an anvil fork of BSC testnet, the owner being an address the real testnet factory had given the creator and admin roles that day. Sent through the wallet: create INV-0001 (at the address shown beforehand), approve as US, add 50,000 tUSDT, deposit it, **Pay investors** (1,000 to the wallet), pay out 400, **Collect interest to the wallet** from `/portfolio/` (2,000 for two cycles, to the wallet), and a 5,000 deposit by a separate International investor account on the project page, which showed nothing about investor wallets. W.3 read with W1 connected. Not run with MetaMask: W.2b, W.7. On the fork the portfolio card flipped between due and up to date until the fork was set to make a block every 3 seconds: the page takes the time from the latest block |
| W.1–W.11 (Dec 17, anvil fork) | Pass on a local build against an anvil fork of BSC testnet, with a stand-in browser wallet, not MetaMask, as an owner given the creator role on the fork (the real testnet factory has not granted it). A 50,000 tUSDT deposit from wallet INV-0001, 1,000 of interest paid to it, 400 paid out, and a 5,000 deposit from a plain investor address in the same project. W.3 with W1 connected. W.2b the same day, then undone on the fork. Not run: a Safe as the owner, a phone wallet, a handed-over wallet |
| X37, 8.6, D7.7, D8.7 on version 6 (Dec 3, anvil fork) | With MetaMask (W1) through the site, on version 6 projects. Closing an empty project emitted `ProjectClosed` and `ProjectFullyRepaid` together and the page read Fully repaid (guide row X37). **Finish** emitted `CompoundFinalized` only and the LEMX stayed held; **Lock now** then emitted `LemxDeposited` (guide row 8.6). D8.7 was sent this time: Add to the repayment fund past the over-funding dialog, fund 400.12 to 1,400.12. D7.7's other half: with the factory's version unreadable, **Finish** is dimmed with "The project's contract version can't be read right now. Try again later." Not run: a version 5 **Cancel** while the pool's fee can't be priced, with a real wallet |
| G.18 (Dec 3, anvil fork) | Pass on a local build against an anvil fork with a 1,000-deposit project, no wallet: 14 requests to load, 27 in 32 seconds. The same 250-read request was accepted by each of the three public testnet hosts (about 200 ms), and a request of the same size by each of the four public mainnet hosts. Not run: 1,000 deposits on a public chain, or several visitors behind one address |
| D5.1–D5.6, D6.1–D6.5 | Pass |
| D5.4 again, D5.7–D5.9, D8.3 (Nov 10) | Pass. On the fourth project (deposits past maturity, payments waiting): D5.9's **Pay investors** was dimmed ("Add 200 tUSDT or more first: a run now would pay nothing.") with no Pay investors in Needs attention, and offered again after **Add funds** 1,000; the run (`0x289b212d…bc88`) paid deposit #1 three cycles and stopped, and the toast and the card's **Last payment run** said "Paid 900 tUSDT of interest: deposit #1 (3 cycles). Management fees: 400 tUSDT deferred … Deposit #1 is waiting: its next cycle needs 200 tUSDT more." (400 is the total now deferred; this run added 150). D5.8: one payment item covering the deferred fees and the reserve refill. D8.3: "2 deposits have matured and aren't repaid", repaid oldest first: #0, #1. D5.9 also before a sweep on the new project ("Add 20.02 tUSDT or more first"). D5.7 on the new project, one cycle paid with its fee deferred and the next due: **Fill in** put in 75.075 (20.02 interest, its fee, the 5.005 deferred, both reserves back to target); after adding it and paying (`0xff81383b…d0ba`): nothing due, nothing deferred, reserves 40.04 and 5.005 at their targets, earnings 0, "All caught up" |
| D7.1–D7.6, D8.1–D8.6, D9.1–D9.3 | Pass |
| D10.1, D11.1, D11.2 | Pass |
| C.1–C.20 | Pass. C.20: a deposit repaid 8 minutes after maturity was paid one cycle past its term. The contract team confirmed that's intended: maturity is a repayment deadline, not a stop, so interest accrues until the deposit is repaid |
| A.1, A.2 | Pass (A.2 from the accessibility tree, not VoiceOver) |
| A.3 | Light theme passes everywhere. As run, client theme colours didn't apply at all (`global.css` overrode them, on main too); with a dark theme forced on, two misses: the home card category chips and the red "bad" tone. Both were fixed afterwards (8c3282b applies the client theme, 16654c2 the status colours); no re-run of A.3 is recorded |
| A.4 (Nov 10, stage) | Pass, after one fix. On the stage site (develop e731194), project "Hawaii" (payments due, a deposit past maturity, a LEMX purchase running), without a wallet: the project list, New project, the eight project pages and an investor's page at 1291 px and 375 px; the New project form with W1 connected at 1227 px and 382 px (Chrome's narrowest with its side panel). No overlaps; the page never scrolls sideways (the page menu and wide tables scroll in their own boxes); every field and button is 44 px (small buttons 34, the Investors search and filters 36); buttons beside a field line up with it; no ⓘ sits alone on a line; the LEMX floor control's Cancel has its own row at both widths. The miss, now fixed: at desktop widths **Lower floor** sat 4 px above its field, because the field's label has an ⓘ (the label row grew from 20 to 24 px) and `.mg-inline` places the button a fixed label height down. `.mg-field-label` now holds its line height to `--mg-label-h`; with that rule on stage, the button lines up (0 px) and every label with an ⓘ is 20 px with the ⓘ centred, at both widths |
| C.19 | The snapshot after every transaction to a money-moving function equals the chain: 88 on Engine QA, 13 on the third project, all on the fourth; all bookkeeping checks pass at every checkpoint |
| Refusals | Live simulations pass at every checkpoint (33 to 41 cases, by the project's state), none failed. The fund's `sandbox-negative-cases.ts` 79 of 79, bytecode identical to the deployed sandbox |

## Reporting

For each failure note the case number, the wallet, the project address, the
page and what you saw (a screenshot with the toast), the transaction link or
the simulation output, and the `state` output. Site problems are fixed in
this repo. Anything in the contracts, the indexer, the sandbox mocks or the
fund's docs goes in the findings log in the private real-estate-fund repo
(`docs/engine-e2e/FINDINGS.md`), and into its report for the contract team.

## Coverage of DASHBOARD_TESTING.md

Every case in the fund dashboard's plan, and where it is here. (The
case-by-case map against the fund's contract plan, TESTING.md, is kept with
the findings in the private repo.)

| Dashboard | Here | Note |
|---|---|---|
| G.1 | G.1 | |
| G.2 | G.2, S.6 | |
| G.3 | G.3 | Lists this site's projects only: linked ones, and ones its trusted owners created and own |
| G.4 | G.4, S.8 | No "Open by address"; untrusted links aren't shown |
| G.5 | G.5 | Plus the no-`indexerUrl` case and Check a wallet |
| G.6 | G.6, A.4 | Client themes instead of system dark mode |
| G.7 | G.7, L.6 | |
| D1.1–D1.4 | D1.1–D1.4 | D1.3 and D1.4 stop on the field, before the factory's preflight |
| D2.1–D2.4 | D2.1–D2.4 | D2.3 also needs W5 as a trusted owner |
| D3.1–D3.7 | D3.1–D3.7 | D3.3 invests from the listing instead of the console |
| D4.1–D4.4 | D4.1–D4.4 | |
| D5.1–D5.5 | D5.1–D5.5 | |
| D6.1–D6.5 | D6.1–D6.5 | |
| D7.1–D7.5 | D7.1–D7.5 | |
| D8.1–D8.6 | D8.1–D8.6 | |
| D9.1–D9.3 | D9.1–D9.3 | D9.2: Claim is dimmed until funded instead of being refused |
| D10.1 | D10.1 | |
| D11.1 | D11.1 | |
| Before mainnet (5 checks) | Before mainnet | The fee check is for exact quotes instead of a fee ladder |

Cases here that the dashboard's plan doesn't have: S.1–S.9, L.1–L.11,
P.1–P.3, G.8–G.10, D1.5–D1.12, D2.5, D2.6, D3.8, D3.10, D5.6–D5.9, D11.2, C.1–C.20, A.1–A.4,
and the site and contract checks before mainnet.
