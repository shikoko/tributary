import { useState } from "react";
import {
  commentOnRequest,
  mergeRequest,
  reviewRequest,
  type MergeMethod,
  type RequestComment,
  type RequestConversation,
  type RequestDetails,
  type ReviewVerdict,
} from "../api";
import { relativeTime } from "../lib/format";
import { forgeSite, requestNoun, requestNumber } from "../lib/pullRequests";
import { noteMergedHere } from "../lib/requestNews";
import { Avatar } from "./Avatar";
import { Markdown } from "./Markdown";
import { Dialog } from "./Dialog";
import { MarkdownField } from "./MarkdownField";
import { Button } from "./ui/Button";
import { Field } from "./ui/Field";
import { Chip } from "./ui/Chip";

const METHODS: Record<MergeMethod, { label: string; hint: string }> = {
  merge: { label: "Merge", hint: "Its commits as they are, joined by a merge commit." },
  squash: { label: "Squash and merge", hint: "All its commits as one." },
  rebase: { label: "Rebase and merge", hint: "Its commits replayed on top, one by one, without a merge commit." },
  // Bitbucket's own.
  fastForward: { label: "Fast-forward", hint: "Its commits as they are, without a merge commit: only when nothing new is in the branch it goes into." },
  squashFastForward: { label: "Squash, fast-forward", hint: "All its commits as one, without a merge commit: only when nothing new is in the branch it goes into." },
  rebaseMerge: { label: "Rebase, merge", hint: "Its commits replayed on top, then joined by a merge commit." },
};

/** The methods that make no commit of their own, so take no summary. */
const noCommit = (method: MergeMethod) => method === "rebase" || method === "fastForward";

/** A review's verdict, as a tag beside its author's name. */
const VERDICTS: Record<NonNullable<RequestComment["review"]>, string> = {
  approved: "Approved",
  changesRequested: "Asked for changes",
  commented: "Reviewed",
  requested: "Asked to review",
};

/** Merge a request on its site: how, the commit's message, and whether to delete its branch. */
export function MergeRequestDialog({
  repoPath,
  details,
  methods,
  onCancel,
  onDone,
}: {
  repoPath: string;
  details: RequestDetails;
  methods: MergeMethod[];
  onCancel: () => void;
  onDone: (message: string) => void;
}) {
  const [method, setMethod] = useState<MergeMethod>(methods[0] ?? "merge");
  const noun = requestNoun(details.forge);
  const number = requestNumber(details);
  // GitLab and Forgejo summaries start as the site's own (left empty); GitHub's as the title and number.
  const [title, setTitle] = useState(details.forge === "github" ? `${details.title} (${number})` : "");
  const [message, setMessage] = useState("");
  const [deleteBranch, setDeleteBranch] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const warning =
    details.mergeable === "conflicts"
      ? `It conflicts with ${details.base}: the site will refuse to merge it until that's resolved.`
      : details.mergeable === "blocked"
        ? "Something the site requires is missing (approvals, passing checks…): it may refuse to merge it."
        : details.mergeable === "behind"
          ? `It's behind ${details.base}: the site may want it brought up to date first.`
          : null;
  const merge = async () => {
    setRunning(true);
    setError(null);
    try {
      const done = await mergeRequest(repoPath, details.number, { method, title: noCommit(method) ? "" : title, message: noCommit(method) ? "" : message, deleteBranch });
      // Merged here: not news later.
      noteMergedHere(repoPath, details.number);
      onDone(done);
    } catch (e) {
      setError(String(e));
      setRunning(false);
    }
  };
  return (
    <Dialog
      title={`Merge ${noun} ${number}?`}
      error={error}
      busy={running}
      onCancel={onCancel}
      buttons={
        <>
          <Button kind="secondary" onClick={onCancel} disabled={running}>
            Cancel
          </Button>
          <Button kind="primary" size="large" onClick={merge} disabled={running}>
            {running ? "Merging…" : METHODS[method].label}
          </Button>
        </>
      }
    >
      <p>
        <strong>{details.branch}</strong> goes into <strong>{details.base}</strong> on {forgeSite(details.forge, details.url)}. Pull afterwards to get it here.
      </p>
      {warning && <p className="dialog-note-line warning">{warning}</p>}
      {methods.length > 1 && (
        <div className="merge-methods" role="radiogroup" aria-label="How to merge it">
          {methods.map((each) => (
            <label key={each} className={`merge-method${method === each ? " selected" : ""}`}>
              <input type="radio" name="merge-method" checked={method === each} onChange={() => setMethod(each)} />
              <span className="merge-method-label">{METHODS[each].label}</span>
              <span className="merge-method-hint">{METHODS[each].hint}</span>
            </label>
          ))}
        </div>
      )}
      {!noCommit(method) && (
        <>
          <Field label={method === "squash" || method === "squashFastForward" ? "Commit summary" : "Merge commit summary"}>
            <input className="text-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="The site's usual one" spellCheck />
          </Field>
          <Field label="Description">
            <textarea className="text-input request-body short" rows={3} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Optional" />
          </Field>
        </>
      )}
      <label className="checkbox">
        <input type="checkbox" checked={deleteBranch} onChange={(event) => setDeleteBranch(event.target.checked)} />
        Delete {details.branch} on the site afterwards
      </label>
    </Dialog>
  );
}

/** Approve, ask for changes, or comment, as a review. */
export function ReviewBox({
  repoPath,
  details,
  conversation,
  onDone,
  onCancel,
}: {
  repoPath: string;
  details: RequestDetails;
  conversation: RequestConversation;
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [body, setBody] = useState("");
  const [running, setRunning] = useState<ReviewVerdict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const yours = conversation.you !== null && conversation.you.toLowerCase() === details.author.toLowerCase();
  const send = async (verdict: ReviewVerdict) => {
    setRunning(verdict);
    setError(null);
    try {
      onDone(await reviewRequest(repoPath, details.number, verdict, body));
    } catch (e) {
      setError(String(e));
      setRunning(null);
    }
  };
  return (
    <div className="review-box">
      <MarkdownField
        className="request-body"
        rows={4}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder={yours ? "A note on your own changes" : "What you think of it; optional to approve"}
        autoFocus
        aria-label="Your review"
      />
      {error && <p className="review-error">{error}</p>}
      <div className="review-buttons">
        <Button kind="link" onClick={onCancel} disabled={running !== null}>
          Cancel
        </Button>
        <span className="spacer" />
        <Button kind="outline" onClick={() => send("comment")} disabled={running !== null || !body.trim()}>
          <span className="button-label">{running === "comment" ? "Sending…" : "Comment"}</span>
        </Button>
        {!yours && conversation.canRequestChanges && (
          <Button kind="outline" className="review-changes" onClick={() => send("requestChanges")} disabled={running !== null || !body.trim()} title="Say what should change first">
            <span className="button-label">{running === "requestChanges" ? "Sending…" : "Ask for changes"}</span>
          </Button>
        )}
        {!yours && (
          <Button kind="primary" onClick={() => send("approve")} disabled={running !== null}>
            {running === "approve" ? "Approving…" : "Approve"}
          </Button>
        )}
      </div>
    </div>
  );
}

/** A request's comments, reviews and comments on lines, with replies and a box to comment. */
export function ConversationList({
  repoPath,
  details,
  conversation,
  openUrl,
  onDone,
}: {
  repoPath: string;
  details: RequestDetails;
  conversation: RequestConversation;
  openUrl: (url: string) => void;
  onDone: (message: string) => void;
}) {
  const [replying, setReplying] = useState<string | null>(null);
  return (
    <>
      {conversation.comments.length === 0 ? (
        <p className="muted request-empty">No comments yet.</p>
      ) : (
        <ol className="request-conversation">
          {conversation.comments.map((comment, index) => {
            const next = conversation.comments[index + 1];
            // The reply box goes after a thread's last comment.
            const lastInThread = comment.thread !== null && (!next || next.thread !== comment.thread || !next.reply);
            return (
              <li key={comment.id} className={`request-comment${comment.reply ? " reply" : ""}${comment.review ? ` review ${comment.review}` : ""}`}>
                <CommentBody comment={comment} openUrl={openUrl} />
                {lastInThread &&
                  conversation.you &&
                  (replying === comment.thread ? (
                    <CommentBox
                      repoPath={repoPath}
                      number={details.number}
                      thread={comment.thread}
                      placeholder="Your reply"
                      onDone={(message) => {
                        setReplying(null);
                        onDone(message);
                      }}
                      onCancel={() => setReplying(null)}
                    />
                  ) : (
                    <Button kind="link" className="request-reply" onClick={() => setReplying(comment.thread)}>
                      Reply
                    </Button>
                  ))}
              </li>
            );
          })}
        </ol>
      )}
      {conversation.you && (
        <CommentBox repoPath={repoPath} number={details.number} thread={null} placeholder="Add a comment" onDone={onDone} />
      )}
    </>
  );
}

/**
 * A comment: who wrote it and when, a review's verdict, and what it says. A comment on a
 * line says which, with the lines it's about, unless it's shown `atLine`, under that line.
 */
export function CommentBody({ comment, openUrl, atLine = false }: { comment: RequestComment; openUrl: (url: string) => void; atLine?: boolean }) {
  const when = Date.parse(comment.created) / 1000;
  return (
    <div className="request-comment-body">
      <div className="request-comment-head">
        <span className="request-comment-avatar">
          <Avatar name={comment.author} email="" size={comment.reply ? 22 : 28} />
        </span>
        <strong className="chip-text">{comment.author}</strong>
        {comment.review && (
          <Chip className={`request-review ${comment.review}`}>{VERDICTS[comment.review]}</Chip>
        )}
        {comment.path && !comment.reply && !atLine && (
          <span className="request-comment-where mono" title={comment.path}>
            <span className="chip-text">
              {comment.path.split("/").pop()}
              {comment.line !== null && `:${comment.line}`}
            </span>
          </span>
        )}
        {Number.isFinite(when) && <span className="request-comment-when chip-text">{relativeTime(when)}</span>}
      </div>
      {comment.hunk && !comment.reply && !atLine && (
        <pre className="request-hunk">
          {comment.hunk.split("\n").map((line, index) => (
            <span key={index} className={line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : undefined}>
              {line}
              {"\n"}
            </span>
          ))}
        </pre>
      )}
      {comment.body.trim() && <Markdown className="request-comment-text" text={comment.body.trim()} openUrl={openUrl} />}
    </div>
  );
}

/** Writing a comment, or a reply in a thread, and sending it. */
export function CommentBox({
  repoPath,
  number,
  thread,
  placeholder,
  onDone,
  onCancel,
}: {
  repoPath: string;
  number: number;
  thread: string | null;
  placeholder: string;
  onDone: (message: string) => void;
  onCancel?: () => void;
}) {
  const [body, setBody] = useState("");
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setRunning(true);
    setError(null);
    try {
      const message = await commentOnRequest(repoPath, number, body, thread);
      setBody("");
      setRunning(false);
      onDone(message);
    } catch (e) {
      setError(String(e));
      setRunning(false);
    }
  };
  return (
    <div className="comment-box">
      <MarkdownField
        className="request-body"
        rows={thread ? 2 : 3}
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && body.trim()) {
            event.preventDefault();
            void send();
          }
        }}
        placeholder={placeholder}
        autoFocus={thread !== null}
        aria-label={thread ? "Your reply" : "Your comment"}
      />
      {error && <p className="review-error">{error}</p>}
      <div className="review-buttons">
        {onCancel && (
          <Button kind="link" onClick={onCancel} disabled={running}>
            Cancel
          </Button>
        )}
        <span className="spacer" />
        <Button kind="primary" onClick={send} disabled={running || !body.trim()}>
          {running ? "Sending…" : thread ? "Reply" : "Comment"}
        </Button>
      </div>
    </div>
  );
}
