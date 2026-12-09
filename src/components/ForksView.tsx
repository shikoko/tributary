import { useCallback, useEffect, useRef, useState } from "react";
import { forkStatus, syncFork, yourForks, type Fork, type Forks, type ForkStatus, type ForkSync } from "../api";
import type { ForkServers } from "../app/useForkSync";
import { barWidth, forkKey, forkSites, listNames, syncable, onForkSyncNews, outcomeText, parentKey, shortCount, synced, type ForkSyncEvery } from "../lib/forks";
import { relativeTime } from "../lib/format";
import { Avatar } from "./Avatar";
import { SiteChip } from "./DetailsSite";
import { CheckIcon, ChevronRightIcon, CloseIcon, ForkIcon, RefreshIcon, WarningIcon } from "./Icons";
import { Loader } from "./Loader";
import { Button } from "./ui/Button";
import { Switch } from "./ui/Switch";

/** How many forks are compared with their originals at once. */
const AT_ONCE = 4;
/** The longest bar, in pixels, for the fork with the most commits. */
const BAR = 40;

/** A fork's comparison with its original: being read, read, or why it couldn't be. */
type Compared = { status: ForkStatus | null; error: string | null };
/** A fork's sync: running, or how it went. */
type Synced = { running: true } | { running: false; sync: ForkSync | null; error: string | null };

interface Props {
  /** The forks that sync by themselves, as "server/owner/name", and changing them. */
  auto: string[];
  setAuto: (auto: string[]) => void;
  /** The servers they're looked for on, besides GitHub. */
  servers: ForkServers;
  /** How often those sync, from Settings. */
  every: ForkSyncEvery;
  /** Sign in to GitHub. */
  onSignIn: () => void;
  openUrl: (url: string) => void;
  onClose: () => void;
}

const seconds = (iso: string | null | undefined) => (iso ? Date.parse(iso) / 1000 : NaN);
/** A count in words, with its thousands apart: 2,195. */
const many = (count: number) => count.toLocaleString("en-US");
/** Whether a sync brought the original's commits in. */
const synced_ = (sync: ForkSync) => synced(sync.outcome);

/**
 * Your forks on GitHub, GitLab, Forgejo servers like Codeberg, and Bitbucket, in place of the
 * history, in one list: how far each is behind the repository it was forked from, the
 * original's new commits, and Sync, for one or all of them. When they're on more than one
 * site, each says which, and buttons above them show one site's alone. GitHub and Forgejo
 * sync a fork on their side; GitLab's and Bitbucket's are synced with git. A fork's Auto
 * switch has it synced by itself.
 */
export function ForksView({ auto, setAuto, servers, every, onSignIn, openUrl, onClose }: Props) {
  const [list, setList] = useState<{ forks: Forks | null; error: string | null } | null>(null);
  const [compared, setCompared] = useState<Record<string, Compared>>({});
  const [syncs, setSyncs] = useState<Record<string, Synced>>({});
  const [open, setOpen] = useState<string | null>(null);
  // The site whose forks alone are shown, or null for all of them.
  const [site, setSite] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  // Sync all running: its button stays pressed until the last fork is done.
  const [syncingAll, setSyncingAll] = useState(false);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
    },
    [],
  );

  const compare = useCallback(async (fork: Fork) => {
    const key = forkKey(fork);
    try {
      const status = await forkStatus(fork);
      if (alive.current) setCompared((all) => ({ ...all, [key]: { status, error: null } }));
    } catch (error) {
      if (alive.current) setCompared((all) => ({ ...all, [key]: { status: null, error: String(error) } }));
    }
  }, []);

  // Your forks, then each one's comparison, a few at a time.
  useEffect(() => {
    let current = true;
    setList(null);
    setCompared({});
    setSyncs({});
    yourForks(servers.gitlab, servers.forgejo)
      .then(async (forks) => {
        if (!current) return;
        setList({ forks, error: null });
        const queue = forks.servers.flatMap((server) => server.forks);
        const worker = async () => {
          for (let fork = queue.shift(); fork && current; fork = queue.shift()) await compare(fork);
        };
        await Promise.all(Array.from({ length: AT_ONCE }, worker));
      })
      .catch((error) => current && setList({ forks: null, error: String(error) }));
    return () => {
      current = false;
    };
  }, [round, compare, servers]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector('[role="menu"], [role="dialog"], [aria-modal="true"]')) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const sync = useCallback(
    async (fork: Fork) => {
      const key = forkKey(fork);
      setSyncs((all) => ({ ...all, [key]: { running: true } }));
      try {
        const result = await syncFork(fork);
        // Still syncing until it's compared again, so its old counts never show as behind.
        if (alive.current && synced(result.outcome)) await compare(fork);
        if (alive.current) setSyncs((all) => ({ ...all, [key]: { running: false, sync: result, error: null } }));
      } catch (error) {
        if (alive.current) setSyncs((all) => ({ ...all, [key]: { running: false, sync: null, error: String(error) } }));
      }
    },
    [compare],
  );

  // The automatic sync, while the screen is open: its forks show as if their Sync was pressed.
  useEffect(
    () =>
      onForkSyncNews((news) => {
        if (!alive.current) return;
        const key = forkKey(news.fork);
        if (news.kind === "compared") setCompared((all) => ({ ...all, [key]: { status: news.status, error: null } }));
        else if (news.kind === "syncing") setSyncs((all) => ({ ...all, [key]: { running: true } }));
        else {
          const done = () => alive.current && setSyncs((all) => ({ ...all, [key]: { running: false, sync: news.sync, error: news.error } }));
          if (news.sync && synced(news.sync.outcome)) void compare(news.fork).then(done);
          else done();
        }
      }),
    [compare],
  );

  const all = list?.forks?.servers.flatMap((server) => server.forks) ?? [];
  const sites = forkSites(all);
  // A site picked before its forks were looked at again, and has none now: all of them.
  const showing = site && sites.includes(site) ? site : null;
  const forks = showing ? all.filter((fork) => fork.site === showing) : all;
  const signedIn = list?.forks?.servers.some((server) => server.signedIn) ?? false;
  // The servers that couldn't say, beside the others' forks.
  const problems = (list?.forks?.servers ?? []).filter((server) => server.error);
  // Behind their originals; and of those, the ones worth syncing: not while one is, nor again
  // after it didn't sync (until the forks are looked at again).
  const behind = forks.filter((fork) => (compared[forkKey(fork)]?.status?.new ?? 0) > 0);
  const toSync = behind.filter((fork) => {
    const sync = syncs[forkKey(fork)];
    if (!syncable(fork, compared[forkKey(fork)]?.status ?? { new: 0, own: 0 })) return false;
    const failed = sync && !sync.running && (sync.error !== null || (sync.sync !== null && !synced(sync.sync.outcome)));
    return !sync?.running && !failed;
  });
  const most = Math.max(1, ...forks.map((fork) => Math.max(compared[forkKey(fork)]?.status?.new ?? 0, compared[forkKey(fork)]?.status?.own ?? 0)));
  const syncingAny = Object.values(syncs).some((entry) => entry.running);
  const syncAll = async () => {
    setSyncingAll(true);
    try {
      for (const fork of toSync) {
        if (!alive.current) return;
        await sync(fork);
      }
    } finally {
      if (alive.current) setSyncingAll(false);
    }
  };
  const setAutoFor = (fork: Fork, on: boolean) => {
    const key = forkKey(fork);
    setAuto(on ? [...auto.filter((name) => name !== key), key] : auto.filter((name) => name !== key));
  };
  const reading = forks.some((fork) => !compared[forkKey(fork)]);

  let body;
  if (!list) {
    body = <Loader size={88} title="Looking for your forks" />;
  } else if (list.error) {
    body = (
      <div className="diff-message">
        <strong>Couldn't list your forks</strong>
        <span>{list.error}</span>
      </div>
    );
  } else if (!signedIn) {
    body = (
      <div className="diff-message">
        <strong>Sign in to see your forks</strong>
        <span>Tributary asks GitHub, GitLab, Codeberg and Bitbucket which of your repositories are forks, and syncs them. Sign in to GitLab, Forgejo servers and Bitbucket in Settings → Accounts.</span>
        <Button kind="primary" onClick={onSignIn}>
          Sign in to GitHub
        </Button>
      </div>
    );
  } else if (all.length === 0 && problems.length === 0) {
    body = <div className="diff-message muted">You have no forks on the sites you're signed in to. When you fork a repository there, it shows here.</div>;
  } else {
    const often = every === "off" ? "Auto is off in Settings → Forks" : `The ones with Auto on sync every ${every} while Tributary is open`;
    const on = listNames(showing ? [showing] : sites);
    body = (
      <>
        <div className="forks-top">
          <p className="forks-summary">
            {forks.length === 1 ? `1 fork of yours on ${on}` : `${forks.length} forks of yours on ${on}`}
            {reading ? " · comparing them with their originals…" : ` · ${behind.length === 0 ? "all up to date" : `${behind.length} behind ${behind.length === 1 ? "its original" : "their originals"}`}`}
            {` · ${often}.`}
          </p>
          <Button kind="primary" disabled={toSync.length === 0 || syncingAny || syncingAll} aria-busy={syncingAll} onClick={() => void syncAll()}>
            <RefreshIcon size={14} className={syncingAll ? "spin" : undefined} />
            <span className="button-label">{syncingAll ? "Syncing…" : toSync.length > 1 ? `Sync ${toSync.length} behind` : "Sync"}</span>
          </Button>
        </div>
        {sites.length > 1 && (
          <div className="forks-sites-row">
            <div className="forks-sites diff-switch" role="group" aria-label="Show the forks on">
            {[null, ...sites].map((each) => (
              <button key={each ?? ""} className={showing === each ? "selected" : undefined} aria-pressed={showing === each} onClick={() => setSite(each)}>
                <span className="button-label">
                  {each ?? "All"} <span className="forks-site-count">{each ? all.filter((fork) => fork.site === each).length : all.length}</span>
                </span>
              </button>
            ))}
            </div>
          </div>
        )}
        {problems.map((server) => (
          <p className="forks-problem forks-server-problem" key={server.server}>
            <WarningIcon size={12} /> Couldn't list your forks on {server.site}: {server.error}
          </p>
        ))}
        <div className="forks-table">
          <div className="forks-row forks-head" aria-hidden="true">
            <span>Fork</span>
            <span className="forks-head-bars">Its own · New</span>
            <span className="forks-updated">Updated</span>
            <span>Auto</span>
            <span />
          </div>
          <div className="forks-list" role="list" aria-label="Your forks">
            {forks.map((fork) => (
              <ForkRow
                key={forkKey(fork)}
                fork={fork}
                compared={compared[forkKey(fork)]}
                synced={syncs[forkKey(fork)]}
                most={most}
                open={open === forkKey(fork)}
                auto={auto.includes(forkKey(fork))}
                onToggle={() => setOpen((shown) => (shown === forkKey(fork) ? null : forkKey(fork)))}
                onAuto={(on) => setAutoFor(fork, on)}
                onSync={() => void sync(fork)}
                openUrl={openUrl}
                siteShown={sites.length > 1}
              />
            ))}
          </div>
        </div>
      </>
    );
  }

  return (
    <section className="diff-view forks-view" aria-label="Your forks">
      <header className="diff-header">
        <div className="diff-title">
          <ForkIcon size={14} />
          <span className="team-title">Your forks</span>
        </div>
        <Button kind="icon" onClick={() => setRound((n) => n + 1)} disabled={!list || syncingAny || syncingAll} title="Look again" aria-label="Look at your forks again">
          <RefreshIcon />
        </Button>
        <Button kind="icon" onClick={onClose} title="Close (Esc)" aria-label="Close your forks">
          <CloseIcon />
        </Button>
      </header>
      <div className="diff-body forks-body">{body}</div>
    </section>
  );
}

interface RowProps {
  fork: Fork;
  compared: Compared | undefined;
  synced: Synced | undefined;
  /** The most commits any fork has new or of its own, for the bars' lengths. */
  most: number;
  open: boolean;
  auto: boolean;
  onToggle: () => void;
  onAuto: (on: boolean) => void;
  onSync: () => void;
  openUrl: (url: string) => void;
  /** Whether your forks are on more than one site, so each says which. */
  siteShown: boolean;
}

/** One fork: its name and original, its branch, its own and new commits, and Sync; opened, the new commits. */
function ForkRow({ fork, compared, synced, most, open, auto, onToggle, onAuto, onSync, openUrl, siteShown }: RowProps) {
  const status = compared?.status ?? null;
  const name = `${fork.owner}/${fork.name}${siteShown ? ` on ${fork.site}` : ""}`;
  const byGit = fork.syncBy === "git";
  const result = synced && !synced.running ? synced : null;
  const clashed = result?.sync?.outcome === "conflict";

  let action;
  if (synced?.running)
    action = (
      <span className="forks-note forks-state">
        <RefreshIcon size={12} className="spin" />
        Syncing…
      </span>
    );
  else if (result?.error || (result?.sync && !synced_(result.sync) && result.sync.outcome !== "upToDate"))
    action = (
      <button
        className="forks-state bad"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`${clashed ? "Clashes" : "Couldn't sync"}: what to do about ${name}`}
        title={open ? undefined : "See what to do"}
      >
        <WarningIcon size={12} />
        <span className="button-label">{clashed ? "Clashes" : "Couldn't sync"}</span>
      </button>
    );
  else if (result?.sync && synced_(result.sync))
    action = (
      <span className="forks-note forks-state good">
        <CheckIcon size={12} />
        Synced
      </span>
    );
  else if (status && status.new > 0 && !syncable(fork, status))
    // Behind, with commits of its own that its site can't merge by itself.
    action = (
      <Button kind="secondary" onClick={onToggle} aria-expanded={open} aria-label={`Merge needed: what to do about ${name}`} title="It has commits of its own: see what to do">
        Merge needed
      </Button>
    );
  else if (status && status.new > 0)
    action = (
      <Button
        kind="secondary"
        onClick={onSync}
        aria-label={`Sync ${name}`}
        title={byGit ? `Tributary fetches ${parentKey(fork)} and pushes its ${fork.parent.branch} to this fork's ${fork.branch}, with git` : `${fork.site} brings the new commits in, on its side`}
      >
        Sync
      </Button>
    );
  else if (status) action = <span className="forks-note">Up to date</span>;
  else action = <span className="forks-note">{compared?.error ? "" : "…"}</span>;

  return (
    <div className={`forks-item${open ? " open" : ""}`} role="listitem" aria-label={name}>
      <div className="forks-row">
        <button className="forks-name" aria-expanded={open} onClick={onToggle} title={open ? "Hide the new commits" : "See the new commits"}>
          <ChevronRightIcon size={12} className="forks-chevron" />
          <span className="forks-names">
            <span className="forks-repo">
              <span className="forks-repo-name">{fork.name}</span>
              {siteShown && <SiteChip site={fork.site} />}
            </span>
            <span className="forks-from" title={`${fork.branch} from ${parentKey(fork)}`}>
              <code className="forks-branch">{fork.branch}</code> from <b>{parentKey(fork)}</b>
            </span>
          </span>
        </button>
        {status ? (
          <span className="forks-bars" role="img" aria-label={`${status.own} of its own, ${status.new} new`} title={`${status.own} of its own, ${status.new} new`}>
            <span className="forks-half own">
              {status.own > 0 && (
                <>
                  <span className="forks-count">{shortCount(status.own)}</span>
                  <span className="forks-bar own" style={{ width: barWidth(status.own, most, BAR) }} />
                </>
              )}
            </span>
            <span className="forks-mid" />
            <span className="forks-half">
              {status.new > 0 && (
                <>
                  <span className="forks-bar new" style={{ width: barWidth(status.new, most, BAR) }} />
                  <span className="forks-count">{shortCount(status.new)}</span>
                </>
              )}
            </span>
          </span>
        ) : (
          <span className="forks-note">{compared?.error ? "Couldn't compare" : "Comparing…"}</span>
        )}
        <span className="forks-note forks-updated">{fork.pushed ? relativeTime(seconds(fork.pushed)) : ""}</span>
        <Switch on={auto} onChange={onAuto} label={`Sync ${name} by itself`} />
        <span className="forks-action">{action}</span>
      </div>
      {open && (
        <div className="forks-detail">
          {compared?.error && <p className="forks-problem">{compared.error}</p>}
          {result?.error && <p className="forks-problem">{result.error}</p>}
          {result?.sync && synced_(result.sync) && <p className="forks-done">{outcomeText(result.sync)}.</p>}
          {result?.sync && (result.sync.outcome === "conflict" || result.sync.outcome === "refused") && (
            <p className="forks-problem">
              {clashed
                ? `${fork.site} couldn't sync it by itself: its own commits change the same lines as the original's. Sync it on ${fork.site}, where you can choose what to do, or merge the original into it in a clone.`
                : result.sync.message}{" "}
              <Button kind="link" onClick={() => openUrl(fork.url)}>
                Open it on {fork.site}
              </Button>
            </p>
          )}
          {status && (
            <>
              <h4 className="forks-detail-title">
                {status.new === 0
                  ? `It has all of ${parentKey(fork)}'s commits on ${fork.parent.branch}.`
                  : `${status.new === 1 ? "1 new commit" : `${many(status.new)} new commits`} from ${parentKey(fork)}${
                      status.own === 0
                        ? ": it has none of its own, so it moves straight on to them."
                        : clashed
                          ? `: it has ${many(status.own)} of its own, which clash with them.`
                          : !syncable(fork, status)
                            ? `: it has ${many(status.own)} of its own, and ${fork.site} can't merge them by itself. Merge ${parentKey(fork)} into it in a clone, then push it.`
                            : `: it has ${many(status.own)} of its own, so syncing adds a merge commit, unless they clash.`
                    }`}
              </h4>
              {status.commits.map((commit) => (
                <div className="forks-commit" key={commit.id}>
                  <Avatar name={commit.author} email={commit.email} size={20} />
                  <span className="forks-commit-summary">{commit.summary}</span>
                  <span className="forks-note">{commit.date ? relativeTime(seconds(commit.date)) : ""}</span>
                </div>
              ))}
              {status.new > status.commits.length && (
                <p className="forks-more">
                  {status.commits.length > 0 && <>and {many(status.new - status.commits.length)} more · </>}
                  <Button kind="link" onClick={() => openUrl(fork.compareUrl)}>
                    See them on {fork.site}
                  </Button>
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
