// /portfolio/: the connected wallet's positions in this site's projects only,
// never another client's: those its listings link to, and those its trusted
// owners created and own that no listing links to (a listing unlinked or
// deleted after people invested), so an investment never just disappears.
// An address that owns investor wallets (wallets.ts) sees their positions too,
// each under its wallet.
import { useQueries } from '@tanstack/react-query';
import type { Chain } from 'viem';
import { useAccount, usePublicClient } from 'wagmi';
import { formatAmount, shortAddress } from './format';
import { ConnectPrompt } from './InvestPanel';
import { NoIndexer, ixStoppedAt, useIxStatus } from './manage/ix';
import { PositionCard } from './PositionCard';
import { positionsFor } from './positions';
import { useSiteProjects } from './projects';
import { depositsQuery, linkQuery, projectQuery, same, type Listing, type Trust } from './queries';
import { useChainNow } from './ui';
import { useOwnedWallets, useWalletLabels } from './wallets';

interface Props {
  listings: Listing[];
  trust: Trust;
  chain: Chain;
}

export default function Portfolio({ listings: linked, trust, chain }: Props) {
  // Two listings can link to one project: its positions show, and count, once.
  const unique = linked.filter((l, i) => linked.findIndex((x) => same(x.project, l.project)) === i);
  const client = usePublicClient();
  const { address, isConnected } = useAccount();
  // The site's other projects are looked up once a wallet connects, each checked on chain like on /manage/.
  const { projects: listings, ixPending, ixError, unchecked } = useSiteProjects(unique, trust, chain.id, isConnected, false);
  const stopped = ixStoppedAt(useIxStatus(isConnected).data) !== null;
  const now = useChainNow(0);
  // Investor wallets the connected address owns, on sites with a wallet factory.
  const owned = useOwnedWallets(trust.walletFactory, address);
  const { labelOf } = useWalletLabels(chain.id, trust.walletFactory);

  const links = useQueries({ queries: listings.map((l) => linkQuery(client, trust, l.project)) });
  const trusted = (i: number) => links[i].data?.trusted === true;
  const projects = useQueries({
    queries: listings.map((l, i) => projectQuery(client, trust.lens, l.project, trusted(i))),
  });
  const deposits = useQueries({
    queries: listings.map((l, i) => depositsQuery(client, l.project, trusted(i) && isConnected)),
  });

  if (!isConnected || !address) {
    return (
      <div className="fp fp-portfolio-empty">
        <p>Connect your wallet to see your investments on this site.</p>
        <ConnectPrompt label="Connect wallet" />
      </div>
    );
  }

  const held = trust.walletFactory ? (owned.data?.wallets ?? []) : [];
  const loading = ixPending || (Boolean(trust.walletFactory) && owned.isPending) || listings.some((_, i) => links[i].isPending || (trusted(i) && (projects[i].isPending || deposits[i].isPending)));
  const failed = listings.some((_, i) => links[i].isError || projects[i].isError || deposits[i].isError);

  const groups = listings.flatMap((listing, i) => {
    const link = links[i].data;
    const data = projects[i].data;
    const all = deposits[i].data;
    if (!link?.trusted || !data || !all) return [];
    const offsetNow = now + BigInt(Math.floor(data.clockOffset));
    const positions = positionsFor(address, all, data, link.cycleDuration, offsetNow);
    const inWallets = held.map((wallet) => ({ wallet, positions: positionsFor(wallet, all, data, link.cycleDuration, offsetNow) })).filter((w) => w.positions.length);
    if (!positions.length && !inWallets.length) return [];
    const ctx = { project: listing.project, token: link.token, cycleDuration: link.cycleDuration, data, deposits: all, now: offsetNow };
    return [{ listing, positions, inWallets, ctx }];
  });

  // Totals, when every project pays in the same token.
  const tokens = new Set(groups.map((g) => `${g.ctx.token.symbol}:${g.ctx.token.decimals}`));
  const totals =
    (groups.length > 1 || groups.some((g) => g.inWallets.length > 0)) && tokens.size === 1
      ? groups
          .flatMap((g) => [...g.positions, ...g.inWallets.flatMap((w) => w.positions)])
          .reduce(
            (t, p) => ({
              invested: t.invested + (p.deposit.repaid ? 0n : p.deposit.principal),
              received: t.received + p.received,
              owed: t.owed + p.owed,
            }),
            { invested: 0n, received: 0n, owed: 0n },
          )
      : null;
  const token = groups[0]?.ctx.token;
  const amount = (v: bigint) => `${formatAmount(v, token!.decimals)} ${token!.symbol}`;

  return (
    <div className="fp-portfolio">
      {totals && (
        <dl className="fp-totals">
          <div>
            <dt>Invested now</dt>
            <dd>{amount(totals.invested)}</dd>
          </div>
          <div>
            <dt>Interest received</dt>
            <dd>{amount(totals.received)}</dd>
          </div>
          <div>
            <dt>Interest due now</dt>
            <dd>{amount(totals.owed)}</dd>
          </div>
        </dl>
      )}
      {groups.map(({ listing, positions, inWallets, ctx }) => (
        <section key={listing.project} className="fp fp-group" aria-labelledby={`fp-g-${listing.project}`}>
          <div className="fp-head">
            <h2 id={`fp-g-${listing.project}`}>{listing.url ? <a href={listing.url}>{listing.title}</a> : listing.title}</h2>
            {chain.testnet && <span className="fp-tag">Test network</span>}
          </div>
          {listing.unlisted && <p className="fp-muted">This project has no page on this site at the moment. Your investment and its payments are unaffected.</p>}
          {positions.length > 0 && (
            <div className="fp-pos-grid">
              {positions.map((p) => (
                <PositionCard key={String(p.deposit.id)} p={p} ctx={ctx} />
              ))}
            </div>
          )}
          {inWallets.map((w) => (
            <div key={w.wallet} className="fp-held">
              <h3 className="fp-sub">
                Held in investor wallet {labelOf(w.wallet) ? `${labelOf(w.wallet)} · ` : ''}
                <span title={w.wallet}>{shortAddress(w.wallet)}</span>
              </h3>
              <div className="fp-pos-grid">
                {w.positions.map((p) => (
                  <PositionCard key={String(p.deposit.id)} p={p} ctx={ctx} heldInWallet />
                ))}
              </div>
            </div>
          ))}
        </section>
      ))}
      {loading && <p className="fp-muted">Loading your investments…</p>}
      {(failed || unchecked > 0) && <p className="fp-muted">Some projects couldn't load. Reload the page to try again.</p>}
      {Boolean(trust.walletFactory) && owned.isError && <p className="fp-muted">Your investor wallets couldn't be read right now, so investments held in them may be missing here. Reload the page to try again.</p>}
      {stopped && !ixError && <p className="fp-muted">The list of projects without a page on this site is out of date right now, so a recent investment in one may be missing here. The investment itself is unaffected.</p>}
      {ixError && !(ixError instanceof NoIndexer) && <p className="fp-muted">Projects without a page on this site couldn't be looked up right now, so an investment in one may be missing here. Reload the page to try again.</p>}
      {!loading && !failed && !unchecked && groups.length === 0 && (
        <div className="fp">
          <p>This wallet has no investments on this site yet.</p>
        </div>
      )}
      <p className="fp-sub fp-wallet-note">
        Showing wallet {address}
        {held.length > 0 ? ` and the ${held.length === 1 ? 'investor wallet' : `${held.length} investor wallets`} it owns` : ''}.
      </p>
    </div>
  );
}

