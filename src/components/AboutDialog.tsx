import { useEffect, useRef, useState, type ReactNode } from "react";
import { isBeta, type UpdatedBy, type Updates } from "../lib/updates";
import { copyText } from "../lib/clipboard";
import { relativeTime } from "../lib/format";
import { useNow } from "../lib/useNow";
import { openInBrowser, TRIBUTARY_ON_GITHUB } from "../lib/weblinks";
import { Dialog } from "./Dialog";
import { CheckIcon, CopyIcon, DownloadIcon, ExternalLinkIcon, InfoIcon, Logo, NotesIcon, RefreshIcon, SparkleIcon, WarningIcon } from "./Icons";
import { Button } from "./ui/Button";
import { Switch } from "./ui/Switch";
import { Chip } from "./ui/Chip";
import { t } from "../i18n";
import { tx } from "../i18n/rich";

const SOURCE = TRIBUTARY_ON_GITHUB;
const RELEASES = `${TRIBUTARY_ON_GITHUB}/releases`;
/** Turns on Tributary's COPR repository, which dnf updates the .rpm's copy from. */
export const ENABLE_COPR = "sudo dnf copr enable shikoko/tributary";
/** Opening About checks again when the last check is older than this. */
const STALE = 10 * 60 * 1000;

interface Props {
  version: string | null;
  updates: Updates;
  auto: boolean;
  setAuto: (auto: boolean) => void;
  /** Betas too: a version of what's coming, from each change merged. */
  beta: boolean;
  setBeta: (beta: boolean) => void;
  /** The newer version's notes, and Restart now. */
  onInstall: () => void;
  onWhatsNew: () => void;
  onLicences: () => void;
  onClose: () => void;
}

/** What the last check found, with the one thing to do about it. */
function UpdateStatus({ updates, onInstall }: Pick<Props, "updates" | "onInstall">) {
  // Every half minute, so "checked just now" grows older while the window is open.
  const now = useNow(30_000);
  const { available, checking, checkedAt, downloading, ready, waiting, error, check } = updates;
  const again = (label: string, retry = check) => (
    <Button kind="secondary" onClick={() => void retry()} disabled={checking}>
      {label}
    </Button>
  );
  const whatsNew = available && (
    <Button kind="link" onClick={onInstall}>
      {t("aboutDialog.whatsNew")}
    </Button>
  );
  let tone: string;
  let icon: ReactNode;
  let title: string;
  let detail: ReactNode;
  let action: ReactNode = null;
  if (waiting) {
    tone = "available";
    icon = <RefreshIcon size={16} className="spin" />;
    title = t("aboutDialog.restartingWhenGitIsDone");
    detail = t("aboutDialog.waitingForAGitCommandTo");
    action = (
      <Button kind="secondary" onClick={updates.stopWaiting}>
        {t("aboutDialog.dontRestart")}
      </Button>
    );
  } else if (error && error.step !== "check") {
    tone = "failed";
    icon = <WarningIcon size={16} />;
    title = error.step === "download" ? t("aboutDialog.couldntDownloadTheUpdate") : t("aboutDialog.couldntInstallTheUpdate");
    detail = error.message;
    action = again(t("common.tryAgain"), error.step === "download" ? updates.download : updates.restart);
  } else if (ready && available) {
    tone = "available";
    icon = <DownloadIcon size={16} />;
    title = t("aboutDialog.tributaryVersionIsReady", { version: available.version });
    detail = <>{tx("aboutDialog.installsWhenYouRestartOrWhen", { whatsNew })}</>;
    action = (
      <Button kind="primary" onClick={() => void updates.restart()}>
        {t("aboutDialog.restartNow")}
      </Button>
    );
  } else if (available?.portable) {
    tone = "available";
    icon = <DownloadIcon size={16} />;
    title = t("updateDialog.tributaryVersionIsAvailable", { version: available.version });
    detail = (
      <>
        {t("aboutDialog.thisCopyDoesntUpdateItself")} · {whatsNew}
      </>
    );
    action = (
      <Button kind="primary" onClick={onInstall}>
        {t("app.update")}
      </Button>
    );
  } else if (downloading && available) {
    tone = "available";
    icon = <DownloadIcon size={16} />;
    title = t("aboutDialog.downloadingTributaryVersion", { version: available.version });
    detail = (
      <>
        {downloading.percent === null ? t("aboutDialog.starting") : `${downloading.percent}%`} · {whatsNew}
      </>
    );
  } else if (checking) {
    tone = "checking";
    icon = <RefreshIcon size={16} className="spin" />;
    title = t("aboutDialog.checkingForUpdates");
    detail = t("aboutDialog.askingTributarysGithubReleases");
  } else if (error) {
    tone = "failed";
    icon = <WarningIcon size={16} />;
    title = t("aboutDialog.couldntCheckForUpdates");
    detail = error.message;
    action = again(t("common.tryAgain"));
  } else if (checkedAt) {
    tone = "current";
    icon = <CheckIcon size={16} />;
    title = t("aboutDialog.youreUpToDate");
    detail = t("aboutDialog.checkedTime", { time: relativeTime(checkedAt / 1000, now / 1000) });
    action = again(t("aboutDialog.checkAgain"));
  } else {
    tone = "unknown";
    icon = <InfoIcon size={16} />;
    title = t("aboutDialog.updatesComeFromTributarysGithubReleases");
    detail = null;
    action = again(t("aboutDialog.checkForUpdates"));
  }
  return (
    <div className={`about-status ${tone}`} role="status">
      <span className="about-status-icon">{icon}</span>
      <span className="about-status-text">
        <strong>{title}</strong>
        {detail && <span title={typeof detail === "string" ? detail : undefined}>{detail}</span>}
      </span>
      {action}
    </div>
  );
}

/** A command to run in a terminal, with a button that copies it. */
function Command({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await copyText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  const label = copied ? t("common.copied") : t("aboutDialog.copyTheCommand");
  return (
    <div className="about-command">
      <code>{text}</code>
      <Button kind="icon" size="small" onClick={() => void copy()} title={label} aria-label={label}>
        {copied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
      </Button>
    </div>
  );
}

/**
 * How a copy that doesn't update itself gets new versions, in place of the update status and
 * its switches (which would do nothing): dnf, once Tributary's repository is on, or the
 * releases page.
 */
export function UpdatedElsewhere({ by }: { by: Exclude<UpdatedBy, "itself"> }) {
  if (by === "dnf") {
    return (
      <div className="about-status current" role="status">
        <span className="about-status-icon">
          <CheckIcon size={16} />
        </span>
        <span className="about-status-text">
          <strong>{t("aboutDialog.dnfKeepsTributaryUpToDate")}</strong>
          <span>{t("aboutDialog.itsUpdatedWithTheRestOfYour")}</span>
        </span>
      </div>
    );
  }
  if (by === "dnfWithoutRepository") {
    return (
      <>
        <div className="about-status unknown" role="status">
          <span className="about-status-icon">
            <InfoIcon size={16} />
          </span>
          <span className="about-status-text">
            <strong>{t("aboutDialog.turnOnUpdates")}</strong>
            <span>{t("aboutDialog.runThisOnceInATerminal")}</span>
          </span>
        </div>
        <Command text={ENABLE_COPR} />
      </>
    );
  }
  return (
    <div className="about-status unknown" role="status">
      <span className="about-status-icon">
        <InfoIcon size={16} />
      </span>
      <span className="about-status-text">
        <strong>{t("aboutDialog.thisCopyDoesntUpdateItself")}</strong>
        <span>{t("aboutDialog.newVersionsAreOnTheReleases")}</span>
      </span>
      <Button kind="secondary" onClick={() => openInBrowser(RELEASES)} data-url={RELEASES}>
        {t("aboutDialog.releasesPage")}
      </Button>
    </div>
  );
}

/** A setting's switch, with what it does under its name. */
function Toggle({ label, hint, on, set }: { label: string; hint: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <div className="about-auto">
      <span className="about-auto-text">
        <span>{label}</span>
        <span className="settings-hint">{hint}</span>
      </span>
      <Switch on={on} onChange={set} label={label} />
    </div>
  );
}

/**
 * About Tributary: the version, whether there's a newer one (checked when the window opens,
 * unless it was just checked), the automatic check, betas, and what's new.
 */
export function AboutDialog({ version, updates, auto, setAuto, beta, setBeta, onInstall, onWhatsNew, onLicences, onClose }: Props) {
  const { check, checkedAt, checking, updatedBy, lookAgain } = updates;
  // Once, as the window opens: how this copy is updated (dnf's repository may have been
  // turned on since), and then, if it updates itself, whether there's a newer version.
  const opening = useRef(true);
  useEffect(() => {
    if (!opening.current) return;
    opening.current = false;
    void lookAgain().then((by) => {
      if (by === "itself" && !checking && (checkedAt === null || Date.now() - checkedAt > STALE)) void check();
    });
  }, [check, checkedAt, checking, lookAgain]);
  const elsewhere = updatedBy && updatedBy !== "itself" ? updatedBy : null;
  return (
    <Dialog
      title={t("aboutDialog.aboutTributary")}
      className="about-window"
      closable
      onCancel={onClose}
      buttons={<span className="about-copyright">{t("aboutDialog.copyright2026BogdanRoatisFreeAnd")}</span>}
    >
      <div className="about-hero">
        <Logo size={76} tile />
        <span className="about-name">Tributary</span>
        <span className="about-version">
          {version ? t("aboutDialog.versionVersion", { version }) : t("aboutDialog.versionUnknown")}
          {isBeta(version) && <Chip className="about-beta">{t("aboutDialog.beta")}</Chip>}
        </span>
        <span className="about-tagline">{t("aboutDialog.aFastFriendlyGitClient")}</span>
      </div>
      <section className="about-updates" aria-label={t("aboutDialog.updates")}>
        {elsewhere ? (
          <UpdatedElsewhere by={elsewhere} />
        ) : (
          <>
            <UpdateStatus updates={updates} onInstall={onInstall} />
            <Toggle label={t("aboutDialog.checkForUpdatesAutomatically")} hint={t("aboutDialog.shortlyAfterTributaryStartsAndEvery")} on={auto} set={setAuto} />
            <Toggle
              label={t("aboutDialog.getBetaVersions")}
              hint={
                beta
                  ? t("aboutDialog.aNewVersionWithEachChange")
                  : t("aboutDialog.tryWhatsComingANewVersion")
              }
              on={beta}
              set={setBeta}
            />
          </>
        )}
      </section>
      <nav className="about-links" aria-label={t("aboutDialog.moreAboutTributary")}>
        <button className="about-link" onClick={onWhatsNew}>
          <SparkleIcon size={14} />
          <span className="button-label">{t("aboutDialog.whatsNew2")}</span>
        </button>
        <button className="about-link" onClick={onLicences}>
          <NotesIcon size={14} />
          <span className="button-label">{t("aboutDialog.licences")}</span>
        </button>
        <button className="about-link" onClick={() => openInBrowser(SOURCE)} data-url={SOURCE}>
          <ExternalLinkIcon size={14} />
          <span className="button-label">{t("aboutDialog.sourceCode")}</span>
        </button>
      </nav>
    </Dialog>
  );
}
