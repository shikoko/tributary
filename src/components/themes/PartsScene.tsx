// The Themes window's preview, second scene: the buttons, menus, messages and charts, for the
// colours the history doesn't show.
import type { ReactNode } from "react";
import { LANES } from "../../lib/themes/roles";
import { t } from "../../i18n";
import { paint, type Paint } from "./paint";
import { SceneText } from "./SceneText";

function Words({ children, ...paints }: Paint & { children: ReactNode }) {
  return <span {...paint(paints)}>{children}</span>;
}

function SceneButton({ children, ...paints }: Paint & { children: ReactNode }) {
  return (
    <span className="theme-scene-button" {...paint(paints)}>
      <SceneText>{children}</SceneText>
    </span>
  );
}

/** A switch, on or off. */
function SceneSwitch({ on }: { on: boolean }) {
  return (
    <span className={`theme-parts-switch${on ? " on" : ""}`} {...paint(on ? { fill: "--accent", to: "--accent-2", line: "--accent" } : { fill: "--bg-raised", line: "--border-strong" })}>
      <i {...paint({ fill: on ? "--on-accent" : "--knob" })} />
    </span>
  );
}

/** A message, in the colours of its kind, with its button. */
function Message({ kind, text, strong, says, action }: { kind: string; text: string; strong: string; says: string; action: string }) {
  return (
    <div className="theme-parts-message" {...paint({ ink: text, fill: kind, tint: 0.13 })}>
      <i {...paint({ fill: kind })} />
      <Words ink={text}>{says}</Words>
      <b {...paint({ ink: strong })}>{action}</b>
    </div>
  );
}

function Tag({ children, dot, ...paints }: Paint & { children: ReactNode; dot?: ReactNode }) {
  return (
    <span className="theme-scene-tag" {...paint(paints)}>
      {dot}
      <SceneText>{children}</SceneText>
    </span>
  );
}

const KINDS: [kind: string, share: number][] = [["code", 5], ["art", 3], ["levels", 2.4], ["audio", 1.6], ["other", 1.2]];

export function PartsScene() {
  return (
    <div className="theme-parts" {...paint({ fill: "--bg" })}>
      <div className="theme-parts-column">
        <div className="theme-parts-line">
          <SceneButton ink="--on-accent-fill" fill="--accent-fill" to="--accent-fill-2" line="--accent-fill">
            {t("common.commit")}
          </SceneButton>
          <SceneButton ink="--text-secondary" fill="--bg-raised" line="--border-strong">
            {t("toolbar.fetch")}
          </SceneButton>
          <SceneButton ink="--text" fill="--bg-active" line="--border-hover">
            {t("common.pull")}
          </SceneButton>
          <SceneSwitch on />
          <SceneSwitch on={false} />
        </div>
        <div className="theme-parts-line">
          <SceneButton ink="--on-danger-solid" fill="--danger-solid" line="--danger-solid">
            {t("deleteBranchDialogs.deleteBranch2")}
          </SceneButton>
          <SceneButton ink="--danger-strong-text" fill="--danger" tint={0.08} line="--danger">
            {t("themePreview.hardReset")}
          </SceneButton>
        </div>
        <div className="theme-parts-field" {...paint({ ink: "--text-faint", fill: "--bg", line: "--accent" })}>
          <SceneText>{t("toolbar.searchCommits")}</SceneText>
        </div>
        <div className="theme-parts-menu" {...paint({ fill: "--bg-raised", line: "--border-strong", shadow: "--shadow" })}>
          <Words ink="--text-secondary"><SceneText>{t("themePreview.checkOut")}</SceneText></Words>
          <Words ink="--text" fill="--bg-selected">
            <SceneText>{t("themePreview.mergeIntoMain")}</SceneText>
          </Words>
          <Words ink="--text-secondary" fill="--bg-hover">
            <SceneText>{t("themePreview.rename")}</SceneText>
          </Words>
          <hr {...paint({ line: "--border" })} />
          <Words ink="--danger-text"><SceneText>{t("themePreview.delete")}</SceneText></Words>
        </div>
        <div className="theme-parts-progress" {...paint({ fill: "--bg-active" })}>
          <i style={{ ...paint({ fill: "--accent", to: "--accent-2" }).style, width: "62%" }} data-fill="--accent --accent-2" />
        </div>
        <div className="theme-parts-progress" {...paint({ fill: "--bg-active" })}>
          <i style={{ ...paint({ fill: "--accent-pair" }).style, width: "38%" }} data-fill="--accent-pair" />
        </div>
        <div className="theme-parts-card" {...paint({ fill: "--bg-panel", line: "--border" })}>
          <u {...paint({ fill: "--scrollbar" })} />
          <u {...paint({ fill: "--scrollbar-hover" })} />
          <b {...paint({ ink: "--text" })}>{t("themeColours.text")}</b>
          <Words ink="--accent-text">{t("themePreview.aLink")}</Words>
          <Words ink="--text-secondary">{t("themeColours.secondText")}</Words>
          <Words ink="--text-muted">{t("themeColours.quietText")}</Words>
          <Words ink="--text-faint">{t("themeColours.faintestText")}</Words>
        </div>
      </div>
      <div className="theme-parts-column">
        <Message kind="--info" text="--info-text" strong="--info-strong-text" says={t("themePreview.aNewVersionIsReady")} action={t("app.update")} />
        <Message kind="--notice" text="--notice-text" strong="--notice-text" says={t("themePreview.thisBranchIsProtected")} action={t("checkWhy.why")} />
        <Message kind="--warning" text="--warning-text" strong="--warning-strong-text" says={t("themePreview.twoFilesAreLocked")} action={t("gitPromptDialog.unlock")} />
        <Message kind="--danger" text="--danger-text" strong="--danger-bright-text" says={t("themePreview.thePushWasRefused")} action={t("common.tryAgain")} />
        <Message kind="--success" text="--success-text" strong="--success-strong-text" says={t("themePreview.everythingIsUpToDate")} action={t("common.show")} />
        <div className="theme-parts-line">
          <Tag ink="--on-check-pending" fill="--check-pending">
            {t("themePreview.countRunning", { count: 2 })}
          </Tag>
          <Tag ink="--on-check-success" fill="--check-success">
            {t("themePreview.countPassed", { count: 8 })}
          </Tag>
          <Tag ink="--on-check-failure" fill="--check-failure">
            {t("themePreview.countFailed", { count: 1 })}
          </Tag>
          <Tag ink="--warning-soft-text" fill="--warning" tint={0.13}>
            {t("themePreview.outOfDate")}
          </Tag>
        </div>
        <div className="theme-parts-line">
          <Tag ink="--added-ink" fill="--added" tint={0.13}>
            +4
          </Tag>
          <Tag ink="--modified-ink" fill="--warning" tint={0.13}>
            ~2
          </Tag>
          <Tag ink="--deleted-ink" fill="--danger" tint={0.13}>
            −1
          </Tag>
          <Tag ink="--safe-text" fill="--safe-text" tint={0.12}>
            {t("themeColours.safeToDelete")}
          </Tag>
          <Tag ink="--purple" fill="--purple" tint={0.18}>
            {t("pullRequestView.merged")}
          </Tag>
          <Tag ink="--pink" fill="--pink" tint={0.18}>
            {t("themePreview.ignored")}
          </Tag>
        </div>
        <div className="theme-parts-lanes">
          {Array.from({ length: LANES }, (_, lane) => (
            <i key={lane} {...paint({ fill: `--lane-${lane}` })} />
          ))}
          <span className="theme-parts-person" {...paint({ ink: "--on-bright", fill: "--lane-main" })}>
            <SceneText>{"MC"}</SceneText>
          </span>
        </div>
        <div className="theme-parts-shares">
          {KINDS.map(([kind, share]) => (
            <i key={kind} style={{ ...paint({ fill: `--kind-${kind}` }).style, flexGrow: share }} data-fill={`--kind-${kind}`} />
          ))}
          <i style={{ ...paint({ fill: "--team-other" }).style, flexGrow: 0.8 }} data-fill="--team-other" />
        </div>
        <div className="theme-parts-line">
          <span className="theme-parts-checker" data-fill="--checker-a --checker-b" />
          <b className="theme-parts-match" {...paint({ ink: "--text", line: "--match" })}>
            {t("themeColours.searchMatches")}
          </b>
          <Tag ink="--accent-strong-text" fill="--accent" tint={0.16} dot={<i className="theme-parts-dot" {...paint({ fill: "--accent-ink" })} />}>
            {t("themePreview.selected")}
          </Tag>
        </div>
        <div className="theme-parts-behind" {...paint({ fill: "--scrim" })}>
          <div className="theme-parts-dialog" {...paint({ fill: "--bg-raised", line: "--border-strong", shadow: "--shadow" })}>
            <b {...paint({ ink: "--text" })}>{t("themePreview.discardYourChanges")}</b>
            <Words ink="--text-secondary">{t("themePreview.twoFilesGoBack")}</Words>
            <div className="theme-parts-line end">
              <SceneButton ink="--text-secondary" fill="--sunken" line="--border-strong">
                {t("common.cancel")}
              </SceneButton>
              <SceneButton ink="--on-danger-solid" fill="--danger-solid-hover" line="--danger-solid-hover">
                {t("diffLines.discard")}
              </SceneButton>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
