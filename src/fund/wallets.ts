// Investor wallets: the fund repo's WalletFactory and OwnerWallet
// (contracts/wallet/). A company holds one wallet per investor, all owned by
// one address of its own, and each wallet is the investor on a project. The
// project needs nothing special for this: a wallet is approved, deposits and
// is paid like any other address. Investors who come on their own still
// invest from their own wallet; none of this shows for them.
//
// The site has no backend, so the link between an investor and their wallet
// is a reference the company chooses ("INV-0001"). The wallet's address is
// worked out from it, and this browser remembers which reference made which
// wallet. Names never go on chain.
import { queryOptions, useQuery } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { erc20Abi, keccak256, parseAbi, toHex, type Abi, type Address, type Hex, type PublicClient } from 'viem';
import { usePublicClient } from 'wagmi';
import { projectAbi } from './abi';

export const walletFactoryAbi = parseAbi([
  'function CREATOR_ROLE() view returns (bytes32)',
  'function hasRole(bytes32 role, address account) view returns (bool)',
  'function createWallet(address owner) returns (address wallet)',
  'function createWalletDeterministic(address owner, bytes32 salt) returns (address wallet)',
  'function predictAddress(address owner, bytes32 salt) view returns (address)',
  'function isWallet(address wallet) view returns (bool)',
  'function walletCount(address owner) view returns (uint256)',
  'function getWalletsByOwner(address owner, uint256 offset, uint256 limit) view returns (address[])',
  'function isWalletOwnerPair(address wallet, address owner) view returns (bool)',
  'event WalletCreated(address indexed owner, address indexed wallet, uint256 index)',
  'error AddressZero()',
  'error NotWallet()',
  'error RoleMismatch()',
]);

// The wallet contracts are built without revert strings, so a call from an
// address that lacks the role comes back with no reason at all. These say
// the likeliest cause in place of the page's balance-and-allowance guess.
export const FACTORY_REFUSED = 'The wallet factory refused it. Check that the connected address still has the creator role, and that this wallet hasn’t been created already.';
export const WALLET_REFUSED = 'The investor wallet refused it. Check that the connected address still owns this wallet, and that the wallet holds the amount.';

const ownerWalletAbi = parseAbi([
  'function executeBatch(address[] targets, uint256[] values, bytes[] datas) returns (bytes[] results)',
  'function transferToken(address token, address to, uint256 amount)',
  'error LengthMismatch()',
  'error InsufficientBalance()',
]);

/**
 * OwnerWallet's calls, with the project's errors: a wallet passes a refusal
 * from the project on unchanged, so the page can still say it in plain words.
 */
export const walletCallAbi = [...ownerWalletAbi, ...projectAbi.filter((x) => x.type === 'error')] as Abi;

/** keccak256("CREATOR_ROLE"): who may create wallets on the factory. */
const CREATOR_ROLE = keccak256(toHex('CREATOR_ROLE'));

/** The most wallets read for one owner. */
export const MAX_WALLETS = 500n;

/** The salt a reference stands for. The factory mixes the owner in, so two owners can use the same reference. */
export const saltFor = (reference: string): Hex => keccak256(toHex(reference.trim()));

/** The wallets an address owns on the factory, and whether it may create more. */
export const ownedWalletsQuery = (client: PublicClient | undefined, factory: Address | null | undefined, account: Address | undefined, scope: string = 'site') =>
  queryOptions({
    // `scope` is a project on /manage/, so a transaction there re-reads this (useRefreshProject).
    queryKey: ['fund-wallets', scope, factory, account],
    enabled: Boolean(client && factory && account),
    refetchInterval: 30_000,
    queryFn: async () => {
      const [canCreate, count, wallets] = await client!.multicall({
        allowFailure: false,
        contracts: [
          { address: factory!, abi: walletFactoryAbi, functionName: 'hasRole', args: [CREATOR_ROLE, account!] },
          { address: factory!, abi: walletFactoryAbi, functionName: 'walletCount', args: [account!] },
          { address: factory!, abi: walletFactoryAbi, functionName: 'getWalletsByOwner', args: [account!, 0n, MAX_WALLETS] },
        ],
      });
      return { canCreate, count, wallets };
    },
  });

export const useOwnedWallets = (factory: Address | null | undefined, account: Address | undefined, scope?: string) =>
  useQuery(ownedWalletsQuery(usePublicClient(), factory, account, scope));

/** Each wallet's investor type on a project and how much of the project's token it holds. */
export const walletRowsQuery = (client: PublicClient | undefined, project: Address, token: Address, wallets: readonly Address[]) =>
  queryOptions({
    queryKey: ['fund-wallet-rows', project, wallets.join()],
    enabled: Boolean(client && wallets.length),
    refetchInterval: 30_000,
    queryFn: async () => {
      const read = await client!.multicall({
        allowFailure: false,
        contracts: wallets.flatMap(
          (w) =>
            [
              { address: project, abi: projectAbi, functionName: 'investorClass', args: [w] },
              { address: token, abi: erc20Abi, functionName: 'balanceOf', args: [w] },
            ] as const,
        ),
      });
      return wallets.map((wallet, i) => ({ wallet, class: Number(read[i * 2]), balance: read[i * 2 + 1] as bigint }));
    },
  });

/** The address a reference would make for this owner, and whether that wallet exists already. */
export const predictQuery = (client: PublicClient | undefined, factory: Address | null, owner: Address | undefined, reference: string) =>
  queryOptions({
    queryKey: ['fund-wallet-predict', factory, owner, reference.trim()],
    enabled: Boolean(client && factory && owner && reference.trim()),
    queryFn: async () => {
      const address = await client!.readContract({ address: factory!, abi: walletFactoryAbi, functionName: 'predictAddress', args: [owner!, saltFor(reference)] });
      const exists = await client!.readContract({ address: factory!, abi: walletFactoryAbi, functionName: 'isWallet', args: [address] });
      return { address, exists };
    },
  });

// ---------- References, kept in this browser ----------

type Labels = Record<string, string>;
const listeners = new Set<() => void>();
const cache = new Map<string, { raw: string | null; labels: Labels }>();

// Browser storage can be unavailable (private windows, blocked site data): references then last until the page reloads.
function readLabels(key: string): Labels {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return cache.get(key)?.labels ?? EMPTY;
  }
  const hit = cache.get(key);
  if (hit && hit.raw === raw) return hit.labels;
  let labels: Labels = EMPTY;
  try {
    const parsed = JSON.parse(raw || '{}');
    if (parsed && typeof parsed === 'object') labels = parsed;
  } catch {
    // Unreadable: start again.
  }
  cache.set(key, { raw, labels });
  return labels;
}
const EMPTY: Labels = {};

/**
 * The references this browser has saved for an owner's wallets on a factory,
 * by wallet address (lower case), and a way to save one.
 */
export function useWalletLabels(chainId: number, factory: Address | null | undefined) {
  const key = `fund-wallet-labels:${chainId}:${(factory ?? '').toLowerCase()}`;
  const labels = useSyncExternalStore(
    (onChange) => {
      listeners.add(onChange);
      window.addEventListener('storage', onChange);
      return () => {
        listeners.delete(onChange);
        window.removeEventListener('storage', onChange);
      };
    },
    () => readLabels(key),
  );
  const save = useCallback(
    (wallet: Address, reference: string) => {
      const next = { ...readLabels(key) };
      if (reference.trim()) next[wallet.toLowerCase()] = reference.trim();
      else delete next[wallet.toLowerCase()];
      const raw = JSON.stringify(next);
      try {
        localStorage.setItem(key, raw);
      } catch {
        cache.set(key, { raw: null, labels: next });
      }
      listeners.forEach((l) => l());
    },
    [key],
  );
  return { labels, save, labelOf: (wallet: string) => labels[wallet.toLowerCase()] ?? null };
}
