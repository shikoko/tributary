// Which repositories a custom command is offered in, as chips, with a picker to add more.
import { useId, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { folderName, samePath } from "../../lib/customCommands";
import { CloseIcon, PlusIcon, SearchIcon } from "../Icons";
import { Button } from "../ui/Button";
import { t } from "../../i18n";

/** A repository Tributary knows: a recent or pinned one. */
export interface KnownRepository {
  path: string;
  name: string;
}

/**
 * The repositories a command is kept to, each a chip with × to take it out, and Add with the
 * others Tributary knows (the open one first), found by typing, or another folder. None
 * chosen: every repository.
 */
export function RepositoryChips({ chosen, here, known, onChange }: { chosen: string[]; here: string | null; known: KnownRepository[]; onChange: (repositories: string[]) => void }) {
  const [adding, setAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const nameOf = (path: string) => known.find((repo) => samePath(repo.path, path))?.name ?? folderName(path);
  const add = (path: string) => {
    if (!chosen.some((one) => samePath(one, path))) onChange([...chosen, path]);
  };
  return (
    <div className="setup-repos">
      {chosen.length === 0 && <span className="setup-repos-every">{t("customCommandDialog.everyRepository")}</span>}
      {chosen.map((path) => (
        <span key={path} className="setup-repo-chip" title={path}>
          <span className="chip-text">{nameOf(path)}</span>
          <button
            type="button"
            aria-label={t("commandSetup.takeOutName", { name: nameOf(path) })}
            onClick={() => {
              onChange(chosen.filter((one) => one !== path));
              addButton.current?.focus();
            }}
          >
            <CloseIcon size={11} />
          </button>
        </span>
      ))}
      <span className="setup-repo-add">
        <Button
          kind="outline"
          size="small"
          ref={addButton}
          aria-label={t("commandSetup.addARepository")}
          aria-haspopup="dialog"
          aria-expanded={adding}
          className={adding ? "open" : undefined}
          // While the list is open, its box keeps the focus, so this closes it rather than opening it again.
          onMouseDown={(event) => adding && event.preventDefault()}
          onClick={() => setAdding(!adding)}
        >
          <PlusIcon size={12} />
          {t("commandSetup.add")}
        </Button>
        {adding && (
          <RepositoryPicker
            others={[...(here ? [{ path: here, name: nameOf(here) }] : []), ...known].filter(
              (repo, index, all) => !chosen.some((one) => samePath(one, repo.path)) && all.findIndex((other) => samePath(other.path, repo.path)) === index,
            )}
            here={here}
            some={chosen.length > 0}
            onPick={(path) => {
              add(path);
              setAdding(false);
              addButton.current?.focus();
            }}
            onEvery={() => {
              onChange([]);
              setAdding(false);
              addButton.current?.focus();
            }}
            onClose={(focus) => {
              setAdding(false);
              if (focus) addButton.current?.focus();
            }}
          />
        )}
      </span>
    </div>
  );
}

/** The repositories to add, found by typing their name or folder; another folder; or every repository. */
function RepositoryPicker({
  others,
  here,
  some,
  onPick,
  onEvery,
  onClose,
}: {
  others: KnownRepository[];
  here: string | null;
  /** Some are chosen: "Every repository" takes them out. */
  some: boolean;
  onPick: (path: string) => void;
  onEvery: () => void;
  onClose: (focus: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const id = useId();
  const words = query.trim().toLowerCase();
  const matches = others.filter((repo) => !words || repo.name.toLowerCase().includes(words) || repo.path.toLowerCase().includes(words));
  const another = async () => {
    const picked = await open({ title: t("commandSetup.chooseARepositorysFolder"), directory: true, multiple: false });
    if (typeof picked === "string") onPick(picked);
    else onClose(true);
  };
  return (
    <div
      className="context-menu setup-repo-picker"
      role="dialog"
      aria-label={t("commandSetup.addARepository")}
      onBlur={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) onClose(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          // Only the list closes, not the page.
          event.preventDefault();
          event.stopPropagation();
          onClose(true);
        }
      }}
    >
      <div className="setup-repo-find">
        <SearchIcon size={13} />
        <input
          className="text-input"
          value={query}
          placeholder={t("commandSetup.findARepository")}
          aria-label={t("commandSetup.findARepository")}
          role="combobox"
          aria-expanded="true"
          aria-controls={id}
          aria-autocomplete="list"
          aria-activedescendant={matches[active] ? `${id}-${active}` : undefined}
          spellCheck={false}
          autoFocus
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              if (matches.length > 0) setActive((now) => (now + (event.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length);
            } else if (event.key === "Enter") {
              event.preventDefault();
              if (matches[active]) onPick(matches[active].path);
            }
          }}
        />
      </div>
      <div className="setup-repo-options" id={id} role="listbox" aria-label={t("commandSetup.repositoriesTributaryKnows")}>
        {matches.map((repo, index) => (
          <div
            key={repo.path}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === active}
            className={`menu-item${index === active ? " open" : ""}`}
            // The box keeps the focus.
            onMouseDown={(event) => event.preventDefault()}
            onMouseMove={() => setActive(index)}
            onClick={() => onPick(repo.path)}
          >
            <span className="menu-label">{repo.name}</span>
            {here && samePath(here, repo.path) ? <span className="menu-detail here">{t("commandSetup.openNow")}</span> : <span className="menu-detail">{repo.path}</span>}
          </div>
        ))}
        {matches.length === 0 && <div className="setup-repo-none">{words ? t("commandSetup.noRepositoryIsCalledThat") : t("commandSetup.noOtherRepositories")}</div>}
      </div>
      <div className="menu-separator" />
      {/* (These keep the focus in the box, as a click on a button doesn't focus it in every webview.) */}
      <button type="button" className="menu-item" onMouseDown={(event) => event.preventDefault()} onClick={() => void another()}>
        <span className="menu-label">{t("commandSetup.anotherFolder")}</span>
      </button>
      {some && (
        <button type="button" className="menu-item" onMouseDown={(event) => event.preventDefault()} onClick={onEvery}>
          <span className="menu-label">{t("customCommandDialog.everyRepository")}</span>
        </button>
      )}
    </div>
  );
}
