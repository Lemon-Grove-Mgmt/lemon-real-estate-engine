// Writes dist/_headers, which Cloudflare Pages reads and serves with every
// page. `pnpm dev` and `pnpm preview` don't use it. A client's own
// public/_headers is kept: its rules come after these.
import { readFile, writeFile } from 'node:fs/promises';

/**
 * Who may show the site in a frame: only itself, so no other site can lay a
 * page of its own over the buttons that send transactions. Safe{Wallet} opens
 * a site in a frame to use it as a Safe App (WalletIsland's safeWallet), so
 * sites with wallet pages allow it too.
 *
 * There is no script-src: clients can put their own embeds in page text, and
 * the wallet dialog loads from each wallet's own servers.
 */
export function securityHeaders(fund) {
  const frames = fund ? "'self' https://app.safe.global" : "'self'";
  return `/*
  Content-Security-Policy: frame-ancestors ${frames}; base-uri 'self'; object-src 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin

# The editor holds a GitHub sign-in: nothing may frame it.
/admin/*
  X-Frame-Options: DENY
  Content-Security-Policy: frame-ancestors 'none'
`;
}

/** Astro integration: adds the file once the site is built. */
export const securityHeadersIntegration = (fund) => ({
  name: 'engine-security-headers',
  hooks: {
    'astro:build:done': async ({ dir }) => {
      const file = new URL('_headers', dir);
      const own = await readFile(file, 'utf8').catch((e) => {
        if (e.code === 'ENOENT') return '';
        throw e;
      });
      await writeFile(file, securityHeaders(fund) + (own ? `\n# From the client's public/_headers\n${own}` : ''));
    },
  },
});
