// Settings & team: who holds which role, the payout wallets, ownership,
// pausing, and the project's fixed terms. Wallet and ownership changes are
// two-step: proposed, then accepted by the wallet taking over.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { isAddress, zeroAddress, type Address } from 'viem';
import { usePublicClient } from 'wagmi';
import { projectAbi } from '../abi';
import { formatDuration, formatRate } from '../format';
import { OWNER_ROLE_ID, ROLES, ROLE_ID, ROLE_LABEL, type Role } from '../roles';
import { ixProblem, useIxProject } from './ix';
import { yearly } from './Overview';
import { DO, H, ROLE_HELP } from './help';
import { ActionButton, Addr, Badge, Callout, Card, ConfirmButton, Field, Kv, Kvs, notAWallet } from './ui';
import { useV } from './view';

const CARDS = ['OWNER_ROLE', ...ROLES] as const;
const CARD_LABEL = (r: (typeof CARDS)[number]) => (r === 'OWNER_ROLE' ? 'Owner' : ROLE_LABEL[r]);

export function Settings() {
  return (
    <div className="mg-stack">
      <Team />
      <div className="mg-grid-2">
        <Wallets />
        <Ownership />
      </div>
      <div className="mg-grid-2">
        <Pause />
        <Terms />
      </div>
    </div>
  );
}

function Team() {
  const v = useV();
  const client = usePublicClient();
  const ix = useIxProject(v.listing.project);
  const [role, setRole] = useState<Role>('MANAGER_ROLE');
  const [who, setWho] = useState('');
  const members = ix.data?.members ?? [];
  const me = v.account?.toLowerCase();
  return (
    <Card title="Team" help={H.team} subtitle="Who can do what on this project. Roles are per project; nothing is shared between projects.">
      {ix.error ? (
        <>
          <Callout tone="info">{ixProblem(ix.error, 'The lists of role holders')} Check a wallet below instead.</Callout>
          <CheckWallet />
        </>
      ) : (
        <div className="mg-grid-3">
          {CARDS.map((r) => {
            const holders = r === 'OWNER_ROLE' ? [{ account: v.ledger.wallets.owner.toLowerCase() as Address }] : members.filter((m) => m.role === r);
            return (
              <div key={r} className="mg-subpanel">
                <div className="mg-role-head">
                  <h3>{CARD_LABEL(r)}</h3>
                  <Badge tip={`${holders.length} wallet${holders.length === 1 ? '' : 's'} hold${holders.length === 1 ? 's' : ''} this role.`}>{holders.length}</Badge>
                </div>
                <p className="mg-muted mg-small-text">{ROLE_HELP[r]}</p>
                <ul className="mg-rows">
                  {holders.map((m) => (
                    <li key={m.account}>
                      <Addr a={m.account} />
                      {m.account.toLowerCase() === me && <Badge tone="brand">you</Badge>}
                      <span className="mg-spacer" />
                      {r !== 'OWNER_ROLE' && <RoleAction role={r} account={m.account} />}
                    </li>
                  ))}
                  {!holders.length && <li className="mg-muted">{ix.data ? 'Nobody' : '…'}</li>}
                </ul>
              </div>
            );
          })}
        </div>
      )}
      <div className="mg-subpanel mg-gap-top">
        <h3>Add a team member</h3>
        <div className="mg-inline mg-inline-3">
          <Field label="Role">
            {(id) => (
              <select id={id} className="mg-input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Wallet" error={who.trim() && !isAddress(who.trim()) ? "That isn't a wallet address." : undefined}>
            {(id, d) => <input id={id} aria-describedby={d} className="mg-input mg-mono" placeholder="0x…" value={who} onChange={(e) => setWho(e.target.value)} autoComplete="off" spellCheck={false} />}
          </Field>
          <ActionButton
            title={`Give the ${ROLE_LABEL[role]} role`}
            tip={`${DO.grant} ${ROLE_HELP[role]}`}
            need="OWNER"
            disabled={!isAddress(who.trim())}
            reason="Enter a wallet address."
            run={async (ctx) => {
              // The contract accepts a role the wallet already has and changes nothing: don't spend a transaction on it.
              const held = await client!.readContract({ address: v.listing.project, abi: projectAbi, functionName: 'hasRole', args: [ROLE_ID[role], who.trim() as Address] });
              if (held) throw new Error(`That wallet already has the ${ROLE_LABEL[role]} role. Nothing was sent.`);
              await ctx.send(`Give the ${ROLE_LABEL[role]} role`, { functionName: 'grantRole', args: [ROLE_ID[role], who.trim() as Address] });
              ctx.done(`${ROLE_LABEL[role]} role given.`);
            }}
            onDone={() => setWho('')}
          >
            Grant
          </ActionButton>
        </div>
      </div>
    </Card>
  );
}

/** Without the indexer: which roles one wallet holds, read from the chain. */
function CheckWallet() {
  const v = useV();
  const client = usePublicClient();
  const [text, setText] = useState('');
  const wallet = isAddress(text.trim()) ? (text.trim() as Address) : null;
  const q = useQuery({
    queryKey: ['fund-roles-of', v.listing.project, wallet],
    enabled: Boolean(client && wallet),
    queryFn: () =>
      client!.multicall({
        allowFailure: false,
        contracts: [OWNER_ROLE_ID, ...ROLES.map((r) => ROLE_ID[r])].map((id) => ({ address: v.listing.project, abi: projectAbi, functionName: 'hasRole', args: [id, wallet!] }) as const),
      }),
  });
  const held = q.data ? CARDS.filter((_, i) => q.data[i]) : [];
  return (
    <div className="mg-subpanel">
      <Field label="Check a wallet" help={H.checkWallet} error={text.trim() && !wallet ? "That isn't a wallet address." : undefined}>
        {(id, d) => <input id={id} aria-describedby={d} className="mg-input mg-mono" placeholder="0x…" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false} />}
      </Field>
      {q.data &&
        (held.length ? (
          <ul className="mg-rows">
            {held.map((r) => (
              <li key={r}>
                <span>{CARD_LABEL(r)}</span>
                <span className="mg-spacer" />
                {r !== 'OWNER_ROLE' && <RoleAction role={r} account={wallet!} />}
              </li>
            ))}
          </ul>
        ) : (
          <p>No roles on this project.</p>
        ))}
    </div>
  );
}

/** Leave (your own wallet) or Remove (the owner, anyone else's) for one role holder. */
function RoleAction({ role, account }: { role: Role; account: Address }) {
  const v = useV();
  const label = ROLE_LABEL[role];
  if (account.toLowerCase() === v.account?.toLowerCase())
    return (
      <ConfirmButton
        small
        label="Leave"
        tip={DO.leave}
        title={`Give up the ${label} role`}
        confirm="Give it up"
        need={null}
        danger
        body={<p>Your wallet loses the {label} role on this project. Only the owner can give it back.</p>}
        run={async (ctx) => {
          await ctx.send(`Give up the ${label} role`, { functionName: 'renounceRole', args: [ROLE_ID[role]] });
          ctx.done('Role given up.');
        }}
      />
    );
  if (!v.can('OWNER')) return null;
  return (
    <ConfirmButton
      small
      label="Remove"
      tip={DO.revoke}
      title={`Remove the ${label} role`}
      confirm="Remove role"
      need="OWNER"
      danger
      body={
        <p>
          <strong className="mg-mono">{account}</strong> loses the {label} role on this project. You can give it back later.
        </p>
      }
      run={async (ctx) => {
        await ctx.send(`Remove the ${label} role`, { functionName: 'revokeRole', args: [ROLE_ID[role], account] });
        ctx.done('Role removed.');
      }}
    />
  );
}

function WalletRow({ label, help, current, pending, propose, accept }: { label: string; help: string; current: Address; pending: Address | null; propose: 'proposeCompanyWallet' | 'proposeMgmtFeeWallet'; accept: 'acceptCompanyWallet' | 'acceptMgmtFeeWallet' }) {
  const v = useV();
  const [next, setNext] = useState('');
  const mine = v.account?.toLowerCase() === current.toLowerCase();
  const nextOff = notAWallet(v, next);
  return (
    <div className="mg-wallet-row">
      <div className="mg-line">
        <span>
          <strong>{label}</strong>
          <small>{help}</small>
        </span>
        <Addr a={current} />
      </div>
      {pending && (
        <Callout
          tone="info"
          title="Change waiting"
          action={
            mine ? (
              <ActionButton
                small
                title={`Accept the ${label.toLowerCase()} change`}
                tip={DO.acceptWallet}
                run={async (ctx) => {
                  await ctx.send(`Accept the ${label.toLowerCase()}`, { functionName: accept });
                  ctx.done(`${label} changed.`);
                }}
              >
                Accept
              </ActionButton>
            ) : undefined
          }
        >
          Moving to <Addr a={pending} />. The current wallet has to accept{mine ? ', and that’s you.' : '.'}
        </Callout>
      )}
      <div className="mg-inline">
        <Field label={`Propose a new ${label.toLowerCase()}`} error={nextOff ?? (next.trim() && !isAddress(next.trim()) ? "That isn't a wallet address." : undefined)}>
          {(id, d) => <input id={id} aria-describedby={d} className="mg-input mg-mono" placeholder="0x…" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="off" spellCheck={false} />}
        </Field>
        <ActionButton
          quiet
          title={`Propose a ${label.toLowerCase()}`}
          tip={DO.propose}
          need="ADMIN_ROLE"
          disabled={!isAddress(next.trim()) || Boolean(nextOff)}
          reason={nextOff ?? 'Enter a wallet address.'}
          run={async (ctx) => {
            await ctx.send(`Propose a ${label.toLowerCase()}`, { functionName: propose, args: [next.trim() as Address] });
            ctx.done('Proposed. The current wallet has to accept it.');
          }}
          onDone={() => setNext('')}
        >
          Propose
        </ActionButton>
      </div>
    </div>
  );
}

function Wallets() {
  const v = useV();
  const w = v.ledger.wallets;
  return (
    <Card title="Payout wallets" help={H.wallets} subtitle="Changes take two steps: an admin proposes, and the current wallet accepts.">
      <WalletRow label="Company wallet" help="Receives development fund withdrawals." current={w.companyWallet} pending={w.pendingCompanyWallet} propose="proposeCompanyWallet" accept="acceptCompanyWallet" />
      <WalletRow label="Management fee wallet" help="Receives management fees every cycle." current={w.mgmtFeeWallet} pending={w.pendingMgmtFeeWallet} propose="proposeMgmtFeeWallet" accept="acceptMgmtFeeWallet" />
    </Card>
  );
}

function Ownership() {
  const v = useV();
  const w = v.ledger.wallets;
  const [to, setTo] = useState('');
  const pendingMe = !!w.pendingOwner && v.account?.toLowerCase() === w.pendingOwner.toLowerCase();
  const ok = isAddress(to.trim());
  // The site only shows projects its trusted owners own: an owner outside that list takes the project, and investors' positions, off the site.
  const hidden = "this project stops showing on this site, and its investors can't see their positions here";
  const strange = ok && !v.trustsOwner(to.trim());
  const pendingStrange = !!w.pendingOwner && !v.trustsOwner(w.pendingOwner);
  return (
    <Card title="Ownership" help={H.ownership} subtitle="The owner gives roles. Accepting ownership removes every role the previous owner held.">
      <Kvs>
        <Kv k="Owner" v={<Addr a={w.owner} />} />
        {w.pendingOwner && <Kv k="Offered to" v={<Addr a={w.pendingOwner} />} />}
      </Kvs>
      {w.pendingOwner && (
        <ConfirmButton
          small
          label="Cancel the offer"
          tip={DO.cancelOffer}
          title="Cancel the ownership offer"
          confirm="Cancel the offer"
          need="OWNER"
          body={
            <p>
              <strong className="mg-mono">{w.pendingOwner}</strong> can no longer accept ownership. You stay the owner.
            </p>
          }
          run={async (ctx) => {
            // The contract withdraws a pending offer when ownership is offered to no one.
            await ctx.send('Cancel the ownership offer', { functionName: 'transferOwnership', args: [zeroAddress] });
            ctx.done('Offer withdrawn.');
          }}
        />
      )}
      {pendingMe && (
        <ActionButton
          title="Accept ownership"
          tip={DO.acceptOwnership}
          confirm={
            pendingStrange
              ? {
                  label: 'Accept anyway',
                  body: (
                    <p>
                      Your wallet isn't one of this site's trusted owners. If you accept now, {hidden}. Ask the site manager to add it first.
                    </p>
                  ),
                }
              : undefined
          }
          run={async (ctx) => {
            await ctx.send('Accept ownership', { functionName: 'acceptOwnership' });
            ctx.done('You are now the owner.');
          }}
        >
          Accept ownership
        </ActionButton>
      )}
      {pendingStrange ? (
        <Callout tone="warn" title="The wallet this is offered to isn't one of this site's trusted owners">
          If it accepts now, {hidden}. Have the site manager add it to the site's trusted owners first, or cancel the offer.
        </Callout>
      ) : (
        <Callout tone="info">Before the new owner accepts, the site manager has to add their wallet to the site's trusted owners, or {hidden}.</Callout>
      )}
      <div className="mg-inline">
        <Field label="New owner" error={to.trim() && !ok ? "That isn't a wallet address." : undefined}>
          {(id, d) => <input id={id} aria-describedby={d} className="mg-input mg-mono" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value)} autoComplete="off" spellCheck={false} />}
        </Field>
        <ConfirmButton
          label="Transfer"
          tip={DO.transfer}
          reason="Enter a wallet address."
          title="Transfer ownership"
          confirm="Offer ownership"
          need="OWNER"
          disabled={!ok}
          body={
            <>
              <p>
                Ownership is offered to <strong className="mg-mono">{to.trim()}</strong>. Nothing changes until that wallet accepts.
              </p>
              <p>When it accepts, your wallet loses the owner role and every other role it holds on this project.</p>
              {strange && (
                <Callout tone="warn" title="That wallet isn't one of this site's trusted owners">
                  If it accepts before the site manager adds it, {hidden}.
                </Callout>
              )}
            </>
          }
          run={async (ctx) => {
            await ctx.send('Transfer ownership', { functionName: 'transferOwnership', args: [to.trim() as Address] });
            ctx.done('Ownership offered.');
          }}
        />
      </div>
    </Card>
  );
}

function Pause() {
  const v = useV();
  return (
    <Card title="Pause" help={H.pause} subtitle="Pausing stops new deposits and development withdrawals only. Investor interest, collections and repayments keep running.">
      <div className="mg-row-wrap">
        {v.s.paused ? <Badge tone="warn">Paused</Badge> : <Badge tone="ok">Running</Badge>}
        <span className="mg-spacer" />
        {v.s.paused ? (
          <ActionButton
            title="Resume the project"
            tip={DO.resume}
            need="ADMIN_ROLE"
            confirm={{
              label: 'Resume',
              body: <p>{v.s.killed ? 'Development fund withdrawals open again. Deposits stay stopped until you resume them on the Raise page.' : 'Deposits and development fund withdrawals open again.'}</p>,
            }}
            run={async (ctx) => {
              await ctx.send('Resume the project', { functionName: 'unpause' });
              ctx.done('Resumed.');
            }}
          >
            Resume
          </ActionButton>
        ) : (
          <ConfirmButton
            label="Pause"
            tip={DO.pause}
            title="Pause the project"
            confirm="Pause"
            need="ADMIN_ROLE"
            body={<p>Deposits and development fund withdrawals stop until you resume. Investor payments carry on.</p>}
            run={async (ctx) => {
              await ctx.send('Pause the project', { functionName: 'pause' });
              ctx.done('Paused.');
            }}
          />
        )}
      </div>
    </Card>
  );
}

function Terms() {
  const v = useV();
  const c = v.config;
  const us = yearly(v, c.usInterestRate);
  const intl = yearly(v, c.globalInterestRate);
  return (
    <Card title="Project terms" help={H.projectTerms} subtitle="Fixed when the project was created.">
      <Kvs>
        <Kv k="Valuation" v={v.amount(c.valuation, 0)} />
        <Kv k="Raise cap" v={v.amount(c.raiseCap, 0)} />
        {v.twoClasses ? (
          <Kv k="Interest, US / International" v={`${formatRate(c.usInterestRate)} / ${formatRate(c.globalInterestRate)} per cycle`} hint={us && intl ? `${us} / ${intl}` : undefined} />
        ) : (
          <Kv k="Interest" v={`${formatRate(c.usInterestRate)} per cycle`} hint={us ?? undefined} />
        )}
        <Kv k="Management fee" v={`${formatRate(c.mgmtRate)} per cycle`} />
        <Kv k="Cycle" v={formatDuration(v.cycle)} />
        <Kv k="Term / renewal" v={`${formatDuration(c.term)} / ${formatDuration(c.renewalTerm)}`} />
        <Kv k="Renewal fee" v={formatRate(c.renewalFeeRate)} />
        <Kv k="Minimum investment" v={v.amount(c.minDeposit, 0)} />
        <Kv k="Most a recorded deposit can be credited over what was received" v={`${Number(c.maxCreditPremiumBps) / 100}%`} />
        <Kv k="Pool lock (principal / LEMX)" v={`${formatDuration(c.principalLockDuration)} / ${formatDuration(c.compoundLockDuration)}`} />
        <Kv k="LEMX purchase slippage" v={`${Number(c.compoundSlippageBps) / 100}%`} />
      </Kvs>
    </Card>
  );
}
