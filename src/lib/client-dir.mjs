// Where the client's content repo lives. Locally that's ./client (a clone or
// symlink); on Cloudflare the client repo is the build root and the engine is
// cloned into ./engine, so the build sets CLIENT_DIR=..
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';

const raw = resolve(process.cwd(), process.env.CLIENT_DIR || 'client');

if (!existsSync(resolve(raw, 'site.config.json'))) {
  throw new Error(
    `No client content found at ${raw} (missing site.config.json).\n` +
      `Set CLIENT_DIR, or run: pnpm client <path-or-git-url>`,
  );
}

export const clientDir = realpathSync(raw);

/** Reads a JSON file from the client repo; returns fallback if it's missing. */
export function readClientJson(relPath, fallback = {}) {
  const file = resolve(clientDir, relPath);
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Jesse-only settings: repo, branch, siteUrl, authUrl. Not editable in the CMS. */
export function readClientConfig() {
  const cfg = readClientJson('site.config.json');
  return {
    repo: process.env.CMS_REPO || cfg.repo || '',
    branch: cfg.branch || 'main',
    siteUrl: (process.env.SITE_URL || cfg.siteUrl || '').replace(/\/$/, ''),
    authUrl: process.env.CMS_AUTH_URL || cfg.authUrl || '',
    listingsPath: cfg.listingsPath || 'projects',
    fund: readFundConfig(cfg.fund),
  };
}

// Chains the wallet pages support: BSC testnet and BSC mainnet (factory live since 2026-11-11).
export const FUND_CHAINS = [97, 56];

export const isAddress = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);

/**
 * A wallet set as an environment variable on the site's Pages project, where
 * nobody with editor or repo access can change it. A bad one fails the build.
 */
function envWallet(name) {
  const v = (process.env[name] || '').trim();
  if (!v) return null;
  if (!isAddress(v)) throw new Error(`${name} must be a wallet address: 0x followed by 40 letters and numbers`);
  return v;
}

/**
 * The wallet whose projects this site shows, and the only one that creates
 * them on /manage/: the FUND_OWNER environment variable. One site, one
 * company, so it's a single wallet. Until a site has the variable set it falls
 * back to site.config.json's `fund.trustedOwners`.
 */
function readOwners(fromConfig) {
  const owner = envWallet('FUND_OWNER');
  if (owner) return [owner];
  if (fromConfig.length) console.warn(`FUND_OWNER isn't set: using "trustedOwners" from site.config.json. Set FUND_OWNER on the Pages project.`);
  else console.warn(`FUND_OWNER isn't set: no project shows and none can be created until it is.`);
  return fromConfig;
}

/**
 * The optional `fund` block: turns on the wallet pages for listings linked to
 * real-estate-fund projects. Missing means no wallet code at all. It's only in
 * site.config.json, so a mistake here is the site manager's: fail the build
 * with a clear message rather than ship a site that trusts the wrong contracts.
 */
function readFundConfig(fund) {
  if (fund == null) return null;
  const fail = (msg) => {
    throw new Error(`site.config.json "fund": ${msg}`);
  };
  if (typeof fund !== 'object' || Array.isArray(fund)) fail('must be an object');
  if (!FUND_CHAINS.includes(fund.chainId)) fail(`chainId must be one of ${FUND_CHAINS.join(', ')}`);
  const addresses = (key) => {
    const list = fund[key];
    if (!Array.isArray(list) || !list.length || !list.every(isAddress)) fail(`${key} must be a list of 0x addresses`);
    return list;
  };
  if (!isAddress(fund.lens)) fail('lens must be a 0x address');
  if (fund.walletConnectProjectId != null && typeof fund.walletConnectProjectId !== 'string') {
    fail('walletConnectProjectId must be a string');
  }
  // The fund repo's indexer Worker: lists and history on /manage/. Optional.
  if (fund.indexerUrl != null && !/^(https:\/\/|http:\/\/localhost[:/])/.test(fund.indexerUrl)) {
    fail('indexerUrl must be an https URL');
  }
  // The fund repo's WalletFactory: investor wallets a company holds for its investors. Optional.
  if (fund.walletFactory != null && !isAddress(fund.walletFactory)) fail('walletFactory must be a 0x address');
  // Only used until the site has FUND_OWNER set (readOwners).
  if (fund.trustedOwners != null && !(Array.isArray(fund.trustedOwners) && fund.trustedOwners.every(isAddress))) {
    fail('trustedOwners must be a list of 0x addresses');
  }
  return {
    chainId: fund.chainId,
    factories: addresses('factories'),
    lens: fund.lens,
    trustedOwners: readOwners(fund.trustedOwners ?? []),
    /** FUND_MANAGEMENT_FEE_WALLET: the management fee wallet of every project created on /manage/; null leaves it to the form. */
    feeWallet: envWallet('FUND_MANAGEMENT_FEE_WALLET'),
    /** FUND_COMPANY_WALLET: the company wallet of every project created on /manage/, the same way. */
    companyWallet: envWallet('FUND_COMPANY_WALLET'),
    walletConnectProjectId: fund.walletConnectProjectId || '',
    indexerUrl: (fund.indexerUrl || '').replace(/\/+$/, ''),
    /** The WalletFactory whose investor wallets /manage/ and /portfolio/ work with; null turns those screens off. */
    walletFactory: fund.walletFactory || null,
  };
}
