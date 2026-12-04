import type { EditingCommit } from "../../api";
import { relativeTime, shortId } from "../../lib/format";
import { PencilIcon } from "../Icons";

/**
 * The commit whose contents are being edited, at the top of the panel: which one it is, and
 * what saving it does.
 */
export function EditingCard({ editing }: { editing: EditingCommit }) {
  const summary = editing.message.split("\n")[0];
  const later = editing.later.length;
  return (
    <div className="editing-card" role="status">
      <PencilIcon size={16} />
      <div>
        <div className="editing-card-summary">{summary || "(no message)"}</div>
        <div className="editing-card-meta">
          <span className="mono">{shortId(editing.id)}</span> · {editing.authorName}, {relativeTime(editing.time)}
        </div>
        <p className="editing-card-note">
          Its changes are staged, as they were when it was made: change files, add new ones or unstage some (they stay
          uncommitted).{" "}
          {later === 0
            ? "Save it when it's ready."
            : later === 1
              ? "When you save it, the commit after it is made again on top."
              : `When you save it, the ${later} commits after it are made again on top.`}
        </p>
      </div>
    </div>
  );
}
