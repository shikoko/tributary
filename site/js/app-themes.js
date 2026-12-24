/* The app's colour themes, for the Themes window on this page: written by `npm run site:themes`
   from src/lib/themes/site.ts. Don't change it here. Catppuccin's colours are MIT-licensed,
   Copyright (c) 2021 Catppuccin (src/lib/themes/catppuccin-LICENSE.txt has the licence). */
// src/lib/colourMath.ts
/** `#rgb` or `#rrggbb`, or null when it isn't one. */
function parseHex(hex) {
	const match = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
	if (!match) return null;
	const digits = match[1].length === 3 ? [...match[1]].map((d) => d + d).join("") : match[1];
	const value = parseInt(digits, 16);
	return [
		value >> 16 & 255,
		value >> 8 & 255,
		value & 255
	];
}
function toHex([r, g, b]) {
	return `#${[
		r,
		g,
		b
	].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, "0")).join("")}`;
}
/** `a`, moved `amount` (0–1) of the way to `b`. */
function mix$1(a, b, amount) {
	return [
		0,
		1,
		2
	].map((i) => a[i] + (b[i] - a[i]) * amount);
}
/** WCAG relative luminance, 0 (black) to 1 (white). */
function luminance([r, g, b]) {
	const channel = (c) => {
		const s = c / 255;
		return s <= .03928 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
	};
	return .2126 * channel(r) + .7152 * channel(g) + .0722 * channel(b);
}
function rgbToHsl([r, g, b]) {
	const [rs, gs, bs] = [
		r / 255,
		g / 255,
		b / 255
	];
	const max = Math.max(rs, gs, bs);
	const min = Math.min(rs, gs, bs);
	const l = (max + min) / 2;
	if (max === min) return [
		0,
		0,
		l
	];
	const d = max - min;
	const s = l > .5 ? d / (2 - max - min) : d / (max + min);
	return [
		(max === rs ? (gs - bs) / d + (gs < bs ? 6 : 0) : max === gs ? (bs - rs) / d + 2 : (rs - gs) / d + 4) * 60,
		s,
		l
	];
}
function hslToRgb([h, s, l]) {
	const k = (n) => (n + h / 30) % 12;
	const a = s * Math.min(l, 1 - l);
	const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
	return [
		f(0) * 255,
		f(8) * 255,
		f(4) * 255
	];
}
function toLab(rgb) {
	const [r, g, b] = rgb.map((c) => c / 255 <= .04045 ? c / 255 / 12.92 : ((c / 255 + .055) / 1.055) ** 2.4);
	const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b);
	const m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b);
	const s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
	return [
		.2104542553 * l + .793617785 * m - .0040720468 * s,
		1.9779984951 * l - 2.428592205 * m + .4505937099 * s,
		.0259040371 * l + .7827717662 * m - .808675766 * s
	];
}
function labToRgb([L, a, b]) {
	const l = (L + .3963377774 * a + .2158037573 * b) ** 3;
	const m = (L - .1055613458 * a - .0638541728 * b) ** 3;
	const s = (L - .0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + .2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - .3413193965 * s,
		-.0041960863 * l - .7034186147 * m + 1.707614701 * s
	].map((c) => (c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055) * 255);
}
/** The colour at `lab`, made greyer until a screen can show it. */
function fromLab([L, a, b]) {
	const light = Math.min(1, Math.max(0, L));
	for (let strength = 1; strength > 0; strength -= .04) {
		const rgb = labToRgb([
			light,
			a * strength,
			b * strength
		]);
		if (rgb.every((c) => c >= -.6 && c <= 255.6)) return rgb.map((c) => Math.min(255, Math.max(0, c)));
	}
	return labToRgb([
		light,
		0,
		0
	]).map((c) => Math.min(255, Math.max(0, c || 0)));
}
/** WCAG contrast ratio between two colours, 1 to 21. */
function contrast(a, b) {
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (light + .05) / (dark + .05);
}
/** `color`, moved towards `toward` until it reads on `background` (at least `min`:1). */
function readable(color, background, toward, min = 4.5) {
	let result = color;
	for (let step = 0; step < 30 && contrast(result, background) < min; step++) result = mix$1(result, toward, .08);
	return result;
}
var WHITE = [
	255,
	255,
	255
];
var BLACK = [
	0,
	0,
	0
];
/** Text that reads on `color`: near-black or white, whichever contrasts with it more. */
function textOn(color) {
	const rgb = parseHex(color);
	return rgb && contrast(rgb, [
		13,
		15,
		19
	]) > contrast(rgb, [
		255,
		255,
		255
	]) ? "#0d0f13" : "#ffffff";
}
/** Text on what's behind it, at least: 4.5 to 1 once the colour is rounded. */
var TEXT_CONTRAST = 4.55;
/** White on a button's fill, at least: 4.5 to 1 once it brightens by 8% when pointed at. */
var FILL_CONTRAST = 5.2;
var DARK_TEXT = [
	228,
	231,
	238
];
var LIGHT_TEXT = [
	27,
	31,
	38
];
/** Their selected rows (--bg-selected). */
var DARK_SELECTED = [
	37,
	43,
	56
];
var LIGHT_SELECTED = [
	225,
	230,
	239
];
/**
* Accent colours to pick from, with where their gradient ends, and a partner: a different
* colour that goes with it, for a second thing shown beside the first (the file count under
* a progress bar).
*/
var ACCENTS$1 = [
	{
		name: "Azure",
		color: "#1fb5ff",
		end: "#4d7cff",
		pair: "#a77bff"
	},
	{
		name: "Blue",
		color: "#4d7cff",
		end: "#8a5cff",
		pair: "#19d7b4"
	},
	{
		name: "Violet",
		color: "#a77bff",
		end: "#e65cff",
		pair: "#1fb5ff"
	},
	{
		name: "Pink",
		color: "#ff4f9a",
		end: "#ff6a45",
		pair: "#1fb5ff"
	},
	{
		name: "Coral",
		color: "#ff6a45",
		end: "#ff9a2e",
		pair: "#19c9b4"
	},
	{
		name: "Amber",
		color: "#ffad1f",
		end: "#ff7a2e",
		pair: "#a77bff"
	},
	{
		name: "Green",
		color: "#2fd07a",
		end: "#14b8a6",
		pair: "#4d7cff"
	},
	{
		name: "Teal",
		color: "#19c9b4",
		end: "#1f9bff",
		pair: "#ff4f9a"
	},
	{
		name: "Graphite",
		color: "#8e97a8",
		end: "#6c7486",
		pair: "#c9cfda"
	}
];
/**
* The graph's lane colours, for each theme: distinct from their neighbours, and readable
* on the background. "safe" is built on the Okabe–Ito colours, which people with the
* common kinds of colour blindness can tell apart.
*/
var LANE_PALETTES = {
	vivid: {
		dark: [
			"#1fb5ff",
			"#ff4f9a",
			"#8ce04a",
			"#ffad1f",
			"#a77bff",
			"#19d7b4",
			"#ff6a45",
			"#ffe24a",
			"#4d7cff",
			"#e65cff",
			"#36e07c",
			"#ff8e3c"
		],
		light: [
			"#0a8bd1",
			"#d72e79",
			"#4b931b",
			"#cf8300",
			"#7a4fe3",
			"#0b9a81",
			"#dc4b26",
			"#a88b00",
			"#2f5ee3",
			"#b33ccc",
			"#17984f",
			"#d4661a"
		]
	},
	soft: {
		dark: [
			"#7cc4e8",
			"#e895b8",
			"#a9cf88",
			"#e3bd78",
			"#b9a3e8",
			"#7fd1c0",
			"#e8a08a",
			"#ddd08a",
			"#8fa5e8",
			"#d49ae3",
			"#86d4a4",
			"#e8b088"
		],
		light: [
			"#4a8fb5",
			"#b5628a",
			"#6a934b",
			"#a7833d",
			"#7c68b3",
			"#4a978a",
			"#b36b56",
			"#958737",
			"#5770b3",
			"#9760a8",
			"#4a996b",
			"#b37d4c"
		]
	},
	safe: {
		dark: [
			"#56b4e9",
			"#e69f00",
			"#19b38a",
			"#f0e442",
			"#cc79a7",
			"#e8702a",
			"#3d93dc",
			"#a0a8b8"
		],
		light: [
			"#2a8cc6",
			"#c28600",
			"#009e73",
			"#9c8f00",
			"#b0588a",
			"#d55e00",
			"#0072b2",
			"#677083"
		]
	}
};
/** The theme's colours for the main branch, the kinds Tributary starts with, and everything else. */
var BRANCH_COLOURS = {
	dark: {
		main: "#ffad1f",
		features: "#1fb5ff",
		fixes: "#ff5a5f",
		releases: "#8ce04a",
		other: "#a77bff"
	},
	light: {
		main: "#cf8300",
		features: "#0a8bd1",
		fixes: "#d6333a",
		releases: "#4b931b",
		other: "#7a4fe3"
	}
};
/** Where an accent's gradient ends, and its partner: as `choices` have them, or worked out. */
function partners(accent, choices) {
	const preset = choices.find((entry) => entry.color === accent.toLowerCase());
	if (preset) return [preset.end, preset.pair];
	const [h, s, l] = rgbToHsl(parseHex(accent));
	return [toHex(hslToRgb([
		(h + 25) % 360,
		s,
		l
	])), toHex(hslToRgb([
		(h + 120) % 360,
		s,
		l
	]))];
}
/** The accent's roles (the CSS variables) for one of Tributary's own themes. */
function accentRoles(accent, theme) {
	const color = parseHex(accent) ?? parseHex("#1fb5ff");
	const [end, pair] = partners(toHex(color), ACCENTS$1).map((hex) => parseHex(hex));
	const onAccent = luminance(mix$1(color, end, .5)) > .5 ? "#0d0f13" : "#ffffff";
	const [background, toward] = theme === "dark" ? [DARK_SELECTED, WHITE] : [LIGHT_SELECTED, BLACK];
	const legible = (rgb) => toHex(readable(rgb, background, toward, TEXT_CONTRAST));
	const text = theme === "dark" ? {
		text: mix$1(color, WHITE, .45),
		soft: mix$1(color, DARK_TEXT, .6),
		strong: mix$1(color, WHITE, .82)
	} : {
		text: mix$1(color, BLACK, .4),
		soft: mix$1(color, LIGHT_TEXT, .48),
		strong: mix$1(color, BLACK, .6)
	};
	return {
		"--accent": toHex(color),
		"--accent-rgb": color.map(Math.round).join(" "),
		"--accent-2": toHex(end),
		"--accent-pair": toHex(pair),
		"--accent-pair-rgb": pair.map(Math.round).join(" "),
		"--on-accent": onAccent,
		"--accent-ink": legible(color),
		"--accent-text": legible(text.text),
		"--accent-fill": toHex(readable(color, WHITE, BLACK, FILL_CONTRAST)),
		"--accent-fill-2": toHex(readable(end, WHITE, BLACK, FILL_CONTRAST)),
		"--accent-soft-text": legible(text.soft),
		"--accent-strong-text": legible(text.strong)
	};
}
// src/lib/themes/channels.ts
var channels = (rgb) => rgb.map(Math.round).join(" ");
/** Roles that are one colour, in several strengths or under another name. */
var TOGETHER = {
	"--shadow": ["--shadow-strong"],
	"--scrim": ["--scrim-soft"],
	"--safe-text": ["--safe-rgb"],
	"--on-check-failure": ["--on-danger"]
};
/** Give `role` a colour (`#rrggbb`), and what goes with it: its channels, and its other strengths. */
function setRole(roles, role, colour) {
	const rgb = parseHex(colour);
	if (!rgb) return;
	for (const name of [role, ...TOGETHER[role] ?? []]) {
		if (name.endsWith("-rgb")) {
			roles[name] = channels(rgb);
			continue;
		}
		const alpha = /^rgba\(.*,\s*([\d.]+)\)$/.exec(roles[name] ?? "")?.[1];
		if (name in roles) roles[name] = alpha ? `rgba(${rgb.map(Math.round).join(", ")}, ${alpha})` : colour;
		if (`${name}-rgb` in roles) roles[`${name}-rgb`] = channels(rgb);
	}
}
/** A role's colour as `#rrggbb`, whichever way it's written. */
function readRole(roles, role) {
	const value = roles[role] ?? roles[`${role}-rgb`] ?? "";
	if (value.startsWith("#")) return value.toLowerCase();
	const parts = value.match(/[\d.]+/g)?.slice(0, 3).map(Number) ?? [];
	if (parts.length < 3) return "#000000";
	return `#${parts.map((part) => Math.round(part).toString(16).padStart(2, "0")).join("")}`;
}
// src/lib/themes/tributary.ts
/** Each role, in the dark theme and the light one. */
var ROLES$1 = {
	"--bg": ["#14161b", "#ffffff"],
	"--bg-rgb": ["20 22 27", "255 255 255"],
	"--bg-panel": ["#1a1d24", "#f5f6f8"],
	"--bg-raised": ["#222631", "#ffffff"],
	"--bg-hover": ["#1c2028", "#eef0f3"],
	"--bg-selected": ["#252b38", "#e1e6ef"],
	"--bg-selected-rgb": ["37 43 56", "225 230 239"],
	"--bg-active": ["#2d3341", "#e3e7ee"],
	"--chrome": ["#101216", "#e6e8ec"],
	"--chrome-raised": ["#15181e", "#eef0f3"],
	"--chrome-hover": ["#171a20", "#dee1e6"],
	"--checker-a": ["#1c1f26", "#e8eaee"],
	"--checker-b": ["#171a20", "#f6f7f9"],
	"--border": ["#282d38", "#dde0e6"],
	"--border-strong": ["#353b48", "#c8cdd6"],
	"--border-hover": ["#4a5162", "#a9b0bc"],
	"--text": ["#e4e7ee", "#1b1f26"],
	"--text-secondary": ["#aab1bf", "#464e5c"],
	"--text-muted": ["#9aa1ad", "#535b6b"],
	"--text-faint": ["#8b92a3", "#5f6778"],
	"--scrollbar": ["rgba(88, 97, 116, 0.6)", "rgba(120, 128, 145, 0.45)"],
	"--scrollbar-hover": ["rgba(110, 120, 140, 0.75)", "rgba(95, 103, 120, 0.6)"],
	"--overlay-rgb": ["255 255 255", "0 0 0"],
	"--shadow": ["rgba(0, 0, 0, 0.45)", "rgba(25, 32, 45, 0.16)"],
	"--shadow-strong": ["rgba(0, 0, 0, 0.55)", "rgba(25, 32, 45, 0.24)"],
	"--scrim": ["rgba(8, 9, 12, 0.6)", "rgba(25, 30, 40, 0.32)"],
	"--scrim-soft": ["rgba(8, 9, 12, 0.45)", "rgba(25, 30, 40, 0.22)"],
	"--sunken": ["rgba(0, 0, 0, 0.12)", "rgba(0, 0, 0, 0.025)"],
	"--knob": ["#cfd5e0", "#7d8594"],
	"--on-bright": ["#0d0f13", "#0d0f13"],
	"--on-lane": ["#0d0f13", "#ffffff"],
	"--on-lane-rgb": ["13 15 19", "255 255 255"],
	"--on-danger": ["#0d0f13", "#ffffff"],
	"--graph-ring": ["#ffffff", "#1b1f26"],
	"--logo-ink": ["#ffffff", "#141a26"],
	"--logo-tile-top": ["#1c2333", "#ffffff"],
	"--logo-tile-bottom": ["#0b0e14", "#e5eaf2"],
	"--match": ["#ffd23f", "#c99700"],
	"--accent": ["#1fb5ff", "#1fb5ff"],
	"--accent-rgb": ["31 181 255", "31 181 255"],
	"--accent-2": ["#4d7cff", "#4d7cff"],
	"--accent-fill": ["#136e9b", "#136e9b"],
	"--accent-fill-2": ["#3c61c7", "#3c61c7"],
	"--on-accent-fill": ["#ffffff", "#ffffff"],
	"--accent-pair": ["#a77bff", "#a77bff"],
	"--accent-pair-rgb": ["167 123 255", "167 123 255"],
	"--on-accent": ["#ffffff", "#ffffff"],
	"--accent-ink": ["#1fb5ff", "#0e6d9b"],
	"--accent-text": ["#8fd8ff", "#0f6da0"],
	"--accent-soft-text": ["#a9dcf7", "#1b6690"],
	"--accent-strong-text": ["#d6efff", "#0b4c70"],
	"--info": ["#1fb5ff", "#0a8bd1"],
	"--info-rgb": ["31 181 255", "10 139 209"],
	"--info-text": ["#a9dcf7", "#1b6690"],
	"--info-strong-text": ["#d6efff", "#0b4c70"],
	"--danger": ["#ff5c6c", "#d63040"],
	"--danger-rgb": ["255 92 108", "214 48 64"],
	"--danger-text": ["#ffb3bb", "#a3202d"],
	"--danger-strong-text": ["#ff8a96", "#c32a39"],
	"--danger-bright-text": ["#ffd5da", "#8a1a25"],
	"--danger-solid": ["#cf2f3c", "#d63040"],
	"--danger-solid-hover": ["#d9363f", "#bf2534"],
	"--on-danger-solid": ["#ffffff", "#ffffff"],
	"--warning": ["#ffad1f", "#d68000"],
	"--warning-rgb": ["255 173 31", "214 128 0"],
	"--warning-text": ["#ffc966", "#93570a"],
	"--warning-soft-text": ["#ffd48a", "#875008"],
	"--warning-strong-text": ["#ffe2ad", "#6b4006"],
	"--notice": ["#f0b44c", "#c98a12"],
	"--notice-rgb": ["240 180 76", "214 150 30"],
	"--notice-text": ["#f3d29b", "#7a5308"],
	"--success": ["#36e07c", "#189e52"],
	"--success-rgb": ["54 224 124", "24 158 82"],
	"--success-text": ["#b8f5cf", "#136b39"],
	"--success-strong-text": ["#d8fbe6", "#0d4f29"],
	"--check-pending": ["#ffad1f", "#d68000"],
	"--check-pending-rgb": ["255 173 31", "214 128 0"],
	"--on-check-pending": ["#0d0f13", "#0d0f13"],
	"--check-success": ["#36e07c", "#189e52"],
	"--check-success-rgb": ["54 224 124", "24 158 82"],
	"--on-check-success": ["#0d0f13", "#0d0f13"],
	"--check-failure": ["#ff5c6c", "#d63040"],
	"--check-failure-rgb": ["255 92 108", "214 48 64"],
	"--on-check-failure": ["#0d0f13", "#ffffff"],
	"--safe-rgb": ["140 224 74", "80 150 20"],
	"--safe-text": ["#a9e57b", "#3b7010"],
	"--added": ["#36e07c", "#189e52"],
	"--added-rgb": ["54 224 124", "24 158 82"],
	"--added-number": ["#5fbf86", "#267549"],
	"--removed": ["#ff5c6c", "#d63040"],
	"--removed-rgb": ["255 92 108", "214 48 64"],
	"--removed-number": ["#cc7a83", "#a44a55"],
	"--added-ink": ["#36e07c", "#106b38"],
	"--modified-ink": ["#ffad1f", "#875100"],
	"--deleted-ink": ["#ff7381", "#a92633"],
	"--purple": ["#a77bff", "#7a4ce3"],
	"--purple-rgb": ["167 123 255", "122 76 227"],
	"--kind-code": ["#3987e5", "#2a78d6"],
	"--kind-art": ["#d95926", "#eb6834"],
	"--kind-levels": ["#199e70", "#1baf7a"],
	"--kind-audio": ["#c98500", "#eda100"],
	"--kind-other": ["#596071", "#a3a9b5"],
	"--team-other": ["#596071", "#a3a9b5"],
	"--syntax-keyword": ["#c792ea", "#a626a4"],
	"--syntax-string": ["#a5d98a", "#2e7a31"],
	"--syntax-number": ["#f0a36e", "#ae5009"],
	"--syntax-comment": ["#8992a1", "#616774"],
	"--syntax-function": ["#6cb6ff", "#1d5fd1"],
	"--syntax-type": ["#e8c47a", "#8a5a00"],
	"--syntax-attribute": ["#5ccfe6", "#0e7685"],
	"--syntax-tag": ["#ff7b8a", "#c62d42"],
	"--teal": ["#19d7b4", "#00957f"],
	"--teal-rgb": ["25 215 180", "0 149 127"],
	"--pink-rgb": ["255 79 154", "230 60 130"]
};
/** The roles that change when lines added and removed are blue and orange. */
var BLUE_ORANGE = {
	"--added": ["#4aa3ff", "#0969da"],
	"--added-rgb": ["74 163 255", "9 105 218"],
	"--added-number": ["#75abe0", "#3468a6"],
	"--removed": ["#ff8f2e", "#c25100"],
	"--removed-rgb": ["255 143 46", "194 81 0"],
	"--removed-number": ["#d29a66", "#8e5a34"],
	"--added-ink": ["#55a9ff", "#0757b5"]
};
var column = (roles, theme) => Object.fromEntries(Object.entries(roles).map(([role, both]) => [role, both[theme === "dark" ? 0 : 1]]));
var TRIBUTARY = {
	dark: column(ROLES$1, "dark"),
	light: column(ROLES$1, "light")
};
var TRIBUTARY_BLUE_ORANGE = {
	dark: column(BLUE_ORANGE, "dark"),
	light: column(BLUE_ORANGE, "light")
};
// src/lib/themes/catppuccin.ts
var FLAVOURS = [
	"latte",
	"frappe",
	"macchiato",
	"mocha"
];
/** The palettes, version 1.8.0: each colour in Latte, Frappé, Macchiato and Mocha. */
var PALETTE = {
	rosewater: [
		"#dc8a78",
		"#f2d5cf",
		"#f4dbd6",
		"#f5e0dc"
	],
	flamingo: [
		"#dd7878",
		"#eebebe",
		"#f0c6c6",
		"#f2cdcd"
	],
	pink: [
		"#ea76cb",
		"#f4b8e4",
		"#f5bde6",
		"#f5c2e7"
	],
	mauve: [
		"#8839ef",
		"#ca9ee6",
		"#c6a0f6",
		"#cba6f7"
	],
	red: [
		"#d20f39",
		"#e78284",
		"#ed8796",
		"#f38ba8"
	],
	maroon: [
		"#e64553",
		"#ea999c",
		"#ee99a0",
		"#eba0ac"
	],
	peach: [
		"#fe640b",
		"#ef9f76",
		"#f5a97f",
		"#fab387"
	],
	yellow: [
		"#df8e1d",
		"#e5c890",
		"#eed49f",
		"#f9e2af"
	],
	green: [
		"#40a02b",
		"#a6d189",
		"#a6da95",
		"#a6e3a1"
	],
	teal: [
		"#179299",
		"#81c8be",
		"#8bd5ca",
		"#94e2d5"
	],
	sky: [
		"#04a5e5",
		"#99d1db",
		"#91d7e3",
		"#89dceb"
	],
	sapphire: [
		"#209fb5",
		"#85c1dc",
		"#7dc4e4",
		"#74c7ec"
	],
	blue: [
		"#1e66f5",
		"#8caaee",
		"#8aadf4",
		"#89b4fa"
	],
	lavender: [
		"#7287fd",
		"#babbf1",
		"#b7bdf8",
		"#b4befe"
	],
	text: [
		"#4c4f69",
		"#c6d0f5",
		"#cad3f5",
		"#cdd6f4"
	],
	subtext1: [
		"#5c5f77",
		"#b5bfe2",
		"#b8c0e0",
		"#bac2de"
	],
	subtext0: [
		"#6c6f85",
		"#a5adce",
		"#a5adcb",
		"#a6adc8"
	],
	overlay2: [
		"#7c7f93",
		"#949cbb",
		"#939ab7",
		"#9399b2"
	],
	overlay1: [
		"#8c8fa1",
		"#838ba7",
		"#8087a2",
		"#7f849c"
	],
	overlay0: [
		"#9ca0b0",
		"#737994",
		"#6e738d",
		"#6c7086"
	],
	surface2: [
		"#acb0be",
		"#626880",
		"#5b6078",
		"#585b70"
	],
	surface1: [
		"#bcc0cc",
		"#51576d",
		"#494d64",
		"#45475a"
	],
	surface0: [
		"#ccd0da",
		"#414559",
		"#363a4f",
		"#313244"
	],
	base: [
		"#eff1f5",
		"#303446",
		"#24273a",
		"#1e1e2e"
	],
	mantle: [
		"#e6e9ef",
		"#292c3c",
		"#1e2030",
		"#181825"
	],
	crust: [
		"#dce0e8",
		"#232634",
		"#181926",
		"#11111b"
	]
};
var paletteOf = (flavour) => Object.fromEntries(Object.entries(PALETTE).map(([name, colours]) => [name, colours[FLAVOURS.indexOf(flavour)]]));
/** The accents to choose from, by Catppuccin's names for them: the first is the usual one. */
var ACCENTS = [
	{
		name: "Mauve",
		color: "mauve",
		end: "blue",
		pair: "teal"
	},
	{
		name: "Blue",
		color: "blue",
		end: "lavender",
		pair: "teal"
	},
	{
		name: "Pink",
		color: "pink",
		end: "mauve",
		pair: "teal"
	},
	{
		name: "Red",
		color: "red",
		end: "peach",
		pair: "teal"
	},
	{
		name: "Peach",
		color: "peach",
		end: "yellow",
		pair: "mauve"
	},
	{
		name: "Yellow",
		color: "yellow",
		end: "peach",
		pair: "mauve"
	},
	{
		name: "Green",
		color: "green",
		end: "teal",
		pair: "mauve"
	},
	{
		name: "Teal",
		color: "teal",
		end: "sky",
		pair: "mauve"
	},
	{
		name: "Lavender",
		color: "lavender",
		end: "mauve",
		pair: "teal"
	}
];
function catppuccinAccents(flavour) {
	const p = paletteOf(flavour);
	return ACCENTS.map(({ name, color, end, pair }) => ({
		name,
		color: p[color],
		end: p[end],
		pair: p[pair]
	}));
}
var rgb$1 = (hex) => parseHex(hex);
var mix = (a, b, amount) => toHex(mix$1(rgb$1(a), rgb$1(b), amount));
/** `colour`, moved towards `toward` until it reads at `min` on all of `on`. */
function legible(colour, on, toward, min) {
	let result = colour;
	for (let step = 1; step <= 60 && on.some((behind) => contrast(rgb$1(result), rgb$1(behind)) < min); step++) result = mix(colour, toward, step / 60);
	return result;
}
/** What the window, its panels, menus, rows and tabs are filled with, and the text on them. */
function neutrals(p, dark) {
	const raised = dark ? mix(p.base, p.surface0, .75) : mix(p.base, "#ffffff", .55);
	const hover = mix(p.base, p.surface0, dark ? .45 : .4);
	const selected = dark ? mix(p.base, p.surface1, .62) : mix(p.base, p.surface0, .75);
	const chromeRaised = mix(p.crust, p.mantle, dark ? .6 : .5);
	const surfaces = [
		p.base,
		p.mantle,
		raised,
		hover,
		selected,
		p.crust,
		chromeRaised
	];
	const toward = dark ? "#ffffff" : mix(p.text, "#000000", .75);
	return {
		surfaces,
		roles: {
			"--bg": p.base,
			"--bg-panel": p.mantle,
			"--bg-raised": raised,
			"--bg-hover": hover,
			"--bg-selected": selected,
			"--bg-active": dark ? mix(p.base, p.surface1, .9) : p.surface0,
			"--chrome": p.crust,
			"--chrome-raised": chromeRaised,
			"--chrome-hover": dark ? p.mantle : mix(p.crust, p.surface0, .6),
			"--checker-a": hover,
			"--checker-b": p.mantle,
			"--border": dark ? mix(p.base, p.surface0, .9) : p.surface0,
			"--border-strong": p.surface1,
			"--border-hover": p.surface2,
			"--text": legible(p.text, surfaces, toward, 6.3),
			"--text-secondary": legible(p.subtext1, surfaces, toward, 5.5),
			"--text-muted": legible(p.subtext0, surfaces, toward, 4.95),
			"--text-faint": legible(p.overlay2, surfaces, toward, 4.55),
			"--knob": dark ? p.text : p.overlay1,
			"--on-bright": dark ? p.crust : "#0d0f13",
			"--on-lane": dark ? p.crust : "#ffffff",
			"--on-danger": dark ? p.crust : "#ffffff",
			"--graph-ring": dark ? "#ffffff" : p.text,
			"--match": p.yellow,
			"--kind-other": p.overlay0,
			"--team-other": p.overlay0
		}
	};
}
/** The accent's roles: pastel buttons with dark words on them, or in Latte deep ones with white words. */
function accentOf(accent, flavour, p, ink) {
	const dark = flavour !== "latte";
	const [end, pair] = partners(accent, catppuccinAccents(flavour));
	const words = dark ? p.crust : "#ffffff";
	const fill = (colour) => toHex(readable(rgb$1(colour), rgb$1(words), dark ? WHITE : BLACK, FILL_CONTRAST));
	const away = dark ? "#ffffff" : "#000000";
	return {
		"--accent": accent,
		"--accent-2": end,
		"--accent-pair": pair,
		"--accent-fill": fill(accent),
		"--accent-fill-2": fill(end),
		"--on-accent-fill": words,
		"--on-accent": textOn(mix(accent, end, .5)),
		"--accent-ink": ink(accent),
		"--accent-text": ink(mix(accent, away, dark ? .3 : .2), 5),
		"--accent-soft-text": ink(mix(accent, p.text, .5)),
		"--accent-strong-text": ink(mix(accent, away, .5), 6)
	};
}
/** One of Catppuccin's themes, with `accent` (`#rrggbb`) in place of its own when given. */
function catppuccin(flavour, accent, blueOrange) {
	const p = paletteOf(flavour);
	const dark = flavour !== "latte";
	const away = dark ? "#ffffff" : "#000000";
	const { roles: plain, surfaces } = neutrals(p, dark);
	const ink = (colour, min = 4.55, extra = []) => legible(colour, [...surfaces, ...extra], away, min);
	const count = (colour, tint = colour) => ink(colour, 4.55, surfaces.map((surface) => mix(surface, tint, .13)));
	const [added, removed] = blueOrange ? [p.blue, p.peach] : [p.green, p.red];
	const deepRed = (min) => dark ? p.red : legible(p.red, ["#ffffff"], "#000000", min);
	const code = (colour) => ink(colour, 4.5);
	const given = {
		...plain,
		...accentOf(accent ?? p.mauve, flavour, p, ink),
		"--info": p.sapphire,
		"--info-text": ink(mix(p.sapphire, p.text, .4)),
		"--info-strong-text": ink(mix(p.sapphire, away, .5), 6),
		"--danger": p.red,
		"--danger-text": ink(mix(p.red, away, dark ? .35 : .2)),
		"--danger-strong-text": ink(p.red),
		"--danger-bright-text": ink(mix(p.red, away, .5)),
		"--danger-solid": deepRed(5.4),
		"--danger-solid-hover": dark ? p.maroon : deepRed(6.4),
		"--on-danger-solid": dark ? p.crust : "#ffffff",
		"--warning": p.peach,
		"--warning-text": ink(p.peach),
		"--warning-soft-text": ink(mix(p.peach, p.text, .3)),
		"--warning-strong-text": ink(mix(p.peach, away, .45)),
		"--notice": p.yellow,
		"--notice-text": ink(mix(p.yellow, p.text, .3)),
		"--success": p.green,
		"--success-text": ink(mix(p.green, p.text, .3)),
		"--success-strong-text": ink(mix(p.green, away, .4)),
		"--safe-text": ink(p.green),
		"--check-pending": p.peach,
		"--check-success": p.green,
		"--check-failure": p.red,
		"--on-check-pending": textOn(p.peach),
		"--on-check-success": textOn(p.green),
		"--on-check-failure": textOn(p.red),
		"--added": added,
		"--added-number": ink(mix(added, p.overlay2, .35)),
		"--added-ink": count(added),
		"--removed": removed,
		"--removed-number": ink(mix(removed, p.overlay2, .35)),
		"--modified-ink": count(p.peach),
		"--deleted-ink": count(p.red),
		"--purple": p.mauve,
		"--teal": p.teal,
		"--syntax-keyword": code(p.mauve),
		"--syntax-string": code(p.green),
		"--syntax-number": code(p.peach),
		"--syntax-comment": plain["--text-faint"],
		"--syntax-function": code(p.blue),
		"--syntax-type": code(p.yellow),
		"--syntax-attribute": code(p.sky),
		"--syntax-tag": code(p.red),
		"--kind-code": p.blue,
		"--kind-art": p.peach,
		"--kind-levels": p.teal,
		"--kind-audio": p.yellow
	};
	const roles = { ...TRIBUTARY[dark ? "dark" : "light"] };
	for (const [role, colour] of Object.entries(given)) setRole(roles, role, colour);
	roles["--safe-rgb"] = channels(rgb$1(p.green));
	roles["--pink-rgb"] = channels(rgb$1(p.pink));
	const lanes = [
		p.blue,
		p.pink,
		p.green,
		p.peach,
		p.mauve,
		p.teal,
		p.maroon,
		p.yellow,
		p.sapphire,
		p.flamingo,
		p.sky,
		p.lavender
	];
	return {
		dark,
		roles,
		lanes,
		branches: {
			main: p.yellow,
			features: p.blue,
			fixes: p.red,
			releases: p.green,
			other: p.mauve
		},
		avatars: lanes.map((colour) => toHex(readable(rgb$1(colour), rgb$1(roles["--on-bright"]), WHITE, 4.6)))
	};
}
// src/lib/themes/builtIn.ts
/** In the order they're listed: light ones, then dark ones. */
var BUILT_IN = [
	{
		id: "tributary-light",
		name: "Tributary Light",
		dark: false
	},
	{
		id: "catppuccin-latte",
		name: "Latte",
		by: "Catppuccin",
		dark: false
	},
	{
		id: "tributary-dark",
		name: "Tributary Dark",
		dark: true
	},
	{
		id: "catppuccin-frappe",
		name: "Frappé",
		by: "Catppuccin",
		dark: true
	},
	{
		id: "catppuccin-macchiato",
		name: "Macchiato",
		by: "Catppuccin",
		dark: true
	},
	{
		id: "catppuccin-mocha",
		name: "Mocha",
		by: "Catppuccin",
		dark: true
	}
];
var builtIn = (id) => BUILT_IN.find((theme) => theme.id === id);
var flavourOf = (id) => id.startsWith("catppuccin-") ? id.slice(11) : null;
/** The accents that go with a theme. */
function accentsOf(id) {
	const flavour = flavourOf(id);
	return flavour ? catppuccinAccents(flavour) : ACCENTS$1;
}
function tributary(theme, accent, diffColors) {
	return {
		dark: theme === "dark",
		roles: {
			...TRIBUTARY[theme],
			...diffColors === "blue-orange" ? TRIBUTARY_BLUE_ORANGE[theme] : {},
			...accentRoles(accent, theme)
		},
		lanes: LANE_PALETTES.vivid[theme],
		branches: BRANCH_COLOURS[theme],
		avatars: LANE_PALETTES.vivid.dark
	};
}
/** Worked out once for each accent: Catppuccin's text is moved step by step until it reads. */
var known = /* @__PURE__ */ new Map();
/** A built-in theme's colours, with `accent` in place of its own when given. */
function builtInLook(id, accent, diffColors) {
	const key = `${id} ${accent ?? ""} ${diffColors}`;
	let look = known.get(key);
	if (!look) {
		const flavour = flavourOf(id);
		look = flavour ? catppuccin(flavour, accent, diffColors === "blue-orange") : tributary(builtIn(id).dark ? "dark" : "light", accent ?? "#1fb5ff", diffColors);
		if (known.size > 60) known.clear();
		known.set(key, look);
	}
	return look;
}
[
	{
		id: "window",
		roles: [
			"--bg",
			"--bg-panel",
			"--bg-raised",
			"--bg-hover",
			"--bg-selected",
			"--bg-active",
			"--chrome",
			"--chrome-raised",
			"--chrome-hover",
			"--border",
			"--border-strong",
			"--border-hover",
			"--scrollbar",
			"--scrollbar-hover",
			"--sunken",
			"--shadow",
			"--scrim",
			"--checker-a",
			"--checker-b"
		]
	},
	{
		id: "text",
		roles: [
			"--text",
			"--text-secondary",
			"--text-muted",
			"--text-faint"
		]
	},
	{
		id: "accent",
		roles: [
			"--accent",
			"--accent-2",
			"--accent-fill",
			"--accent-fill-2",
			"--on-accent-fill",
			"--on-accent",
			"--accent-ink",
			"--accent-text",
			"--accent-strong-text",
			"--accent-pair",
			"--knob"
		]
	},
	{
		id: "graph",
		roles: [
			"--lane-main",
			...Array.from({ length: 12 }, (_, index) => `--lane-${index}`),
			"--graph-ring",
			"--on-lane",
			"--on-bright",
			"--match"
		]
	},
	{
		id: "lines",
		roles: [
			"--added",
			"--removed",
			"--added-number",
			"--removed-number",
			"--added-ink",
			"--modified-ink",
			"--deleted-ink"
		]
	},
	{
		id: "code",
		roles: [
			"--syntax-keyword",
			"--syntax-string",
			"--syntax-number",
			"--syntax-comment",
			"--syntax-function",
			"--syntax-type",
			"--syntax-attribute",
			"--syntax-tag"
		]
	},
	{
		id: "checks",
		roles: [
			"--check-pending",
			"--check-success",
			"--check-failure",
			"--on-check-pending",
			"--on-check-success",
			"--on-check-failure"
		]
	},
	{
		id: "messages",
		roles: [
			"--info",
			"--info-text",
			"--info-strong-text",
			"--notice",
			"--notice-text",
			"--warning",
			"--warning-text",
			"--warning-soft-text",
			"--warning-strong-text",
			"--danger",
			"--danger-text",
			"--danger-bright-text",
			"--danger-strong-text",
			"--danger-solid",
			"--danger-solid-hover",
			"--on-danger-solid",
			"--success",
			"--success-text",
			"--success-strong-text",
			"--safe-text",
			"--purple",
			"--pink"
		]
	},
	{
		id: "team",
		roles: [
			"--kind-code",
			"--kind-art",
			"--kind-levels",
			"--kind-audio",
			"--kind-other",
			"--team-other"
		]
	}
].flatMap((group) => group.roles);
/** The few the rest follow, each with the role that has its colour. */
var MAIN_COLOURS = [
	{
		id: "background",
		role: "--bg"
	},
	{
		id: "text",
		role: "--text"
	},
	{
		id: "accent",
		role: "--accent"
	},
	{
		id: "added",
		role: "--success"
	},
	{
		id: "removed",
		role: "--danger"
	},
	{
		id: "warnings",
		role: "--warning"
	}
];
/** What most text can be on: the window and its panels, menus and cards, rows pointed at or selected, and tabs. */
var SURFACES = [
	"--bg",
	"--bg-panel",
	"--bg-raised",
	"--bg-hover",
	"--bg-selected",
	"--chrome",
	"--chrome-raised"
];
/** Text, and the colours it's read on. */
var READ_ON = {
	...Object.fromEntries([
		"--text",
		"--text-secondary",
		"--text-muted",
		"--text-faint",
		"--accent-ink",
		"--accent-text",
		"--accent-soft-text",
		"--accent-strong-text",
		"--info-text",
		"--info-strong-text",
		"--danger-text",
		"--danger-strong-text",
		"--danger-bright-text",
		"--warning-text",
		"--warning-soft-text",
		"--warning-strong-text",
		"--notice-text",
		"--success-text",
		"--success-strong-text",
		"--safe-text",
		"--added-ink",
		"--modified-ink",
		"--deleted-ink",
		"--added-number",
		"--removed-number",
		"--syntax-keyword",
		"--syntax-string",
		"--syntax-number",
		"--syntax-comment",
		"--syntax-function",
		"--syntax-type",
		"--syntax-attribute",
		"--syntax-tag",
		"--purple",
		"--pink"
	].map((role) => [role, SURFACES])),
	"--on-accent-fill": ["--accent-fill", "--accent-fill-2"],
	"--on-danger-solid": ["--danger-solid", "--danger-solid-hover"],
	"--on-check-pending": ["--check-pending"],
	"--on-check-success": ["--check-success"],
	"--on-check-failure": ["--check-failure"]
};
// src/lib/themes/follow.ts
var rgb = (hex) => parseHex(hex);
/** Whether white reads better on `background` than black: a dark theme's. */
var isDark = (background) => luminance(rgb(background)) < .18;
/** The greys, and what else sits between the background and the text. */
var NEUTRALS = [
	"--bg",
	"--bg-panel",
	"--bg-raised",
	"--bg-hover",
	"--bg-selected",
	"--bg-active",
	"--chrome",
	"--chrome-raised",
	"--chrome-hover",
	"--checker-a",
	"--checker-b",
	"--border",
	"--border-strong",
	"--border-hover",
	"--text",
	"--text-secondary",
	"--text-muted",
	"--text-faint",
	"--scrollbar",
	"--scrollbar-hover",
	"--kind-other",
	"--team-other"
];
/** What a dark and a light theme have the other way round: Tributary's own of the new kind. */
var BY_KIND = [
	"--overlay-rgb",
	"--shadow",
	"--shadow-strong",
	"--scrim",
	"--scrim-soft",
	"--sunken",
	"--knob",
	"--graph-ring",
	"--logo-ink",
	"--logo-tile-top",
	"--logo-tile-bottom"
];
/** The colours that turn with each main colour, but for the accent's (which are worked out with it). */
var FAMILIES = {
	added: {
		role: "--success",
		roles: [
			"--success",
			"--success-text",
			"--success-strong-text",
			"--safe-text",
			"--check-success"
		],
		diff: [
			"--added",
			"--added-number",
			"--added-ink"
		]
	},
	removed: {
		role: "--danger",
		roles: [
			"--danger",
			"--danger-text",
			"--danger-strong-text",
			"--danger-bright-text",
			"--danger-solid",
			"--danger-solid-hover",
			"--check-failure",
			"--deleted-ink"
		],
		diff: ["--removed", "--removed-number"]
	},
	warnings: {
		role: "--warning",
		roles: [
			"--warning",
			"--warning-text",
			"--warning-soft-text",
			"--warning-strong-text",
			"--notice",
			"--notice-text",
			"--check-pending",
			"--modified-ink"
		],
		diff: []
	}
};
/** Text for `background` when the theme's own no longer reads on it: the usual one for a light or dark theme. */
function textFor(text, background) {
	return contrast(rgb(text), rgb(background)) >= 7 ? text : TRIBUTARY[isDark(background) ? "dark" : "light"]["--text"];
}
/** A colour's place between one background and text, as the same place between two others. */
function between(from, to, turned) {
	const [b0, t0] = from;
	const [b1, t1] = to;
	return (colour) => {
		const lab = toLab(rgb(colour));
		let place = (lab[0] - b0[0]) / (t0[0] - b0[0] || 1);
		const tint = [1, 2].map((i) => lab[i] - (b0[i] + place * (t0[i] - b0[i])));
		if (turned) place = Math.abs(place);
		return toHex(fromLab([b1[0] + place * (t1[0] - b1[0]), ...[1, 2].map((i) => b1[i] + place * (t1[i] - b1[i]) + tint[i - 1])]));
	};
}
/** `colour` turned from `from`'s hue to `to`'s, as much stronger or paler as `to` is. */
function turn(colour, from, to, text) {
	if (colour === from) return to;
	const [lab, a, b] = [
		colour,
		from,
		to
	].map((hex) => toLab(rgb(hex)));
	const chroma = (x) => Math.hypot(x[1], x[2]);
	const hue = (x) => Math.atan2(x[2], x[1]);
	const grey = chroma(a) < .02;
	const angle = grey ? hue(b) : hue(lab) + hue(b) - hue(a);
	const strength = grey ? chroma(b) : Math.min(chroma(lab) * (chroma(b) / chroma(a)), .37);
	return toHex(fromLab([
		text ? lab[0] : lab[0] + b[0] - a[0],
		strength * Math.cos(angle),
		strength * Math.sin(angle)
	]));
}
/** `role`'s lowest contrast with what it's read on. */
function lowest(roles, role) {
	return Math.min(...(READ_ON[role] ?? []).map((behind) => contrast(rgb(readRole(roles, role)), rgb(readRole(roles, behind)))));
}
/** `colour`, lighter or darker by as little as makes it stand out from all of `behind`, by `min` to 1. It keeps its hue. */
function apartFrom(colour, behind, lighter, min) {
	const [lightness, a, b] = toLab(colour);
	const at = (value) => rgb(toHex(fromLab([
		value,
		a,
		b
	])));
	const enough = (value) => behind.every((on) => contrast(at(value), on) >= min);
	let [near, far] = [lightness, lighter ? 1 : 0];
	for (let step = 0; step < 12; step++) {
		const middle = (near + far) / 2;
		if (enough(middle)) far = middle;
		else near = middle;
	}
	return at(far);
}
/**
* `role`'s colour in `roles`, moved until it reads on all it's on, at `min` to 1 (or as near as
* it gets): lighter or darker, whichever takes the smaller step, unless only one is enough.
*/
function madeReadable(roles, role, min = 4.5) {
	const colour = readRole(roles, role);
	if (lowest(roles, role) >= min) return colour;
	const behind = READ_ON[role].map((name) => rgb(readRole(roles, name)));
	const towards = (lighter) => {
		const result = apartFrom(rgb(colour), behind, lighter, min);
		const reads = Math.min(...behind.map((on) => contrast(result, on)));
		return {
			hex: toHex(result),
			reads,
			moved: Math.abs(toLab(result)[0] - toLab(rgb(colour))[0])
		};
	};
	const [up, down] = [towards(true), towards(false)];
	if (up.reads >= min && down.reads >= min) return up.moved <= down.moved ? up.hex : down.hex;
	return up.reads >= down.reads ? up.hex : down.hex;
}
/** The text, near-black or white, that reads better on most of `colours`. */
function readsOnMost(colours) {
	return colours.filter((colour) => textOn(colour) === "#0d0f13").length * 2 >= colours.length ? "#0d0f13" : "#ffffff";
}
/** `look` with its main colours changed to `main`, and the rest following. The accent is in it already. */
function follow(look, main, blueOrange) {
	const { background, text } = main;
	const families = [
		"added",
		"removed",
		"warnings"
	].filter((family) => main[family]);
	if (!background && !text && families.length === 0) return look;
	const roles = { ...look.roles };
	let { dark, lanes, branches } = look;
	if (background || text) {
		const [oldBg, oldText] = [readRole(roles, "--bg"), readRole(roles, "--text")];
		const newBg = background ?? oldBg;
		const newText = text ?? textFor(oldText, newBg);
		dark = isDark(newBg);
		const turned = dark !== look.dark;
		const place = between([toLab(rgb(oldBg)), toLab(rgb(oldText))], [toLab(rgb(newBg)), toLab(rgb(newText))], turned);
		for (const role of NEUTRALS) setRole(roles, role, place(readRole(look.roles, role)));
		setRole(roles, "--bg", newBg);
		setRole(roles, "--text", newText);
		if (turned) for (const role of BY_KIND) roles[role] = TRIBUTARY[dark ? "dark" : "light"][role];
		const apart = (colour) => {
			const min = Math.min(2.2, contrast(rgb(colour), rgb(oldBg)));
			return contrast(rgb(colour), rgb(newBg)) >= min ? colour : toHex(apartFrom(rgb(colour), [rgb(newBg)], dark, min));
		};
		lanes = lanes.map(apart);
		branches = Object.fromEntries(Object.entries(branches).map(([kind, colour]) => [kind, apart(colour)]));
		if (turned) setRole(roles, "--on-lane", readsOnMost([branches.main, ...lanes]));
	}
	for (const family of families) {
		const { role: from, roles: with_, diff } = FAMILIES[family];
		for (const role of [...with_, ...blueOrange ? [] : diff]) setRole(roles, role, turn(readRole(look.roles, role), look.roles[from], main[family], role in READ_ON));
	}
	for (const role of Object.keys(READ_ON)) {
		if (role === "--text" && text) continue;
		const min = Math.min(4.5, lowest(look.roles, role));
		if (lowest(roles, role) >= min) continue;
		if (role.startsWith("--on-")) setRole(roles, role, textOn(readRole(roles, READ_ON[role][0])));
		if (lowest(roles, role) < min) setRole(roles, role, madeReadable(roles, role, min));
	}
	return {
		...look,
		dark,
		roles,
		lanes,
		branches
	};
}
MAIN_COLOURS.map((colour) => colour.id);
/** `name`, or if one of `themes` has it, the first of "name 2", "name 3" that none has. */
function unusedName(name, themes) {
	const taken = new Set(themes.map((theme) => theme.name));
	const start = name.replace(/ \d{1,2}$/, "").slice(0, 36);
	let next = name;
	for (let count = 2; taken.has(next); count++) next = `${start} ${count}`;
	return next;
}
// src/lib/themes/text.ts
/** The ending of a theme's file (src-tauri/src/theme_files.rs has it too). */
var THEME_FILE = "tributary-theme";
/** Which way of writing themes this is: a higher number is a newer Tributary's. */
var FORMAT = 1;
/** What a theme's file is called: its name, without what a file's name can't have. */
function themeFileName(name) {
	return `${name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, "-").replace(/^[\s.]+|[\s.]+$/g, "").replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, "$1 theme") || "Theme"}.${THEME_FILE}`;
}
/** The theme as text. Which colours are set aside for now is left out: that's about your settings, not the theme. */
function themeText({ name, start, main, set }) {
	const colours = Object.fromEntries(Object.entries(set).map(([role, colour]) => [role.replace(/^--/, ""), colour]));
	return `${JSON.stringify({
		tributaryTheme: FORMAT,
		name,
		startedFrom: start,
		main,
		colours
	}, null, 2)}\n`;
}
// src/lib/themes/site.ts
/** The colours of a theme made on the website: only its main ones can be changed there. */
var ownLook = ({ start, main }) => follow(builtInLook(start, main.accent, "green-red"), main, false);
/** `colour` for words on `background`: moved towards `text` by as little as makes it read. */
function asText(colour, background, text) {
	const [from, behind, towards] = [
		colour,
		background,
		text
	].map((hex) => parseHex(hex));
	return toHex(readable(from, behind, towards));
}
export { BUILT_IN, MAIN_COLOURS, accentsOf, asText, builtIn, builtInLook, ownLook, themeFileName, themeText, unusedName };
