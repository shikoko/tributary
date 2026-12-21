// What a custom command runs, filled in with the values it would have here.
import { fillParts, programParts, programPlace, type CommandValues, type CustomCommand } from "../../lib/customCommands";
import { KindIcon } from "../PlacePicture";
import { t } from "../../i18n";
import { tx } from "../../i18n/rich";
import { Filled, MISSING, previewValues } from "./ValueBox";
import { ArgumentBoxes } from "./ArgumentBoxes";

/** Where a program, a file or a folder is, under its name: "in C:\Tools", "in the repository". */
function Where({ path, kind }: { path: string; kind: "program" | "file" }) {
  const { folder } = programParts(path);
  const place = programPlace(path);
  if (kind === "program" && place === "search") return <>{t("commandSetup.foundByItsNameLikeIn")}</>;
  if (place === "repository" || (kind === "file" && place === "search")) {
    const inside = folder.replace(/^\.[\\/]?/, "");
    return inside ? (
      <>
        {tx("commandSetup.inFolderInTheRepository", {
          folder: <code>{inside}</code>,
        })}
      </>
    ) : (
      <>{t("commandSetup.inTheRepositorysFolder")}</>
    );
  }
  return <>{tx("commandSetup.inFolder", { folder: <code>{folder}</code> })}</>;
}

/**
 * What a command runs or opens, with the open repository's values: the program, then its
 * arguments; or the file, or the page. With `onArgs`, each argument is in a box of its own, to
 * change, move, fill in, take out, or add one.
 */
export function CommandPreview({ command, sample, onArgs }: { command: CustomCommand; sample: CommandValues | null; onArgs?: (args: string[]) => void }) {
  const values = previewValues(sample);
  if (command.kind === "web") {
    const address = command.program.trim();
    const host = /^https?:\/\/([^/?#\s]+)/i.exec(address)?.[1];
    return (
      <div className="setup-preview">
        <div className="setup-preview-head">
          <span className="setup-preview-icon">
            <KindIcon kind="web" size={17} />
          </span>
          <span className="setup-preview-text">
            <span className="setup-preview-name plain">{host ? <Filled parts={fillParts(host, values, MISSING)} /> : t("commandSetup.aWebPage")}</span>
            <code className="setup-preview-where">
              <Filled parts={fillParts(address, values, MISSING)} />
            </code>
          </span>
        </div>
      </div>
    );
  }
  if (command.kind === "file") {
    const file = command.program.trim();
    const { name } = programParts(file);
    return (
      <div className="setup-preview">
        <div className="setup-preview-head">
          <span className="setup-preview-icon">
            <KindIcon kind="file" size={17} />
          </span>
          <span className="setup-preview-text">
            <span className="setup-preview-name">
              <Filled parts={fillParts(name, values, MISSING)} />
            </span>
            <span className="setup-preview-where">
              <Where
                path={fillParts(file, values, MISSING)
                  .map((part) => part.text)
                  .join("")}
                kind="file"
              />
            </span>
          </span>
        </div>
      </div>
    );
  }
  const program = command.program.trim();
  const { name } = programParts(program);
  return (
    <div className="setup-preview">
      <div className="setup-preview-head">
        <span className="setup-preview-icon">
          <KindIcon kind="run" size={17} />
        </span>
        <span className="setup-preview-text">
          <span className="setup-preview-name">
            <Filled parts={fillParts(name, values, MISSING)} />
          </span>
          <span className="setup-preview-where">
            <Where
              path={fillParts(program, values, MISSING)
                .map((part) => part.text)
                .join("")}
              kind="program"
            />
          </span>
        </span>
      </div>
      <div className="setup-args">
        <span className="setup-args-title">
          {command.args.length === 0
            ? t("commandSetup.withNoArguments")
            : t("commandSetup.withTheseCountArguments", {
                count: command.args.length,
              })}
        </span>
        {onArgs ? (
          <ArgumentBoxes args={command.args} onArgs={onArgs} sample={sample} />
        ) : command.args.length > 0 && (
          <ol className="setup-arg-list">
            {command.args.map((arg, index) => (
              <li key={index}>
                <span className="setup-arg-number" aria-hidden="true">
                  {index + 1}
                </span>
                <code>{arg === "" ? <span className="setup-unfilled">""</span> : <Filled parts={fillParts(arg, values, MISSING)} />}</code>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
