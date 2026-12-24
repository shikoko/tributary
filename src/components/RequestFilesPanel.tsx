import { useState } from "react";
import type { FileChange, PullRequest, RequestDetails } from "../api";
import type { RequestFiles } from "../app/useRequestFiles";
import { ActorNames, useActorNames } from "../lib/actorNames";
import { FileSizesShown, useFileSizes } from "../lib/fileSizes";
import { forgeSite, requestNoun, requestNumber } from "../lib/pullRequests";
import { ComparedFiles } from "./ComparedFiles";
import { FilesTotal } from "./FileSizes";
import { FilesLayoutSwitch } from "./FilesLayoutSwitch";
import { CloseIcon } from "./Icons";
import { Loader } from "./Loader";
import { Button } from "./ui/Button";
import { locale, t } from "../i18n";

interface Props {
  repoPath: string;
  request: PullRequest;
  /** As its site says, once loaded. */
  details: RequestDetails | null;
  files: RequestFiles;
  /** Show a file's changes, over the pull request. */
  onOpenFile: (file: FileChange) => void;
  isShown: (path: string) => boolean;
  /** How many comments each file has on its lines, once its conversation is read. */
  comments: ReadonlyMap<string, number> | null;
  /** Fetch its commits, from the remote it's on. */
  onFetch: (() => void) | null;
  /** Close the pull request. */
  onClose: () => void;
}

/**
 * An open pull request's files, in the details panel as a commit's are: what its branch
 * changed since it split from the one it goes into, each opening its changes over the
 * pull request.
 */
export function RequestFilesPanel({ repoPath, request, details, files, onOpenFile, isShown, comments, onFetch, onClose }: Props) {
  const { comparison, error, unknown, missing } = files;
  const noun = requestNoun(request.forge);
  const Noun = noun[0].toUpperCase() + noun.slice(1);
  const site = forgeSite(request.forge, request.url);
  // Unreal actors among the files, named as they are in the editor.
  const actors = useActorNames(repoPath, details?.headSha ?? null, comparison?.base ?? null, comparison?.files);
  const sizes = useFileSizes(repoPath, comparison?.base && details?.headSha ? { kind: "range", from: comparison.base, to: details.headSha } : null, comparison?.files);
  // A long list can be narrowed down; another pull request starts unfiltered.
  const [filter, setFilter] = useState({ key: files.key, query: "" });
  const query = filter.key === files.key ? filter.query : "";
  const all = comparison?.files;

  return (
    <ActorNames.Provider value={actors}>
      <aside className="details request-files" aria-label={t("requestFilesPanel.nounRequestnumberSFiles", { Noun, requestNumber: requestNumber(request) })}>
        <header className="details-header">
          <span className="details-label">{Noun}</span>
          <span className="spacer" />
          <Button kind="icon" onClick={onClose} title={t("requestFilesPanel.closeTheNounEsc", { noun })} aria-label={t("requestFilesPanel.closeTheNoun", { noun })}>
            <CloseIcon />
          </Button>
        </header>
        <div className="details-scroll">
          <section className="details-message">
            <h2 className="details-summary">
              <span className="request-files-number">{requestNumber(request)}</span> {request.title}
            </h2>
            {details && (
              <p className="request-files-sides">
                <span className="mono">{details.branch}</span> → <span className="mono">{details.base}</span>
                {details.additions !== null && details.deletions !== null && (
                  <span className="request-files-lines">
                    <span className="added">+{details.additions.toLocaleString(locale())}</span> <span className="removed">−{details.deletions.toLocaleString(locale())}</span>
                  </span>
                )}
              </p>
            )}
          </section>
          <section className="details-section files">
            <div className="details-section-head">
              <h3>{t("requestFilesPanel.changedFiles")}</h3>
              {all && (
                <span className="details-section-note">
                  {all.length.toLocaleString(locale())}
                  <FilesTotal files={all} sizes={sizes} />
                </span>
              )}
              {all && all.length > 1 && <FilesLayoutSwitch />}
            </div>
            {error ? (
              <div className="details-error">{error}</div>
            ) : unknown ? (
              <div className="muted">{t("requestFilesPanel.siteDidntSayWhichCommitsIts", { site })}</div>
            ) : missing ? (
              <div className="request-files-missing">
                <p className="muted">{t("requestFilesPanel.itsCommitsArentInThisRepository")}</p>
                {onFetch && (
                  <Button kind="outline" onClick={onFetch} title={t("requestFilesPanel.fetchRequestnumberSCommitsFromRemote", { requestNumber: requestNumber(request), remote: request.remote })}>
                    <span className="button-label">{t("requestFilesPanel.fetchItsCommits")}</span>
                  </Button>
                )}
              </div>
            ) : !comparison ? (
              <Loader size={48} title={t("requestFilesPanel.readingItsFiles")} />
            ) : comparison.files.length === 0 ? (
              <div className="muted">{t("requestFilesPanel.itDoesntChangeAnyFiles")}</div>
            ) : (
              <FileSizesShown.Provider value={sizes}>
                <ComparedFiles
                  key={files.key}
                  files={comparison.files}
                  actors={actors}
                  query={query}
                  onQuery={(value) => setFilter({ key: files.key, query: value })}
                  onOpenFile={onOpenFile}
                  isShown={isShown}
                  comments={comments}
                />
              </FileSizesShown.Provider>
            )}
          </section>
        </div>
      </aside>
    </ActorNames.Provider>
  );
}
