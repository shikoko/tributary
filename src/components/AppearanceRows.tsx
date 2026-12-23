// Settings → Appearance: its rows (the theme, the accent, the graph's colours and lines, and the
// checks' colours). Their pickers are in appearance/.
import { mainColour } from "../lib/branchColours";
import { DEFAULT_APPEARANCE, normalizeAppearance, type Appearance, type Theme } from "../lib/appearance";
import { accentsOf } from "../lib/themes/builtIn";
import { accentIn, pickAccent, pickCheckColours, pickDiffColours, pickLanes, pickMainColour } from "../lib/themes/change";
import { lanePalette, startOf } from "../lib/themes/look";
import { BlockHeading, BranchWays, ColourSwatch, KindsTable } from "./BranchColourRows";
import { NameList, type SettingRow } from "./SettingsDialog";
import { Button } from "./ui/Button";
import { t } from "../i18n";
import { AccentPicker, CheckColorsPicker, LanePicker } from "./appearance/colourPickers";
import { LaneEditor } from "./appearance/LaneEditor";
import { BendPicker, CiDotPicker } from "./appearance/graphPickers";
import { PaletteIcon } from "./Icons";
import { FollowSystem, ThemeTiles } from "./themes/ThemeTiles";

/** Appearance's rows, in groups: the look (theme and colours), the graph, and starting over. */
export interface AppearanceRows {
  look: SettingRow[];
  graph: SettingRow[];
  reset: SettingRow;
}

/** The rows for Appearance and its Graph section. `onThemes` opens the Themes window. */
export function appearanceRows(stored: Partial<Appearance>, set: (value: Partial<Appearance>) => void, theme: Theme, onThemes: () => void): AppearanceRows {
  const appearance = normalizeAppearance(stored);
  const change = (patch: Partial<Appearance>) => set({ ...appearance, ...patch });
  // Your own themes stay: starting over only stops using them.
  const { ownThemes } = appearance;
  const changed = JSON.stringify({ ...appearance, ownThemes: [] }) !== JSON.stringify(DEFAULT_APPEARANCE);
  const rows: SettingRow[] = [
    {
      kind: "block",
      label: t("appearanceRows.theme"),
      content: (
        <>
          <div className="theme-heading">
            <span className="settings-label">
              <span>{t("appearanceRows.theme")}</span>
              {appearance.theme === "system" && <span className="settings-hint">{t("appearanceRows.lightOrDarkWithYourSystem", { theme })}</span>}
            </span>
            <FollowSystem appearance={appearance} theme={theme} onChange={set} />
          </div>
          <ThemeTiles appearance={appearance} theme={theme} onChange={set} />
          <Button kind="outline" size="small" className="themes-open" onClick={onThemes}>
            <PaletteIcon size={13} />
            {t("themes.previewAndChangeColours")}
          </Button>
        </>
      ),
    },
    {
      kind: "custom",
      label: t("appearanceRows.accentColour"),
      hint: t("appearanceRows.buttonsSelectionsLinksFocusAndThe"),
      content: <AccentPicker value={accentIn(appearance, theme)} accents={accentsOf(startOf(appearance, theme))} onChange={(value) => set(pickAccent(appearance, theme, value))} />,
    },
    {
      kind: "block",
      label: t("common.branchColours"),
      content: (
        <>
          <BlockHeading label={t("common.branchColours")} hint={t("appearanceRows.thePicturesShowYourColoursAs")} />
          <BranchWays appearance={appearance} theme={theme} onChange={(branchColours) => change({ branchColours })} />
        </>
      ),
    },
    ...(appearance.branchColours === "own"
      ? [
          {
            kind: "custom" as const,
            label: t("appearanceRows.mainBranch"),
            hint: t("appearanceRows.itsColourWhichNoOtherBranch"),
            content: (
              <div className="branch-main">
                <NameList names={appearance.mainNames} onChange={(mainNames) => change({ mainNames })} placeholder={t("appearanceRows.addAName")} />
                <ColourSwatch colour={mainColour(appearance, theme)} label={t("appearanceRows.mainsColour")} onChange={(colour) => set(pickMainColour(appearance, theme, colour))} />
              </div>
            ),
          },
          {
            kind: "custom" as const,
            label: t("appearanceRows.otherBranches"),
            hint: t("appearanceRows.eachTakesOneOfTheseNot"),
            content: (
              <LanePicker
                appearance={appearance}
                theme={theme}
                onChange={(value) =>
                  set(
                    pickLanes(
                      appearance,
                      theme,
                      value === "custom" && appearance.customLanes.length < 2
                        ? // Start your own from the colours you're looking at.
                          { lanes: "custom", customLanes: [...lanePalette(appearance, theme)] }
                        : { lanes: value },
                    ),
                  )
                }
              />
            ),
          },
          ...(appearance.lanes === "custom"
            ? [
                {
                  kind: "custom" as const,
                  label: t("appearanceRows.yourGraphColours"),
                  hint: t("appearanceRows.clickAColourToChangeIt"),
                  content: <LaneEditor colors={appearance.customLanes} onChange={(colors) => change({ customLanes: colors })} />,
                },
              ]
            : []),
        ]
      : [
          {
            kind: "block" as const,
            label: t("appearanceRows.kindsOfBranches"),
            content: (
              <>
                <BlockHeading label={t("appearanceRows.kindsOfBranches")} hint={t("appearanceRows.aBranchTakesTheColourOf")} />
                <KindsTable appearance={appearance} theme={theme} change={change} />
              </>
            ),
          },
          {
            kind: "toggle" as const,
            label: t("appearanceRows.shades"),
            hint: t("appearanceRows.branchesOfOneKindSideBy"),
            value: appearance.shades,
            set: (shades: boolean) => change({ shades }),
          },
        ]),
    {
      kind: "select",
      label: t("appearanceRows.commitsOnTheGraph"),
      hint: t("appearanceRows.mergesAreSmallDotsEitherWay"),
      value: appearance.nodes,
      options: [
        { value: "authors", label: t("appearanceRows.theirAuthorsPictures") },
        { value: "dots", label: t("appearanceRows.dots") },
      ],
      set: (value) => change({ nodes: value as Appearance["nodes"] }),
    },
    {
      kind: "custom",
      label: t("appearanceRows.checksOnDots"),
      hint: t("appearanceRows.howAMergeShowsItsChecks"),
      content: <CiDotPicker value={appearance.ciDots} lanes={lanePalette(appearance, theme)} onChange={(value) => change({ ciDots: value })} />,
    },
    {
      kind: "custom",
      label: t("appearanceRows.graphLineBends"),
      hint: t("appearanceRows.howTheLinesTurnFromOne"),
      content: <BendPicker value={appearance.curves} lanes={lanePalette(appearance, theme)} onChange={(curves) => change({ curves })} />,
    },
    {
      kind: "select",
      label: t("appearanceRows.addedAndRemovedLines"),
      hint: t("appearanceRows.blueAndOrangeAreEasierTo"),
      value: appearance.diffColors,
      options: [
        { value: "green-red", label: t("appearanceRows.greenAndRed") },
        { value: "blue-orange", label: t("appearanceRows.blueAndOrange") },
      ],
      set: (value) => set(pickDiffColours(appearance, theme, value as Appearance["diffColors"])),
    },
    {
      kind: "custom",
      label: t("appearanceRows.checksColours"),
      hint: t("appearanceRows.pullRequestsBadgesTheDotsOn"),
      content: <CheckColorsPicker appearance={appearance} theme={theme} onChange={(checkColors) => set(pickCheckColours(appearance, theme, checkColors))} />,
    },
    {
      kind: "custom",
      label: t("appearanceRows.startOver"),
      hint: t("appearanceRows.darkWithTheAzureAccentAnd"),
      content: (
        <Button kind="outline" onClick={() => set({ ownThemes })} disabled={!changed}>
          <span className="button-label">{t("appearanceRows.resetAppearance")}</span>
        </Button>
      ),
    },
  ];
  const graph = new Set([
    t("common.branchColours"),
    t("appearanceRows.mainBranch"),
    t("appearanceRows.otherBranches"),
    t("appearanceRows.yourGraphColours"),
    t("appearanceRows.kindsOfBranches"),
    t("appearanceRows.shades"),
    t("appearanceRows.commitsOnTheGraph"),
    t("appearanceRows.checksOnDots"),
    t("appearanceRows.graphLineBends"),
  ]);
  return {
    look: rows.filter((row) => !graph.has(row.label) && row.label !== t("appearanceRows.startOver")),
    graph: rows.filter((row) => graph.has(row.label)),
    reset: rows[rows.length - 1],
  };
}
