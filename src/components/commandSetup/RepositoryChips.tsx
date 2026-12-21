// Which repositories a custom command is offered in, as chips, with a picker to add more.
import { useRef } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { folderName, samePath } from "../../lib/customCommands";
import { CloseIcon } from "../Icons";
import { AddPicker } from "../ui/AddPicker";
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
  const addButton = useRef<HTMLButtonElement>(null);
  const nameOf = (path: string) => known.find((repo) => samePath(repo.path, path))?.name ?? folderName(path);
  const add = (path: string) => {
    if (!chosen.some((one) => samePath(one, path))) onChange([...chosen, path]);
  };
  const others = [...(here ? [{ path: here, name: nameOf(here) }] : []), ...known].filter(
    (repo, index, all) => !chosen.some((one) => samePath(one, repo.path)) && all.findIndex((other) => samePath(other.path, repo.path)) === index,
  );
  const another = async (close: () => void) => {
    const picked = await open({ title: t("commandSetup.chooseARepositorysFolder"), directory: true, multiple: false });
    if (typeof picked === "string") add(picked);
    close();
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
      <AddPicker
        name={t("commandSetup.addARepository")}
        size="small"
        button={addButton}
        find={t("commandSetup.findARepository")}
        listName={t("commandSetup.repositoriesTributaryKnows")}
        // Found by their name or their folder.
        options={(words) =>
          others
            .filter((repo) => [repo.name, repo.path].some((text) => text.toLowerCase().includes(words.toLowerCase())))
            .map((repo) => {
              const isOpen = here !== null && samePath(here, repo.path);
              return { key: repo.path, label: repo.name, detail: isOpen ? t("commandSetup.openNow") : repo.path, code: { detail: !isOpen } };
            })
        }
        none={(words) => (words ? t("commandSetup.noRepositoryIsCalledThat") : t("commandSetup.noOtherRepositories"))}
        onPick={add}
        footer={(close) => (
          <>
            {/* (These keep the focus in the box, as a click on a button doesn't focus it in every webview.) */}
            <button type="button" className="menu-item" onMouseDown={(event) => event.preventDefault()} onClick={() => void another(close)}>
              <span className="menu-label">{t("commandSetup.anotherFolder")}</span>
            </button>
            {chosen.length > 0 && (
              <button
                type="button"
                className="menu-item"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onChange([]);
                  close();
                }}
              >
                <span className="menu-label">{t("customCommandDialog.everyRepository")}</span>
              </button>
            )}
          </>
        )}
      >
        {t("commandSetup.add")}
      </AddPicker>
    </div>
  );
}
