// The projects /manage/ lists: those the site's listings link to, then every
// project the indexer knows of that a trusted owner created and a trusted
// owner owns, then any created in this browser that the indexer hasn't
// caught up with (or that a site without an indexer can't find again).
// The creator matters: the factory lets anyone create a project naming any
// owner, so a stranger could name one of the site's owners, with their own
// payout wallets. Only the creator (msg.sender) can't be faked, and it's read
// from the chain: the indexer's answer and this browser's storage only say
// where to look (creatorQuery). Every project still passes the link check
// before anything about it shows.
import { useMemo, useRef, useSyncExternalStore } from 'react';
import { queryOptions, useQueries } from '@tanstack/react-query';
import { getAddress, isAddress, isHex, parseEventLogs, type Address, type Hex, type PublicClient } from 'viem';
import { usePublicClient } from 'wagmi';
import { projectFactoryAbi } from './abi';
import { shortAddress } from './format';
import { useIndexerUrl, useIxProjects } from './manage/ix';
import { isTrustedOwner, same, type EditorListing, type Listing, type Trust } from './queries';

const CREATED_KEY = 'fund-created-projects';

/** The site's editor (Sveltia CMS) on /manage/, and the listings it can link a project to. */
export interface Editor {
  url: string;
  listings: EditorListing[];
}

/** A listing's page in the editor. */
export const editorEntryUrl = (editor: Editor, slug: string) => `${editor.url}#/collections/listings/entries/${encodeURIComponent(slug)}`;

/**
 * A new listing in the editor with these fields filled in from the link
 * (Sveltia 0.258+ fills fields inside an object too, e.g. `investment.project`).
 */
export const editorNewUrl = (editor: Editor, fields: Record<string, string>) =>
  `${editor.url}#/collections/listings/new?${Object.entries(fields)
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&')}`;

/** What makes a project's address: the factory derives it from the creator, the owner named and a salt. */
export interface CreatedBy {
  factory: Address;
  creator: Address;
  owner: Address;
  salt: Hex;
}

interface Created extends Partial<CreatedBy> {
  chainId: number;
  project: Address;
  name: string;
}

/** A project's name for the page: the one it was created with, else its address. */
export const projectTitle = (project: Address, name?: string) => name?.trim() || `Project ${shortAddress(project)}`;

// Browser storage can be unavailable (private windows, blocked site data):
// then a new project only shows once the indexer lists it.
let created: Created[] | null = null;
const listeners = new Set<() => void>();
function readCreated(): Created[] {
  if (created) return created;
  try {
    created = JSON.parse(localStorage.getItem(CREATED_KEY) || '[]');
  } catch {
    created = [];
  }
  return created!;
}

/**
 * Remember a project created from this browser, so /manage/ lists it straight
 * away. `by` is kept so the page can check the address against the factory
 * later: anything can be written into browser storage.
 */
export function rememberCreated(chainId: number, project: Address, name: string, by: CreatedBy) {
  const next = [...readCreated().filter((c) => !same(c.project, project)), { chainId, project, name, ...by }];
  created = next;
  try {
    localStorage.setItem(CREATED_KEY, JSON.stringify(next));
  } catch {
    // Only the reload is lost; the indexer still finds it.
  }
  listeners.forEach((l) => l());
}

function useCreated(chainId: number) {
  const all = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
    readCreated,
  );
  return useMemo(() => all.filter((c) => c.chainId === chainId), [all, chainId]);
}

/**
 * Who created a project, from the chain; null when that can't be shown.
 * A project made in this browser carries what its address was derived from,
 * and the factory says whether that gives this address. One the indexer
 * reported is looked up by its creation transaction, whose receipt has the
 * factory's ProjectCreated event. Either way a made-up entry proves nothing.
 */
const creatorQuery = (client: PublicClient | undefined, trust: Trust, indexer: string, project: Address, by: Partial<CreatedBy> | undefined, enabled: boolean) =>
  queryOptions({
    queryKey: ['fund-creator', project.toLowerCase(), by?.salt ?? indexer],
    staleTime: Infinity,
    enabled: enabled && Boolean(client),
    queryFn: async (): Promise<Address | null> => {
      const ours = (a: unknown): a is Address => typeof a === 'string' && trust.factories.some((f) => same(f, a));
      if (by) {
        const { factory, creator, owner, salt } = by;
        if (!ours(factory) || !isAddress(creator ?? '') || !isAddress(owner ?? '') || !isHex(salt) || salt.length !== 66) return null;
        const at = await client!.readContract({ address: factory, abi: projectFactoryAbi, functionName: 'predictProjectAddress', args: [creator!, owner!, salt] });
        return same(at, project) ? creator! : null;
      }
      if (!indexer) return null;
      const r = await fetch(`${indexer}/v1/projects/${project.toLowerCase()}`);
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`indexer: HTTP ${r.status}`);
      const hash = (await r.json()).tx_hash;
      if (!isHex(hash) || hash.length !== 66) return null;
      const rc = await client!.getTransactionReceipt({ hash });
      const made = parseEventLogs({ abi: projectFactoryAbi, eventName: 'ProjectCreated', logs: rc.logs }).find((l) => ours(l.address) && same(l.args.project, project));
      return made?.args.creator ?? null;
    },
  });

/**
 * This site's projects, listings first (their titles and pages win). `enabled`
 * holds back the indexer request (the header asks only once a wallet connects);
 * `live: false` reads it once instead of polling (the header, on every page).
 * `checkCreators: false` takes the indexer's and the browser's word for who
 * created a project: enough for the header, which only decides on a link.
 * `unchecked` counts the projects left out because that check couldn't be
 * made; `recheck` tries them again.
 */
export function useSiteProjects(listings: Listing[], trust: Trust, chainId: number, enabled = true, live = true, checkCreators = true) {
  const client = usePublicClient();
  const indexer = useIndexerUrl();
  const ix = useIxProjects(enabled, live);
  const mine = useCreated(chainId);
  // Projects no listing links to, whose owner and creator are said to be trusted: each is checked on chain.
  const candidates = useMemo(() => {
    const out: { project: Address; name: string; by?: Partial<CreatedBy> }[] = [];
    const add = (project: string, name: string, by?: Partial<CreatedBy>) => {
      if (isAddress(project) && ![...listings, ...out].some((l) => same(l.project, project))) out.push({ project: getAddress(project), name: String(name ?? ''), by });
    };
    for (const p of ix.data ?? []) if (isTrustedOwner(trust, p.creator) && isTrustedOwner(trust, p.owner)) add(p.address, p.name);
    // An entry stored before proofs were kept has none: it is looked up at the indexer like any other project.
    for (const c of mine) add(c.project, c.name, c.salt ? { factory: c.factory, creator: c.creator, owner: c.owner, salt: c.salt } : undefined);
    return out;
  }, [listings, ix.data, mine, trust.trustedOwners]);
  const creators = useQueries({ queries: candidates.map((c) => creatorQuery(client, trust, indexer, c.project, c.by, enabled && checkCreators)) });
  const checked = creators.map((q) => q.data).join();
  const projects = useMemo(
    () => [
      ...listings,
      ...candidates
        .filter((_, i) => !checkCreators || isTrustedOwner(trust, (creators[i].data as Address | null | undefined) ?? undefined))
        .map((c) => ({ project: c.project, title: projectTitle(c.project, c.name), url: '', unlisted: true })),
    ],
    [listings, candidates, checked, checkCreators, trust.trustedOwners],
  );
  const checking = checkCreators && creators.some((q) => q.isPending && !q.error);
  // A lookup that failed (the node didn't return the receipt, or refused the request) leaves its project out: say so.
  // A lookup being tried again has no error for the moment: it stays counted until it answers.
  const failures = useRef(new Set<string>());
  creators.forEach((q, i) => {
    if (q.isError) failures.current.add(candidates[i].project);
    else if (q.isSuccess) failures.current.delete(candidates[i].project);
  });
  const failed = checkCreators ? creators.filter((_, i) => failures.current.has(candidates[i].project)) : [];
  const recheck = () => failed.forEach((q) => q.isError && void q.refetch());
  return { projects, ixPending: enabled && ((ix.isPending && !ix.error) || checking), ixError: ix.error, unchecked: failed.length, rechecking: failed.some((q) => q.isFetching), recheck };
}
