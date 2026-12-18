// The header's Manage link: shown once the connected wallet holds a role on
// one of this site's projects, has a handover waiting there, is one of the
// site's trusted owners (who can create projects there), or owns an investor
// wallet or may create one (wallets.ts). /manage/ is open to
// any wallet; the link only appears for the people who run projects.
import { useQueries } from '@tanstack/react-query';
import { useAccount, usePublicClient } from 'wagmi';
import { duties } from './duties';
import { useSiteProjects } from './projects';
import { isTrustedOwner, linkQuery, rolesQuery, type Listing, type Trust } from './queries';
import { useOwnedWallets } from './wallets';

export function ManageLink({ sites, trust, chainId, current }: { sites: Listing[]; trust: Trust; chainId: number; current: boolean }) {
  const client = usePublicClient();
  const { address } = useAccount();
  const owner = isTrustedOwner(trust, address);
  // No reads until a wallet connects, and none for an owner, who always gets the link.
  // The indexer is read once per page here, not polled.
  const look = Boolean(address) && !owner;
  const { projects } = useSiteProjects(sites, trust, chainId, look, false, false);
  const links = useQueries({ queries: projects.map((l) => ({ ...linkQuery(client, trust, l.project), enabled: Boolean(client) && look })) });
  const roles = useQueries({ queries: projects.map((l, i) => rolesQuery(client, l.project, address, look && links[i].data?.trusted === true)) });
  // An address that owns an investor wallet, or may create one, does so from a project's Investor wallets page.
  const wallets = useOwnedWallets(owner ? null : trust.walletFactory, address);
  if (!address || !(owner || roles.some((r) => duties(r.data)) || wallets.data?.canCreate === true || (wallets.data?.count ?? 0n) > 0n)) return null;
  return (
    <a className="wallet-manage" href="/manage/" aria-current={current ? 'page' : undefined}>
      Manage
    </a>
  );
}
