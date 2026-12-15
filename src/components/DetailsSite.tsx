import type { ReactNode } from "react";
import { openInBrowser } from "../lib/weblinks";
import { ExternalLinkIcon, GitHubIcon } from "./Icons";

/**
 * Which site a section of a commit's details comes from, beside its heading: GitHub (with its
 * mark) or GitLab. Given `url`, the section's page there, it's a button that opens it in the
 * browser, saying where in `title`; an arrow shows it goes there on hover and focus.
 */
export function SiteChip({ site, url, title, openUrl = openInBrowser }: { site: string; url?: string | null; title?: string; openUrl?: (url: string) => void }) {
  const content = (
    <>
      {site === "GitHub" && <GitHubIcon size={11} />}
      <span className="chip-text">{site}</span>
    </>
  );
  if (!url) return <span className="site-chip">{content}</span>;
  return (
    <button type="button" className="site-chip opens" onClick={() => openUrl(url)} title={title} aria-label={title} data-url={url}>
      {content}
      <ExternalLinkIcon size={10} className="site-chip-arrow" />
    </button>
  );
}

/** The button at the end of a section's first line, like Show or Open. */
export function SectionButton({ onClick, icon, label, title }: { onClick: () => void; icon: ReactNode; label: string; title: string }) {
  return (
    <button className="section-button" onClick={onClick} title={title}>
      {icon}
      <span className="button-label">{label}</span>
    </button>
  );
}
