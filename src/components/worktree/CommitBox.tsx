import { useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { commitDetails, commitTemplate, pushedTo, type Action, type LargeFile, type NameProblem, type RepoSnapshot } from "../../api";
import { OpenRepositoryContext } from "../../app/OpenRepository";
import { branchIssueKey, branchNameFromSummary, fromTemplate, useIssueTracker, withIssueKey } from "../../lib/issues";
import { describeMeta, type MetaWarning } from "../../lib/unityMeta";
import { baseName } from "../../lib/paths";
import { modKey } from "../../lib/platform";
import { ContextMenu, type MenuItem } from "../ContextMenu";
import { BranchIcon, ChevronDownIcon, PencilIcon, WarningIcon } from "../Icons";
import { Button } from "../ui/Button";
import { useAiMessage } from "./AiMessage";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";

export interface CommitDraft {
  summary: string;
  description: string;
  amend: boolean;
  /**
   * While a commit's contents are edited (its id), the message is its, and what was being
   * written before is kept, to come back after.
   */
  editing?: { id: string; before: CommitDraft };
}

export const EMPTY_DRAFT: CommitDraft = { summary: "", description: "", amend: false };

/** Sent when a repository's commit message template changes, so the commit box reads it again. */
export const TEMPLATE_CHANGED = "tributary:commit-template";

interface Props {
  snapshot: RepoSnapshot;
  draft: CommitDraft;
  onDraft: (draft: CommitDraft) => void;
  /** How many files are staged. */
  stagedCount: number;
  /** Big staged files outside Git LFS: committing them asks first. */
  largeStaged: LargeFile[];
  /** Staged new files whose names won't work everywhere: committing them asks first too. */
  namesStaged: NameProblem[];
  /** Staged Unity assets whose .meta is wrong or not staged: committing them asks first too. */
  metasStaged: MetaWarning[];
  busy: boolean;
  /** Runs a git action; resolves to true when it worked. `confirmed`: don't ask first, even on a protected branch. */
  run: (action: Action, options?: { confirmed?: boolean }) => Promise<boolean>;
  /** Help writing the message: recent messages and co-authors. */
  messageTools?: ReactNode;
}

/**
 * The commit message (with the summary's length) and the Commit button. During a merge,
 * cherry-pick or revert, or after a squash merge, it starts from the message git
 * prepared; amending starts from the last commit's.
 *
 * The Commit button says which branch the commit goes to, and its menu can send it to a new
 * branch instead: one made from where you are, named from the summary, which your changes
 * move to before they're committed. On a protected branch, it suggests that.
 *
 * Amending is in that menu too, out of the way of everyday commits: while it's on, a note
 * above the button says so, with a way back, and warns when the commit is already pushed.
 */
export function CommitBox({ snapshot, draft, onDraft, stagedCount, largeStaged, namesStaged, metasStaged, busy, run, messageTools }: Props) {
  const [confirmLarge, setConfirmLarge] = useState(false);
  const worries = largeStaged.length + namesStaged.length + metasStaged.length;
  useEffect(() => {
    if (worries === 0) setConfirmLarge(false);
  }, [worries]);
  const [committing, setCommitting] = useState(false);
  const [lastMessage, setLastMessage] = useState<string | null>(null);

  // Where the commit goes: the branch you're on, or (with a name) a new branch made from here.
  const branch = snapshot.headBranch;
  const repository = useContext(OpenRepositoryContext);
  const protectedHead = repository?.protectedHead ?? null;
  const ai = useAiMessage({ path: snapshot.path, draft, onDraft, stagedCount, openSettings: (section) => repository?.openSettings(section) });
  const [newBranch, setNewBranch] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; above: number } | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  // Not while amending (that changes the last commit, where it is), nor during a merge,
  // cherry-pick or revert, nor before the first commit, with nothing to branch from.
  const canBranch = !draft.amend && !snapshot.operation && snapshot.headCommit !== null;
  useEffect(() => {
    if (!canBranch) setNewBranch(null);
  }, [canBranch]);
  // From the menu, a new branch can be chosen while amending: that makes a new commit after all.
  const canBranchFromMenu = !snapshot.operation && snapshot.headCommit !== null;
  const toNewBranch = () => {
    const summary = draft.amend ? toggleAmend(false) : draft.summary;
    setNewBranch(branchNameFromSummary(summary));
    requestAnimationFrame(() => nameInput.current?.select());
  };
  const target = newBranch === null ? null : newBranch.trim();

  // A commit's contents being edited: this saves it, with its message (filled in by
  // useEditingDraft), and the commits after it are made again.
  const editing = snapshot.operation?.editing ?? null;
  // During a merge, cherry-pick or revert, or after a squash merge, start from the message git prepared.
  const prepared = editing?.message ?? snapshot.operation?.message ?? snapshot.squashMessage ?? null;

  // The remote branch that already has the last commit (null when none does), asked while the
  // menu is open or while amending: amending it means force pushing it. Undefined until known.
  const head = snapshot.headCommit;
  const [pushed, setPushed] = useState<{ id: string; to: string | null } | null>(null);
  const wantPushed = (menu !== null || draft.amend) && head !== null && !editing;
  useEffect(() => {
    if (!wantPushed || !head) return;
    let live = true;
    pushedTo(snapshot.path, head).then(
      (to) => live && setPushed({ id: head, to }),
      () => live && setPushed(null),
    );
    return () => {
      live = false;
    };
    // Asked again when a push or a fetch may have changed the answer.
  }, [wantPushed, snapshot.path, head, snapshot.upstream?.commit, snapshot.lastFetched]);
  const lastPushedTo = pushed !== null && pushed.id === head ? pushed.to : undefined;
  useEffect(() => {
    if (!prepared || draft.summary || draft.description) return;
    const [summary, ...rest] = prepared.split("\n");
    onDraft({ summary, description: rest.join("\n").trim(), amend: false });
    // Only when git prepares a message: what's typed after that is yours.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prepared]);

  // On a branch for a Jira or Linear issue, the summary starts with its key (unless that's turned off).
  const { tracker } = useIssueTracker();
  const issueKey = branchIssueKey(snapshot.headBranch, tracker);
  const [withKey, setWithKey] = useState(true);
  useEffect(() => setWithKey(true), [issueKey]);

  // New messages start from git's commit.template, when there is one: once each time the
  // message is empty (after a commit, say), not again when you've cleared it yourself.
  const [template, setTemplate] = useState<{ summary: string; description: string } | null>(null);
  useEffect(() => {
    let live = true;
    const read = () =>
      commitTemplate(snapshot.path)
        .then((found) => live && setTemplate(found.text ? fromTemplate(found.text) : null))
        .catch(() => live && setTemplate(null));
    read();
    window.addEventListener(TEMPLATE_CHANGED, read);
    return () => {
      live = false;
      window.removeEventListener(TEMPLATE_CHANGED, read);
    };
  }, [snapshot.path]);
  const filled = useRef(false);
  useEffect(() => {
    const empty = !draft.summary && !draft.description;
    if (!template || filled.current || prepared || draft.amend || !empty) return;
    filled.current = true;
    onDraft({ summary: template.summary, description: template.description, amend: false });
  }, [template, prepared, draft, onDraft]);
  // Committing just the template, unchanged, isn't what anyone means (git won't either).
  const untouched = template !== null && draft.summary === template.summary && draft.description === template.description;

  // Amending starts from the last commit's message.
  useEffect(() => {
    if (!draft.amend || draft.summary || !snapshot.headCommit) return;
    let cancelled = false;
    commitDetails(snapshot.path, snapshot.headCommit).then(
      (details) => {
        if (cancelled) return;
        setLastMessage(details.summary);
        onDraft({ ...draft, summary: details.summary, description: details.body });
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
    // Only when amending is turned on or off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft.amend]);

  const canCommit =
    !busy &&
    !committing &&
    draft.summary.trim() !== "" &&
    !untouched &&
    (stagedCount > 0 || draft.amend) &&
    !snapshot.bare &&
    target !== "";
  const summary = withKey && !draft.amend && !editing ? withIssueKey(draft.summary.trim(), issueKey) : draft.summary.trim();
  const commit = async (anyway = false) => {
    if (!canCommit) return;
    // Big files committed outside Git LFS stay in every clone forever, and names that don't
    // work on Windows or macOS break teammates' checkouts: ask first.
    if (worries > 0 && !anyway) {
      setConfirmLarge(true);
      return;
    }
    setConfirmLarge(false);
    setCommitting(true);
    // To a new branch: made where you are, and switched to, taking your changes with you.
    if (target !== null && snapshot.headCommit) {
      const made = await run({ kind: "createBranch", name: target, id: snapshot.headCommit, checkout: true });
      if (!made) {
        setCommitting(false);
        return;
      }
      setNewBranch(null);
    }
    const message = draft.description.trim() ? `${summary}\n\n${draft.description.trim()}` : summary;
    if (editing) {
      // Saved, the message that was being written before comes back (useEditingDraft).
      await run({ kind: "saveEditedCommit", message, branch: snapshot.operation?.branch ?? "", tip: editing.tip });
      setCommitting(false);
      return;
    }
    // Amending a commit no remote has changes nothing anyone else has: no need to ask first,
    // even on a protected branch. Until that's known, it's asked (useActions).
    const done = await run({ kind: "commit", message, amend: draft.amend }, draft.amend && lastPushedTo === null ? { confirmed: true } : undefined);
    setCommitting(false);
    if (done) {
      // The next message starts from the template again.
      filled.current = false;
      onDraft({ summary: "", description: "", amend: false });
    }
  };
  /** Turns amending on or off; returns the summary that's left. */
  const toggleAmend = (amend: boolean): string => {
    // Turning amend off again clears the message it filled in.
    if (!amend && draft.summary === lastMessage) {
      onDraft({ summary: "", description: "", amend });
      return "";
    }
    onDraft({ ...draft, amend });
    return draft.summary;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      commit();
    }
  };

  return (
    <div className="commit-box" data-tour="commit-box">
      {messageTools}
      {ai.offer}
      <div className={`summary-field${ai.button ? " with-ai" : ""}`}>
        {issueKey && !draft.amend && !editing && !draft.summary.toUpperCase().includes(issueKey) && (
          <button
            type="button"
            className={`summary-key${withKey ? " on" : ""}`}
            onClick={() => setWithKey(!withKey)}
            aria-pressed={withKey}
            title={withKey ? t("commitBox.theSummaryStartsWithIssuekeyThis", { issueKey }) : t("commitBox.startTheSummaryWithIssuekey", { issueKey })}
          >
            {issueKey}
          </button>
        )}
        <input
          className="text-input"
          value={draft.summary}
          onChange={(event) => onDraft({ ...draft, summary: event.target.value })}
          onKeyDown={onKeyDown}
          placeholder={ai.writing ? t("commitBox.writingTheMessage") : t("common.commitSummary")}
          aria-label={t("common.commitSummary")}
          spellCheck
        />
        {draft.summary.length > 0 && (
          <span
            className={`summary-count${draft.summary.length > 72 ? " over" : draft.summary.length > 50 ? " long" : ""}`}
            title={t("commitBox.summariesUpTo50Characters72")}
          >
            {draft.summary.length}
          </span>
        )}
        {ai.button}
      </div>
      <textarea
        className="text-input"
        value={draft.description}
        onChange={(event) => onDraft({ ...draft, description: event.target.value })}
        onKeyDown={onKeyDown}
        placeholder={t("commitBox.descriptionOptional")}
        aria-label={t("commitBox.commitDescription")}
        rows={3}
        spellCheck
      />
      {ai.note}
      {confirmLarge && (
        <div className="commit-warning" role="alert">
          <span>
            {largeStaged.length > 0 && (
              <>
                {largeStaged.length === 1
                  ? t("commitBox.nameIsBigAndNotInGitLfs", { name: baseName(largeStaged[0].path) })
                  : t("commitBox.countStagedFilesAreBig", { count: largeStaged.length })}{" "}
              </>
            )}
            {namesStaged.length > 0 && (
              <>
                {namesStaged.length === 1
                  ? t("commitBox.namesNameWontWork", { name: baseName(namesStaged[0].path) })
                  : t("commitBox.countStagedFilesNamesWontWork", { count: namesStaged.length })}{" "}
              </>
            )}
            {metasStaged.length > 0 && (
              <>
                {metasStaged.length === 1 ? `${describeMeta(metasStaged[0])}.` : t("commitBox.metasstagedcountStagedUnityFilesHave", { metasStagedCount: metasStaged.length })}
              </>
            )}
          </span>
          <Button kind="link" onClick={() => setConfirmLarge(false)}>
            {t("common.cancel")}
          </Button>
          <button className="danger-outline-button small" onClick={() => commit(true)}>
            <span className="button-label">{editing ? t("commitBox.saveAnyway") : t("commitBox.commitAnyway")}</span>
          </button>
        </div>
      )}
      {newBranch !== null && (
        <div className="commit-new-branch">
          <span className="commit-new-branch-title">
            <BranchIcon size={13} />
            {branch ? t("commitBox.commitToANewBranchFrom", { branch }) : t("commitBox.commitToANewBranchFrom2")}
          </span>
          <div className="commit-new-branch-row">
            <input
              ref={nameInput}
              className="text-input"
              value={newBranch}
              onChange={(event) => setNewBranch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void commit();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  setNewBranch(null);
                } else onKeyDown(event);
              }}
              placeholder={t("commitBox.branchName")}
              aria-label={t("commitBox.newBranchsName")}
              spellCheck={false}
            />
            <Button kind="link" onClick={() => setNewBranch(null)}>
              {t("common.cancel")}
            </Button>
          </div>
          <span className="commit-new-branch-hint">
            {t("commitBox.valueYourChangesMoveToIt", { value: draft.summary.trim() ? t("commitBox.namedFromYourSummary") : "", value2: branch ? t("commitBox.andBranchStaysAsItIs", { branch }) : "" })}
          </span>
        </div>
      )}
      {protectedHead && protectedHead === branch && newBranch === null && canBranch && (
        <div className="commit-protected">
          <WarningIcon size={12} />
          <span>{t("commitBox.branchIsProtected", { branch })}</span>
          <Button kind="link" onClick={toNewBranch}>
            {t("commitBox.commitToANewBranch")}
          </Button>
        </div>
      )}
      {editing ? (
        <div className="commit-row-controls">
          <Button
            kind="primary"
            className="commit-button save-edited"
            onClick={() => commit()}
            disabled={!canCommit}
            title={
              stagedCount === 0
                ? t("commitBox.stageWhatTheCommitShouldHold")
                : t("commitBox.saveItAsTheCommitValue", { value: editing.later.length > 0 ? t("commitBox.andMakeTheCommitsAfterIt", { commits: t("count.commit", { count: editing.later.length }) }) : "", modKey })
            }
          >
            {committing ? t("commitBox.saving") : t("commitBox.saveCommit")}
          </Button>
        </div>
      ) : (
      <div className="commit-row-controls">
        {draft.amend && <AmendNote pushed={lastPushedTo} onCancel={() => toggleAmend(false)} />}
        <div className="commit-split">
          <Button
            kind="primary"
            className="commit-button"
            onClick={() => commit()}
            disabled={!canCommit}
            title={
              stagedCount === 0 && !draft.amend
                ? t("commitBox.stageTheFilesYouWantTo")
                : untouched
                  ? t("commitBox.fillInTheTemplateFirst")
                  : target === ""
                    ? t("commitBox.nameTheNewBranchFirst")
                    : draft.amend
                      ? t("commitBox.amendTheLastCommitModkeyEnter", { modKey })
                      : t("commitBox.commitValueValue2ModkeyEnter", { value: summary !== draft.summary.trim() ? t("commitBox.asSummary", { summary }) : "", value2: target !== null ? t("commitBox.toANewBranchTarget", { target }) : branch && !draft.amend ? t("commitBox.toBranch", { branch }) : "", modKey })
            }
          >
            <CommitLabel
              key={`${target ?? branch}-${draft.amend}-${committing}`}
              start={
                committing
                  ? t("commitBox.committing")
                  : draft.amend
                    ? t("commitBox.amendCommit")
                    : t("commitBox.commitValue", { value: stagedCount > 0 ? t("count.file", { count: stagedCount }) : "" }).trim()
              }
              branch={committing || draft.amend ? null : target !== null ? target || "a new branch" : branch}
            />
          </Button>
          <Button
            ref={menuButton}
            kind="primary"
            className="commit-more"
            onClick={() => {
              const box = menuButton.current?.getBoundingClientRect();
              if (box) setMenu({ x: box.right - 260, y: box.bottom + 2, above: box.top - 2 });
            }}
            disabled={busy || committing || snapshot.bare}
            title={t("commitBox.whereToCommit")}
            aria-label={t("commitBox.whereToCommit")}
            aria-haspopup="menu"
          >
            <ChevronDownIcon size={14} />
          </Button>
        </div>
      </div>
      )}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          above={menu.above}
          onClose={() => setMenu(null)}
          items={commitChoices(
            { branch, newBranch: newBranch !== null, amend: draft.amend, canBranch: canBranchFromMenu, canAmend: head !== null, pushed: lastPushedTo },
            {
              here: () => {
                setNewBranch(null);
                if (draft.amend) toggleAmend(false);
              },
              newBranch: toNewBranch,
              amend: () => toggleAmend(true),
            },
          )}
        />
      )}
    </div>
  );
}

/**
 * The Commit button's menu: where the commit goes (the branch you're on, or a new branch),
 * or into the last commit instead. `pushed`: the remote branch that already has the last
 * commit, when one does.
 */
export function commitChoices(
  state: { branch: string | null; newBranch: boolean; amend: boolean; canBranch: boolean; canAmend: boolean; pushed?: string | null },
  on: { here: () => void; newBranch: () => void; amend: () => void },
): MenuItem[] {
  const { branch, pushed } = state;
  return [
    {
      label: branch ? t("commitBox.commitToBranch", { branch }) : t("commitBox.commitHereWithoutABranch"),
      detail: branch ? t("commitBox.theBranchYoureOn") : undefined,
      checked: !state.newBranch && !state.amend,
      onSelect: on.here,
    },
    {
      label: t("commitBox.commitToANewBranch2"),
      detail: branch ? t("commitBox.yourChangesMoveToItBranch", { branch }) : t("commitBox.yourChangesMoveToIt"),
      checked: state.newBranch && !state.amend,
      disabled: !state.canBranch,
      onSelect: on.newBranch,
    },
    {
      label: t("commitBox.amendTheLastCommit"),
      detail: pushed ? <span className="bad">{t("commitBox.alreadyPushedToRemote", { remote: pushed })}</span> : t("commitBox.addTheseChangesToTheLastCommit"),
      checked: state.amend,
      disabled: !state.canAmend,
      separated: true,
      onSelect: on.amend,
    },
  ];
}

/**
 * Above the Commit button while amending: says so, with Cancel to make a new commit instead,
 * and warns when the commit is already on a remote (`pushed`), as it then needs a force push.
 */
export function AmendNote({ pushed, onCancel }: { pushed: string | null | undefined; onCancel: () => void }) {
  return (
    <div className={`commit-amend${pushed ? " pushed" : ""}`} role="status">
      <span className="commit-amend-title">
        {pushed ? <WarningIcon size={13} /> : <PencilIcon size={13} />}
        <span className="commit-amend-words">{t("commitBox.amendingTheLastCommit")}</span>
        <Button kind="link" onClick={onCancel} title={t("commitBox.makeANewCommitInstead")}>
          {t("common.cancel")}
        </Button>
      </span>
      <span className="commit-amend-hint">{pushed ? t("commitBox.itsAlreadyPushedToRemote", { remote: pushed }) : t("commitBox.yourStagedChangesGoIntoIt")}</span>
    </div>
  );
}

/**
 * The Commit button's words, with the branch the commit goes to. When there isn't room for
 * all of its name, the folders go first, as on the history's labels: "…/welcome-tour", not
 * "feature/welc…". The button's tooltip has the whole name.
 */
export function CommitLabel({ start, branch }: { start: string; branch: string | null }) {
  const element = useRef<HTMLSpanElement>(null);
  const [short, setShort] = useState(false);
  const [measured, setMeasured] = useState(0);
  // Shown in full, does it fit? Checked before it's painted.
  useLayoutEffect(() => {
    const span = element.current;
    if (span && !short && span.scrollWidth > span.clientWidth + 1) setShort(true);
  }, [short, measured]);
  // The panel resized: try the whole name again.
  useEffect(() => {
    const box = element.current?.closest(".commit-box");
    if (!box) return;
    let width = box.clientWidth;
    const observer = new ResizeObserver(() => {
      if (box.clientWidth === width) return;
      width = box.clientWidth;
      setShort(false);
      setMeasured((count) => count + 1);
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const slash = branch?.lastIndexOf("/") ?? -1;
  return (
    <span ref={element} className="button-label">
      {start}
      {branch && (
        <>
          {tx("commitBox.toPart", { part: <span className="commit-branch">
            {short && slash > 0 && slash < branch.length - 1 ? (
              <>
                <span className="commit-branch-folder">…/</span>
                {branch.slice(slash + 1)}
              </>
            ) : (
              branch
            )}
          </span> })}
        </>
      )}
    </span>
  );
}
