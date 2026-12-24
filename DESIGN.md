# DESIGN.md: narrative graph and structured note-taking application

> **Alignment.** This is a visual-design recommendation aligned to `spec:node-graph@v1` and `ctr:graph@v1` and the confirmed tree `node-graph`. Where older assumptions conflicted with the spec, the conflicting parts were removed. The spec governs. This file governs visual tokens, layout, and component anatomy only.

## 1. System overview and aesthetic direction

### Product context
A local-first Progressive Web App workspace. This document calls the app a PWA. It supports structured note-taking, worldbuilding, and narrative architecture. It presents one Project. One Project is one story world. One Graph belongs to the Project and appears on an infinite Canvas. The app also provides an Outline view. Users create Nodes. A Node has an optional preset type. The starter presets are Character, Scene, Location, Event, Lore, and Note. Presets are labels and not a fixed taxonomy. A Node also has free properties, tags, and optional Markdown prose. Users connect Nodes with typed Edges. Seeded Edge types exist. Users can add custom types. Edges are directed by default. The goal is comprehension of complex story systems at a glance. Every Node carries an author-set Status of Canon, Draft, or Conflict. The system never detects or suggests Conflict in version 1.

### Stated assumptions
Because the brief omits platform, theming, and brand name details, this specification establishes the following production defaults:
- **Primary Platform.** The app is a client-side PWA web application. It works offline and local-first per the spec. It has no backend, accounts, or sync in version 1. Layout guidance below is desktop-first for authoring at `1024px` and wider. That size optimizes the infinite canvas. Tablet sizes from `768px to 1023px` support panning, inspection, and touch triage. Mobile sizes below `768px` default to the Outline view for quick capture and reading. Full graph manipulation stays on larger screens.
- **Theme Strategy.** The theme system has two modes. Warm Parchment is the light default and suits daylight writing and outlining. Archival Obsidian is the dark mode and suits extended low-light sessions. Both modes use identical semantic token names. Both modes meet Web Content Accessibility Guidelines 2.2 level AA contrast thresholds. This document uses the short name WCAG after this sentence.
- **Information Density.** Dual-density architecture. The **infinite canvas** favors calm, breathable spatial separation for macro comprehension; the **inspector drawer, outliner, and field editors** use compact-to-balanced utility density for rapid structured editing.
- **Brand Tone.** Calm, archival, literary, and analytical. Built for long-form cognitive focus rather than gamified novelty.

### Aesthetic thesis: *Editorial Cartography*
The interface treats story architecture like a modern writer's drafting table layered with linen-bound index cards, fountain-pen inks, and precision cartographic connectors. Warm stone and parchment backgrounds prevent clinical glare. Prussian Ink Teal anchors interactive chrome. Muted mineral pigments distinguish preset types without turning the graph into a distracting rainbow.

### Design principles
1. **Structure Over Ornament.** Every visual shift must encode narrative structure. Shifts include rail color, line dash, corner geometry, and elevation. A shift can encode node type, link relationship, or selection state. Decorative gradients and drop shadows unrelated to depth hierarchy are prohibited.
2. **Dual-Channel Semantics.** Preset types, edge types, and Status never rely on color alone. Always pair pigment with a unique iconography glyph, text badge, or stroke style such as solid, dashed, dotted, or double-ended.
3. **Calm Macro, Rich Micro.** At zoomed-out graph scales, nodes compress into scannable typographic landmarks with high contrast and zero metadata clutter. As users zoom in or open the Inspector, structured properties, prose excerpts, and Edges unfold progressively.
4. **Prose-First Legibility.** Narrative titles and story notes live in a screen-tuned editorial serif `Literata`, separating *authored story content* from *application chrome and metadata* `IBM Plex Sans` / `IBM Plex Mono`.
5. **Direct Manipulation with Keyboard Parity.** Every drag-and-drop canvas action needs an equivalent accessible keyboard shortcut. The actions include node creation, edge wiring, pan and zoom, grouping, and reordering. Each action also needs a focus state and a command-palette workflow.

---

## 2. Color system and token architecture

### Harmony rationale and layer stacking
- **Hue Temperature.** Neutrals carry a subtle warm umber and ochre bias at hue about `38° to 42°`. The bias reduces eye fatigue during multi-hour writing sessions. It also unifies disparate node-type accents.
- **Primary Brand Accent.** Deep Prussian Ink Teal is `#1B5E63` in light mode and `#68BEC4` in dark mode, at hue about `184°`. The warm paper ground gives it contrast. It evokes archival ink and blueprints. It avoids generic indigo and violet.
- **Preset Node Accents.** Six low-to-moderate saturation mineral pigments serve the starter presets. Custom presets reuse the neutral accent. The pigments are `terracotta`, `ink teal`, `olive moss`, `burnished amber`, `slate plum`, and `raw umber`. They harmonize on both parchment and obsidian. Text and icon contrast stays at or above `5.8:1` on tinted badges and card faces.
- **Status Separation.** The author-set Node Status `Canon`, `Draft`, `Conflict` is visually quarantined from preset types via tinted badges, thick status icons, and explicit copy labels. Status is never auto-detected or auto-suggested in v1.

The layering stack runs from lowest to highest.
1. `color-surface-canvas` is the infinite graph viewport background. It pairs with a subtle decorative dot grid in `color-canvas-dot`.
2. `color-surface-subtle` is the docked structural chrome. It covers the left outliner rail, the top header bar, and inactive filter wells.
3. `color-surface-card`. Node cards, right inspector panel, property blocks.
4. `color-surface-elevated` covers floating canvas toolbars, popovers, edge-label pickers, the command palette, and modals.
5. `color-surface-overlay` is the modal scrim and focus-mode veil. It sits behind blocking dialogs.

### Base palette

| Group | Base Token | Light Hex | Dark Hex | Role / Pigment Note |
| :--- | :--- | :--- | :--- | :--- |
| Brand Teal | `teal-700` / `teal-300` | `#1B5E63` | `#68BEC4` | Primary ink / luminous dark accent |
| | `teal-800` / `teal-200` | `#13474B` | `#83CCD1` | Primary hover |
| | `teal-900` / `teal-400` | `#0D3336` | `#4FAAB0` | Primary pressed/active |
| | `teal-850` / `teal-150` | `#144D52` | `#9AD9DE` | Text on soft accent tint |
| | `teal-50` / `teal-950` | `#DFECEC` | `#1A3A3D` | Soft accent fill |
| | `teal-focus` | `#0F4C5C` | `#8FD8DD` | Dedicated keyboard focus ring |
| Warm Neutrals | `stone-100` / `obsidian-950` | `#F4F2EC` | `#151412` | Canvas base |
| | `stone-150` / `obsidian-900` | `#ECE8DF` | `#1C1B18` | Subtle chrome |
| | `stone-25` / `obsidian-850` | `#FDFCF9` | `#24221E` | Card face |
| | `white` / `obsidian-800` | `#FFFFFF` | `#2E2B26` | Elevated floaters |
| | `stone-200` / `obsidian-750` | `#E5E0D5` | `#35312B` | Interactive hover fill |
| | `stone-250` / `obsidian-700` | `#DDD8CE` | `#37332C` | Decorative hairline divider |
| | `stone-300` / `obsidian-650` | `#CFC9BC` | `#3A362E` | Canvas dot grid |
| | `stone-500` / `obsidian-500` | `#80796D` | `#847D72` | Control & input boundaries `≥ 3:1` |
| | `stone-600` / `obsidian-400` | `#635D54` | `#A69F93` | Tertiary / hint / placeholder text |
| | `stone-700` / `obsidian-300` | `#534E46` | `#C5BFB5` | Secondary text / metadata |
| | `stone-800` / `obsidian-200` | `#575148` | `#A8A196` | Strong active border |
| | `stone-900` / `obsidian-50` | `#1E1C19` | `#F1EFEA` | Primary ink text |
| Node Pigments | `sanguine` | `#9A372B` | `#ED9587` | Character foreground/rail |
| | `sanguine-soft` | `#F7E7E4` | `#3D221E` | Character badge tint |
| | `maritime` | `#1B5E63` | `#68BEC4` | Scene foreground/rail |
| | `maritime-soft` | `#E2EFEF` | `#193538` | Scene badge tint |
| | `moss` | `#37602D` | `#92C783` | Location foreground/rail |
| | `moss-soft` | `#E5EFE2` | `#20331B` | Location badge tint |
| | `ochre` | `#825008` | `#E8B85D` | Event / Plot Beat foreground/rail |
| | `ochre-soft` | `#F7EDDA` | `#382B13` | Event / Plot Beat badge tint |
| | `plum` | `#583E72` | `#C7ADE3` | Lore / Concept foreground/rail |
| | `plum-soft` | `#EFEAF5` | `#2E233A` | Lore / Concept badge tint |
| | `umber` | `#534E46` | `#C2BCB2` | Note / Fragment foreground/rail |
| | `umber-soft` | `#ECE9E2` | `#302D28` | Note / Fragment badge tint |
| Status Pigments | `forest` / `forest-soft` | `#206237` / `#E2EFE6` | `#74C68D` / `#1B3323` | Canon |
| | `amber` / `amber-soft` | `#854D0E` / `#F8EEDB` | `#E8B85D` / `#382B13` | Warning / Draft |
| | `crimson` / `crimson-soft` | `#A1262A` / `#F8E3E3` | `#F08A8C` / `#3D1D1E` | Conflict author-set |
| | `crimson-hover` / `ink-dark` | `#821D20` / `#FFFFFF` | `#F5A8AA` / `#1A0A0B` | Destructive solid hover & ink |
| | `slate-blue` / `slate-soft` | `#1F4E79` / `#E1ECF6` | `#82B6EA` / `#1A2D40` | Info / Reference |

### Semantic token mapping

| Category | Semantic Token | Light Mode Value | Dark Mode Value | Usage Context |
| :--- | :--- | :--- | :--- | :--- |
| Surfaces | `color-surface-canvas` | `#F4F2EC` | `#151412` | Infinite graph backdrop |
| | `color-surface-subtle` | `#ECE8DF` | `#1C1B18` | Top bar, left rail, well backgrounds |
| | `color-surface-card` | `#FDFCF9` | `#24221E` | Node cards, inspector panel, table rows |
| | `color-surface-elevated` | `#FFFFFF` | `#2E2B26` | Modals, command palette, popovers, zoom dock |
| | `color-surface-hover` | `#E5E0D5` | `#35312B` | Hover state for chrome buttons & list items |
| | `color-surface-selected` | `#E4EFEF` | `#193538` | Active outliner item, selected node header wash |
| | `color-canvas-dot` | `#CFC9BC` | `#3A362E` | Decorative spatial dot grid |
| | `color-surface-overlay` | `rgba(30,28,25,0.42)` | `rgba(8,7,6,0.68)` | Blocking modal backdrop |
| Text & Icons | `color-text-primary` | `#1E1C19` | `#F1EFEA` | Headings, node titles, body copy, primary icons |
| | `color-text-secondary` | `#534E46` | `#C5BFB5` | Node excerpts, field labels, edge descriptions |
| | `color-text-tertiary` | `#635D54` | `#A69F93` | Placeholders, timestamps, shortcut hints, zoom `%` |
| | `color-text-on-accent` | `#FFFFFF` | `#0E1F21` | Label/icon on solid primary button |
| | `color-text-on-danger` | `#FFFFFF` | `#1A0A0B` | Label/icon on solid destructive button |
| Borders | `color-border-subtle` | `#DDD8CE` | `#37332C` | Decorative internal hairlines, section dividers |
| | `color-border-default` | `#80796D` | `#847D72` | Inputs, buttons, unselected node cards, handles |
| | `color-border-strong` | `#575148` | `#A8A196` | Focused input frame, active split-pane grip |
| | `color-focus-ring` | `#0F4C5C` | `#8FD8DD` | `:focus-visible` outline `2px` solid + offset |
| Interactive | `color-action-primary` | `#1B5E63` | `#68BEC4` | Primary CTA fill, active tool, selected port |
| | `color-action-primary-hover` | `#13474B` | `#83CCD1` | Primary hover fill |
| | `color-action-primary-active` | `#0D3336` | `#4FAAB0` | Primary pressed fill |
| | `color-action-primary-soft` | `#DFECEC` | `#1A3A3D` | Toggled pill/filter chip fill |
| | `color-action-primary-text` | `#144D52` | `#9AD9DE` | Text inside soft primary pill |
| | `color-link-text` | `#1B5E63` | `#68BEC4` | Inline `[[Wiki-links]]` and text actions |
| Graph Edges | `color-edge-causes` | `#1B5E63` | `#68BEC4` | `causes` edge stroke |
| | `color-edge-located-in` | `#37602D` | `#92C783` | `located-in` edge stroke |
| | `color-edge-allied-with` | `#1F4E79` | `#82B6EA` | `allied-with` edge stroke |
| | `color-edge-precedes` | `#825008` | `#E8B85D` | `precedes` edge stroke |
| | `color-edge-opposes` | `#A1262A` | `#F08A8C` | `opposes` edge stroke |
| | `color-edge-mentions` | `#534E46` | `#A8A196` | `mentions` edge stroke |
| | `color-edge-custom` | `#6D665B` | `#8E877B` | User-defined edge type stroke |
| Node presets | `color-node-character` / `-soft` | `#9A372B` / `#F7E7E4` | `#ED9587` / `#3D221E` | Character preset accent & badge background |
| | `color-node-scene` / `-soft` | `#1B5E63` / `#E2EFEF` | `#68BEC4` / `#193538` | Scene / Chapter preset accent & badge background |
| | `color-node-location` / `-soft` | `#37602D` / `#E5EFE2` | `#92C783` / `#20331B` | Location preset accent & badge background |
| | `color-node-event` / `-soft` | `#825008` / `#F7EDDA` | `#E8B85D` / `#382B13` | Event / Plot Beat accent & badge background |
| | `color-node-lore` / `-soft` | `#583E72` / `#EFEAF5` | `#C7ADE3` / `#2E233A` | Lore / Concept accent & badge background |
| | `color-node-note` / `-soft` | `#534E46` / `#ECE9E2` | `#C2BCB2` / `#302D28` | Generic Note / Fragment accent & badge bg |
| Status | `color-status-success` / `-soft` | `#206237` / `#E2EFE6` | `#74C68D` / `#1B3323` | Canon / verified |
| | `color-status-warning` / `-soft` | `#854D0E` / `#F8EEDB` | `#E8B85D` / `#382B13` | Draft / incomplete arc / open loop |
| | `color-status-error` / `-soft` | `#A1262A` / `#F8E3E3` | `#F08A8C` / `#3D1D1E` | Conflict author-set |
| | `color-status-info` / `-soft` | `#1F4E79` / `#E1ECF6` | `#82B6EA` / `#1A2D40` | Informational hint / linked backlink |

### Token architecture example
Components consume only semantic tokens; theme switching swaps the semantic mapping without touching component definitions.

```css
/* Base values (theme-agnostic) */
:root {
  --base-stone-100: #F4F2EC;
  --base-stone-900: #1E1C19;
  --base-teal-700: #1B5E63;
  --base-obsidian-950: #151412;
  --base-teal-300: #68BEC4;
}

/* Semantic Light (default) */
:root, [data-theme="light"] {
  --color-surface-canvas: var(--base-stone-100);
  --color-text-primary: var(--base-stone-900);
  --color-action-primary: var(--base-teal-700);
}

/* Semantic Dark */
[data-theme="dark"] {
  --color-surface-canvas: var(--base-obsidian-950);
  --color-text-primary: #F1EFEA;
  --color-action-primary: var(--base-teal-300);
}
```

### Accessibility contrast matrix and WCAG 2.2 AA verification
All ratios below are computed from exact sRGB relative luminance. Decorative hairlines `color-border-subtle` and canvas dots `color-canvas-dot` carry no structural/state meaning and are exempt.

| Foreground Token | Background Token | Use Case | Min Req | Light Ratio | Dark Ratio | Status |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `color-text-primary` | `color-surface-canvas` | Canvas floating text, group titles | 4.5:1 | 15.19:1 | 16.02:1 | PASS |
| `color-text-primary` | `color-surface-subtle` | Rail navigation, top bar title | 4.5:1 | 13.90:1 | 14.99:1 | PASS |
| `color-text-primary` | `color-surface-card` | Node title, inspector prose | 4.5:1 | 16.57:1 | 13.82:1 | PASS |
| `color-text-primary` | `color-surface-elevated` | Modal heading, palette commands | 4.5:1 | 17.00:1 | 12.27:1 | PASS |
| `color-text-primary` | `color-surface-selected` | Selected rail row, node header | 4.5:1 | 14.48:1 | 11.37:1 | PASS |
| `color-text-primary` | `color-surface-hover` | Hovered menu item / row | 4.5:1 | 12.92:1 | 11.24:1 | PASS |
| `color-text-secondary` | `color-surface-card` | Node excerpts, field labels | 4.5:1 | 8.04:1 | 8.69:1 | PASS |
| `color-text-secondary` | `color-surface-subtle` | Rail section subtitles | 4.5:1 | 6.75:1 | 9.43:1 | PASS |
| `color-text-secondary` | `color-surface-canvas` | Unboxed edge verb labels | 4.5:1 | 7.37:1 | 10.08:1 | PASS |
| `color-text-tertiary` | `color-surface-card` | Input placeholders, timestamps | 4.5:1 | 6.35:1 | 6.05:1 | PASS |
| `color-text-tertiary` | `color-surface-subtle` | Disabled-hint copy, shortcut keys | 4.5:1 | 5.33:1 | 6.56:1 | PASS |
| `color-text-tertiary` | `color-surface-canvas` | Canvas zoom hint text | 4.5:1 | 5.82:1 | 7.02:1 | PASS |
| `color-text-on-accent` | `color-action-primary` | Primary CTA button text | 4.5:1 | 7.43:1 | 7.89:1 | PASS |
| `color-text-on-accent` | `color-action-primary-hover` | Primary CTA hover | 4.5:1 | 10.34:1 | 9.32:1 | PASS |
| `color-text-on-accent` | `color-action-primary-active` | Primary CTA pressed | 4.5:1 | 13.60:1 | 6.23:1 | PASS |
| `color-action-primary-text` | `color-action-primary-soft` | Active filter pill label | 4.5:1 | 7.84:1 | 7.78:1 | PASS |
| `color-link-text` | `color-surface-card` | Inline `[[Wiki-link]]` text | 4.5:1 | 7.24:1 | 7.37:1 | PASS |
| `color-text-on-danger` | `color-status-error` | Solid destructive button | 4.5:1 | 7.43:1 | 7.98:1 | PASS |
| `color-border-default` | `color-surface-canvas` | Node card frame, port handles | 3.0:1 | 3.85:1 | 4.52:1 | PASS |
| `color-border-default` | `color-surface-card` | Input border, button outline | 3.0:1 | 4.20:1 | 3.90:1 | PASS |
| `color-border-default` | `color-surface-elevated` | Modal form inputs | 3.0:1 | 4.31:1 | 3.46:1 | PASS |
| `color-border-default` | `color-surface-hover` | Bordered control on hover | 3.0:1 | 3.27:1 | 3.17:1 | PASS |
| `color-focus-ring` | `color-surface-canvas` | Node keyboard focus outline | 3.0:1 | 8.49:1 | 11.43:1 | PASS |
| `color-focus-ring` | `color-surface-card` | Input/button focus outline | 3.0:1 | 9.27:1 | 9.86:1 | PASS |
| `color-edge-custom` | `color-surface-canvas` | Custom-type connector stroke | 3.0:1 | 5.07:1 | 5.17:1 | PASS |
| `color-edge-causes` | `color-surface-canvas` | `causes` connector stroke | 3.0:1 | 6.63:1 | 8.55:1 | PASS |
| `color-edge-precedes` | `color-surface-canvas` | `precedes` connector stroke | 3.0:1 | 6.05:1 | 10.03:1 | PASS |
| `color-edge-opposes` | `color-surface-canvas` | `opposes` connector stroke | 3.0:1 | 6.64:1 | 7.64:1 | PASS |
| `color-status-success` | `color-status-success-soft` | Canon badge / alert text | 4.5:1 | 6.19:1 | 6.61:1 | PASS |
| `color-status-warning` | `color-status-warning-soft` | Draft badge / alert text | 4.5:1 | 5.95:1 | 7.51:1 | PASS |
| `color-status-error` | `color-status-error-soft` | Conflict badge, author-set | 4.5:1 | 6.05:1 | 6.26:1 | PASS |
| `color-status-info` | `color-status-info-soft` | Reference callout | 4.5:1 | 7.23:1 | 6.58:1 | PASS |
| `color-node-character` | `color-node-character-soft` | Character type badge | 4.5:1 | 5.92:1 | 6.40:1 | PASS |
| `color-node-scene` | `color-node-scene-soft` | Scene type badge | 4.5:1 | 6.30:1 | 6.07:1 | PASS |
| `color-node-location` | `color-node-location-soft` | Location type badge | 4.5:1 | 6.19:1 | 6.91:1 | PASS |
| `color-node-event` | `color-node-event-soft` | Event type badge | 4.5:1 | 5.83:1 | 7.51:1 | PASS |
| `color-node-lore` | `color-node-lore-soft` | Lore type badge | 4.5:1 | 7.57:1 | 7.42:1 | PASS |
| `color-node-note` | `color-node-note-soft` | Note type badge | 4.5:1 | 6.80:1 | 7.27:1 | PASS |

*Disabled UI Exception Note:* Disabled controls may remain subdued via reduced fill contrast, dashed border, `not-allowed` cursor, and explicit `disabled`/`aria-disabled` semantics. Never rely solely on unreadable gray text for critical instructional copy.

---

## 3. Typography system

### Font families and justification
- **Editorial Serif `--font-editorial`.** `'Literata', 'Newsreader', Georgia, 'Times New Roman', serif`
  - *Justification.* The serif supports extended screen reading. It conveys literary authorship. It distinguishes narrative titles and scene drafts from structural tool chrome.
- **Interface Sans `--font-ui`.** `'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
  - *Justification.* The sans has a neutral crisp x-height and distinct glyph forms such as `I`, `l`, `1`, `0`, and `O`. It has native tabular figures through `tnum`. It stays legible inside compact inspector grids, node badges, and scaled canvas labels.
- **Structured Mono `--font-mono`.** `'IBM Plex Mono', ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace`
  - *Justification.* The mono face marks node identifiers such as `CH-042`, the zoom percentage, keyboard shortcut badges, and raw markdown syntax.

### Numeric and prose rules
- Apply `font-variant-numeric: tabular-nums;` to zoom percentages, node counts, word counts, chapter indices, and edge weights.
- Constrain long-form prose inside the Inspector and Focus Reader to a maximum measure of `60 to 72ch`. The limit protects reading rhythm.
- Never apply all-caps to narrative titles; reserve `uppercase` for short `11px` preset labels/section eyebrows with `+0.06em` tracking.

### Type scale tokens

| Token | Size `rem` / `px` | Line Height | Weight | Letter Spacing | Font Family |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `type-display` | `1.75rem` / `28px` | `1.20` `34px` | `600` | `-0.02em` | Editorial |
| `type-title-lg` | `1.375rem` / `22px` | `1.27` `28px` | `600` | `-0.015em` | Editorial |
| `type-title-md` | `1.0625rem` / `17px` | `1.35` `23px` | `600` | `-0.01em` | Editorial |
| `type-node-title` | `0.9375rem` / `15px` | `1.33` `20px` | `600` | `-0.005em` | Editorial |
| `type-prose` | `0.9375rem` / `15px` | `1.60` `24px` | `400` | `0` | Editorial |
| `type-body` | `0.875rem` / `14px` | `1.50` `21px` | `400` | `0` | UI |
| `type-body-strong` | `0.875rem` / `14px` | `1.50` `21px` | `600` | `0` | UI |
| `type-label` | `0.8125rem` / `13px` | `1.38` `18px` | `500` | `0` | UI |
| `type-caption` | `0.75rem` / `12px` | `1.33` `16px` | `500` | `+0.01em` | UI |
| `type-eyebrow` | `0.6875rem` / `11px` | `1.27` `14px` | `600` | `+0.06em` | UI uppercase |
| `type-mono-sm` | `0.75rem` / `12px` | `1.33` `16px` | `500` | `0` | Mono `tnum` |

### Canvas zoom level-of-detail typography
Because canvas text scales with viewport zoom, prevent illegible micro-text by switching rendering density at three breakpoints:
- **Macro View `< 50%` zoom.** Suppress excerpts, property tags, port tooltips, and non-selected edge labels. Render only the preset Node icon glyph + bold node title clamped via inverse transform so effective rendered title size stays `≥ 11px`. Group frames show only name and Node count at macro zoom.
- **Working View `50% to 125%` zoom.** Render the standard node card anatomy. Show the type badge and the title in `type-node-title`. Show a 2 to 3 line clamped excerpt in `type-caption` or `type-label`. Show up to 3 compact attribute tags. Show edge verb pills on hover or selection. A toggle can show the pills at all times.
- **Detail / Authoring View `> 125%` zoom.** Display expanded free properties present on the Node, inline markdown preview, and permanent port labels.

---

## 4. Layout, spacing, and grid

### Base unit and semantic spacing scale
The layout uses a `4px` grid step, which equals `0.25rem`. Snap canvas node drag positions to an optional `16px` magnetic grid. An `8px` fine step applies while the user holds Alt or Option.

| Semantic Token | Value `px` / `rem` | Primary Usage |
| :--- | :--- | :--- |
| `space-inline-xs` | `4px` / `0.25rem` | Icon-to-label tight gap, kbd chip padding |
| `space-inline-sm` | `8px` / `0.5rem` | Badge padding, button icon gap, toolbar button spacing |
| `space-inline-md` | `12px` / `0.75rem` | Form input horizontal padding, tag row gap |
| `space-inline-lg` | `16px` / `1rem` | Standard card horizontal padding, inspector inner gutter |
| `space-stack-xs` | `4px` / `0.25rem` | Field label-to-input gap, compact list spacing |
| `space-stack-sm` | `8px` / `0.5rem` | Node header-to-excerpt gap, stacked badge gap |
| `space-stack-md` | `16px` / `1rem` | Inspector field-group gap, modal content spacing |
| `space-stack-lg` | `24px` / `1.5rem` | Inspector section divider margin, modal padding |
| `space-panel-gutter` | `20px` / `1.25rem` | Drawer outer padding left/right/bottom |
| `space-canvas-node-gap` | `64px` / `4rem` | Default auto-layout horizontal sibling spacing |
| `space-canvas-rank-gap` | `96px` / `6rem` | Default auto-layout vertical tier/arc spacing |
| `space-canvas-dot-step` | `24px` / `1.5rem` | Background drafting dot grid pitch at `100%` zoom |

### Application shell architecture for wide desktop screens
```text
┌─────────────────────────────────────────────────────────────────────────────┐
│ Top Header Bar (height: 48px, surface-subtle, bottom border-subtle)         │
│ [Project Breadcrumb / Title]   [Search Cmd+K]   [View Toggle] [Theme/Export]│
├───────────────┬──────────────────────────────────────────┬──────────────────┤
│ Left Rail     │ Infinite Graph Canvas                    │ Right Inspector  │
│ (240-280px,   │ (flex-1, surface-canvas + dot grid)      │ (340-520px,      │
│ collapsible)  │                                          │ resizable &      │
│               │   ┌─────────┐        ┌─────────┐         │ collapsible)     │
│ • Type Filter │   │  Node   ├───────►│  Node   │         │                  │
│ • Story Arcs  │   └─────────┘        └─────────┘         │ • Type & Status  │
│ • Outliner    │                                          │ • Prose Editor   │
│ • Unlinked    │ [Floating Tool Dock]          [Minimap]  │ • Properties     │
│               │ [Bottom-Center]          [Bottom-Right]  │ • Links / Graph  │
└───────────────┴──────────────────────────────────────────┴──────────────────┘
```
- **Top Header Bar.** The bar has a fixed `48px` height from `--layout-topbar-height`. It houses breadcrumb navigation and the global `⌘K` search trigger. It holds the Canvas and Outline view switcher, undo and redo status, and the focus and theme toggle.
- **Left Rail Outliner & Filters.** The default width is `260px`. The width range is `min 220px` to `max 340px`. Users collapse the rail with `⌘\` or the rail toggle button. The rail provides preset filter toggles, a Group frame list, and an orphaned and unlinked Node triage queue.
- **Infinite Canvas Viewport.** The viewport fills the remaining width and height. It houses pan and zoom, Group frames, Edges, and Nodes. Frame names can describe acts, subplots, or regions. It also holds the floating Tool Dock, offset `16px` from the bottom edge. It holds the collapsible Minimap and Zoom Controls at bottom right. The minimap measures `180×120px`.
- **Right Inspector Drawer.** The default width is `380px`. The width range is `min 320px` to `max 640px` for long-form drafting. Users can expand the drawer to a Focus Reader. The reader is a centered modal or sheet with a `760px` maximum width and a `68ch` prose measure.
- **Multi-column Form Grid Inside Inspector.** Use a compact `12`-column CSS grid with a `12px` column gap for side-by-side metadata pairs. Example pairs are Status and preset label.

### Responsive breakpoints and adaptation
| Breakpoint | Range | Layout Behavior |
| :--- | :--- | :--- |
| `bp-compact` | `< 768px` | The layout replaces the interactive canvas as the default with a linear Index Card Feed or Outliner. It includes jump-to-linked-node navigation. The Canvas stays available for read-only pan and pinch movement. The Inspector opens as a full-screen sheet. |
| `bp-tablet` | `768px to 1023px` | The Canvas stays active with touch gestures for 2-finger pan and pinch. The Left rail and Right inspector become overlay drawers at most `340px` wide. The drawers exclude each other. The canvas stays unobstructed. |
| `bp-desktop` | `1024px to 1439px` | The layout keeps a persistent Left rail at `240px`, the Canvas, and a Right inspector at `360px`. The inspector auto-collapses when unfocused if the user prefers more canvas space. |
| `bp-wide` | `≥ 1440px` | Full 3-pane authoring layout: Left rail `260px`, generous Canvas, Right inspector `420px` with comfortable drafting measure. |

---

## 5. Shape, borders, and elevation

### Border-radius tokens
Crisp drafting-card geometry avoids bubbly/pill-heavy consumer styling while maintaining tactile approachability.

| Semantic Token | Value | Applied To |
| :--- | :--- | :--- |
| `radius-none` | `0px` | Docked shell panes, split-pane dividers, horizontal rail rules |
| `radius-xs` | `4px` | Keyboard shortcut chips `kbd`, inline tag tokens, minimap viewport box |
| `radius-control` | `6px` | Buttons, inputs, selects, dropdown menu items, small toolbar icons |
| `radius-node` | `8px` | Graph Node cards, toast notifications |
| `radius-panel` | `10px` | Floating tool dock, command palette, popovers, edge-label pickers |
| `radius-modal` | `12px` | Blocking dialogs, Focus Reader sheet, Group frames |
| `radius-full` | `9999px` | Connection port handles, status indicator dots, pill filter chips, avatar frames |

### Stroke and divider tokens
| Semantic Token | Weight & Style | Usage Context |
| :--- | :--- | :--- |
| `stroke-hairline` | `1px solid` | Default node card frame, inputs, internal dividers, inactive buttons |
| `stroke-selected` | `2px solid` | Selected node border, active tab underline, hovered draggable edge |
| `stroke-focus` | `2px solid` + `2px` offset | Keyboard `:focus-visible` ring using `color-focus-ring`. Never remove the ring. |
| `stroke-node-accent-rail` | `4px solid` on the left edge | Structural vertical identity bar on every Node card in its preset accent |
| `stroke-edge-custom` | `1.75px`. The stroke scales with zoom to a `1.25px` visual floor. | Standard graph connector stroke |
| `stroke-edge-active` | `2.75px` | Selected / hovered / path-traced graph connector |
| `stroke-group-frame` | `1.5px dashed` | Non-nested Group frame boundary. The frame is visual only. It is not an Edge and conveys no ownership. |

### Depth and elevation strategy
- Light mode uses layered drafting paper styling. Combine subtle `1px` borders with crisp, warm-tinted directional shadows `rgba(30, 28, 25, ...)`. Never use pure cold black.
- Dark mode uses tonal elevation and crisp borders. Rely on background lightness steps `#151412`, `#1C1B18`, `#24221E`, and `#2E2B26`. Add legible `1px` borders. Use tighter ambient shadows. Tight shadows stop muddy halos.

| Elevation Token | Light Mode Shadow | Dark Mode Shadow | Usage |
| :--- | :--- | :--- | :--- |
| `elevation-flat` | `none` | `none` | Canvas, docked rails, inline cards |
| `elevation-node` | `0 1px 2px rgba(30,28,25,0.08), 0 3px 8px rgba(30,28,25,0.05)` | `0 2px 6px rgba(0,0,0,0.35)` | Resting node card on canvas |
| `elevation-node-drag` | `0 12px 28px rgba(30,28,25,0.18), 0 4px 10px rgba(30,28,25,0.10)` | `0 14px 32px rgba(0,0,0,0.55)` | Actively dragged or lifted node card |
| `elevation-floating` | `0 4px 14px rgba(30,28,25,0.10), 0 1px 3px rgba(30,28,25,0.08)` | `0 8px 20px rgba(0,0,0,0.45)` | Floating canvas tool dock, minimap, tooltips |
| `elevation-overlay` | `0 20px 48px rgba(30,28,25,0.22), 0 4px 12px rgba(30,28,25,0.10)` | `0 24px 56px rgba(0,0,0,0.65)` | Command palette, modals, Focus Reader |

Canvas dot grid spec. Dots have `1.25px` diameter and repeat every `24px` at `space-canvas-dot-step`. The grid uses `color-canvas-dot`. Fade dot opacity when zoom drops below `35%`. The fade avoids moiré noise.

---

## 6. Core component specifications

### 6.1 Node card for the canvas
Each Node's header chrome, badge, left rail, and optional preview adapt to its preset type when the author sets one. The unified visual grid stays constant. The grid measures `min-width: 220px`, `default-width: 264px`, and `max-width: 360px`, and resizes horizontally. Preset type is a label only. All properties, tags, prose, Status, and Edges stay intact when the preset changes.

**Anatomy.**
1. **Left Identity Rail.** The rail is a `4px` full-height vertical strip. Its color comes from the Node's `--color-node-*` preset token. A custom or preset-free Node uses the neutral token.
2. **Header Row `min-height: 32px`.** Preset badge `icon` + short label inside `--color-node-*-soft` with `--color-node-*` text; generic badge when no preset, optional mono ID `CH-014` on hover/wide view, and compact Status icon dot shown for `Draft`/`Conflict`. Keep `Canon` clean/uncluttered.
3. **Title Slot.** The title uses `type-node-title` at Literata 15px and weight 600. It wraps up to 2 lines. It expands when selected.
4. **Adaptive Body Slot Preset Preview.**
   - Draw the preview only from data the author set. Show up to 3 free-property tags as chips. Show a 2 to 3 line clamped excerpt of the Markdown body when present.
   - Presets may suggest a preview emphasis. Examples include trait tags for Character, a prose excerpt for Scene, a definition excerpt for Lore, and Markdown bullets for Note. Presets never impose required schema fields. Absent properties render nothing extra.
   - No preset may hide, rename, or drop free properties the author added under a different preset.
5. **Footer Slot optional.** Inbound and outbound Edge counter + `Conflict` Status pill only when the author has set Status to `Conflict`.
6. **Connection Ports.** Top, Right, Bottom, Left circular anchor handles positioned centered on card boundaries.

**Interactive States.**
- **Default.** `color-surface-card`, `1px solid color-border-default`, `elevation-node`.
- **Hover.** Border shifts to `color-border-strong`; port handles fade in from subtle micro-dots to crisp interactive targets.
- **Selected.** `2px solid color-action-primary` outline, header background shifts subtly to `color-surface-selected`, connected edges elevate to `stroke-edge-active`, unconnected distant nodes dim `opacity: 0.45` only when *Path Trace / Focus* mode is toggled.
- **Dragging.** `elevation-node-drag`, subtle `scale(1.02)` disabled under `prefers-reduced-motion`, cursor `grabbing`, snap guide lines rendered in `color-action-primary` `1px dashed`.
- **Focus-Visible Keyboard.** `2px solid color-focus-ring` with `3px` offset outside the selection border.
- **Conflict author-set Status.** `1.5px solid color-status-error` border + subtle `color-status-error-soft` footer strip with the `Conflict` label. Status is set only by the author. No state in this design may be triggered by automatic continuity detection, which does not exist in v1.

**Accessibility & Target Sizing.**
- Implement canvas nodes as navigable keyboard elements `role="article"` or `role="group"` inside a `role="region" aria-label="Narrative graph canvas"` with roving `tabindex`.
- `Enter` opens the node in the Inspector; `Space` toggles multi-selection; `Arrow` keys nudge selected node `Shift + Arrow` moves by `4×` step; `C` enters quick-connect mode to link nodes by keyboard.
- Announce creation, deletion, and link events to screen readers via a polite `aria-live="polite"` status region.

### 6.2 Typed graph edges
Edges communicate why two Nodes relate. The default path is a smooth cubic Bézier curve. Users can switch to a rounded orthogonal step path for strict act diagrams. Edge types come from the seeded set in `ctr:graph@v1`, plus user-defined types. User-defined types use the generic Custom style with their own text label.

**Semantic Edge Grammar Color + Dash + Terminal Marker.**
| Relationship Type | Stroke Color Token | Line Pattern | Arrowhead / Marker | Example Verb Label |
| :--- | :--- | :--- | :--- | :--- |
| Causes | `color-edge-causes` | Solid `2px` | Filled directional triangle | *causes*, *triggers*, *prevents* |
| Located in | `color-edge-located-in` | Solid `1.75px` | Small filled dot or open chevron | *located in* |
| Allied with | `color-edge-allied-with` | Solid `1.75px` | Open chevron both ends | *allied with* |
| Precedes | `color-edge-precedes` | Dashed `6px 4px` | Open directional arrow | *precedes* |
| Opposes | `color-edge-opposes` | Solid `2px` with center cross/diamond marker | Opposing double arrows `↔` | *opposes*, *betrays*, *contradicts* |
| Mentions | `color-edge-mentions` | Dotted `2px 4px` | Small circle terminal | *mentions*, *relates to* |
| Custom user-defined | `color-edge-custom` | Solid `1.75px` | Small filled dot or open chevron | *author's label* |

**Edge Label Pill.** Positioned at curve midpoint `t = 0.5`. Uses `color-surface-card` fill, `1px solid color-border-subtle`, `radius-xs`, `type-caption`, `color-text-secondary`. Padding: `2px 8px`. Never renders raw text floating unboxed over intersecting lines.

**Hit Target & Accessibility.**
- Render an invisible `16px`-wide** transparent stroke beneath every visual edge `≥ 16px` pointer tolerance; keyboard selection via Tab/Arrow traversal inside a node's Inspector *Connections* list as the primary accessible edge editor.
- Selected edge boosts to `stroke-edge-active` `2.75px` with an inline mini-toolbar anchored near the midpoint for *Edit label*, *Change type*, *Reverse direction*, or *Delete*.

### 6.3 Connection port handles
- **Resting Visual Size.** `8px` circle dot when node is unselected; expands to `12px` filled `color-surface-card` with `2px solid color-action-primary` on hover/wiring.
- **Invisible Interactive Hit Area.** `28×28px` centered on desktop pointer `≥ 24×24px` WCAG 2.2 minimum target size; `44×44px` on touch/tablet devices.
- **Valid Drop Feedback.** During drag-to-connect, compatible target ports pulse and display an outer `4px` halo in `color-action-primary-soft`. Invalid self-loops show an error-tinted cursor hint and an explanatory tooltip. The system never fails silently here. Multiple Edges between the same pair are allowed.

### 6.4 Right inspector drawer and structured field editor
- **Header.** Preset picker starter presets or a custom label, or none that re-labels the Node only. Properties, tags, prose, Status, and Edges are always preserved, with no field-loss warning. Title input `type-title-md`, borderless hover-reveal in `Literata`, and `Canon / Draft / Conflict` author-set Status segmented selector.
- **Tab Strip.** `Details` Markdown prose + free properties/tags, `Links` inbound/outbound Edge list incl. Backlinks, categorized by Edge type, with jump-to-canvas action and keyboard `+ Add link`. No History/revision-snapshot tab in v1 undo/redo covers edit recovery.
- **Rich Prose Editor.** Clean editorial surface using `type-prose`, supports inline `[[` autocomplete: picking an existing Node creates/updates a `mentions` Edge; an unresolved title creates a Node only on explicit confirm. Deleting link text never auto-deletes an Edge.
- **Accessibility.** `role="complementary" aria-label="Node inspector"`; closing returns focus directly to the triggering canvas node.

### 6.5 Buttons and controls
Buttons have a minimum height of `32px`. Compact chrome toolbars add `4px` vertical hit padding where needed. Pointer targets stay at or above `24×24px`. Touch targets stay at or above `44×44px`. Standard buttons are `36px` high. Modal buttons are `40px` high.

| Variant | Default Surface / Border / Text | Hover | Active / Pressed | Disabled |
| :--- | :--- | :--- | :--- | :--- |
| Primary | `color-action-primary` / none / `color-text-on-accent` | `color-action-primary-hover` | `color-action-primary-active` | `color-surface-subtle` / `1px dashed color-border-default` / `color-text-tertiary` |
| Secondary | `color-surface-card` / `1px solid color-border-default` / `color-text-primary` | `color-surface-hover` / `color-border-strong` | `color-surface-selected` | Same dashed disabled shell |
| Ghost / Tool | `transparent` / none / `color-text-secondary` | `color-surface-hover` / `color-text-primary` | `color-action-primary-soft` / `color-action-primary-text` | `color-text-tertiary` `cursor: not-allowed` |
| Destructive | `color-status-error` / none / `color-text-on-danger` | `#821D20` light / `#F5A8AA` dark | Darkened/saturated step | Same dashed disabled shell |

- Every icon-only button needs a descriptive `aria-label`. It also needs a delayed keyboard or hover tooltip. The tooltip shows the action and shortcut. Example text is Fit graph to view with `Shift + 1`.
- Touch breakpoints enforce a minimum `44×44px` clickable area for all toolbar icons, filters, and form actions.

### 6.6 Inputs, selects, and tag tokens
- **Height & Padding.** `36px` default height `space-inline-md` horizontal padding; `radius-control` `6px`.
- **States.**
  - *Default:* `color-surface-card`, `1px solid color-border-default`, placeholder in `color-text-tertiary` `≥ 5.3:1` contrast.
  - *Hover:* Border darkens to `color-border-strong`.
  - *Focus-Visible:* `2px solid color-focus-ring` with `1px` inset or `2px` offset.
  - *Error:* `1.5px solid color-status-error` border + inline error caption below field paired with alert icon `aria-invalid="true"`, `aria-describedby` pointing to message ID.
- **Tag / Multi-Select Tokens.** Inline removable chips `radius-xs`, `height: 22px`, `color-surface-subtle` fill, `1px solid color-border-default`, `type-caption` with dedicated `×` button `aria-label="Remove tag [name]"`.

### 6.7 Floating canvas dock and minimap
- **Floating Bottom-Center Dock.** Use `color-surface-elevated`, `1px solid color-border-default`, `elevation-floating`, and `radius-panel`, with `padding: 6px`. The dock houses Select `V`, Pan `H`, New Node `N`, Connect `C`, Group Frame `G`, and an Auto-Layout trigger. New Node opens the preset picker. The active tool uses `color-action-primary-soft` and `color-action-primary-text` and a bold indicator dot. Set `aria-pressed="true"` on the active tool.
- **Zoom & Minimap Cluster Bottom-Right.** The minimap is a collapsible `180×120px` view in `color-surface-elevated`. It plots Nodes as crisp preset-colored micro-rects. A `1.5px solid color-action-primary` frame marks the viewport. Zoom controls sit below the minimap. The minus button lowers zoom. The percentage button shows `100%` in tabular mono type. Clicking it resets zoom to `100%`. The plus button raises zoom. Fit fits the graph to the view with `Shift + 1`.

### 6.8 Command palette and system alerts
- **Command Palette.** Use a centered elevated dialog at `width: 560px` and at most `calc(100vw - 32px)` wide. Use `radius-panel` and `elevation-overlay`. Search covers node titles, prose excerpts, tags, and Node creation shortcuts such as `> New Node`. It also covers link creation with a Link command. Navigation uses `ArrowUp`, `ArrowDown`, `Enter`, and `Escape`. Set `role="combobox"` and `role="listbox"` on the dialog parts.
- **System Alerts.** Use an inline banner or a dismissible toast with the `radius-node` radius. Give it a `4px` left accent border in the semantic status token, a soft fill, and a crisp icon. Add a concise action button such as Jump to node. Alerts cover system events only. Examples are export complete and import failed. Never auto-dismiss import or export errors. Use `role="alert"` for errors and `role="status"` for confirmations. Version 1 has no automatic continuity alerts. Conflict Status is author-set and displayed. The system never detects it.

---

## 7. Motion and interaction

### Duration and easing tokens
Motion is crisp, paper-like, and damped. Never bouncy or sluggish.

| Token | Value | Purpose |
| :--- | :--- | :--- |
| `duration-instant` | `80ms` | Port dot reveal, hover tint, button press feedback |
| `duration-fast` | `140ms` | Tooltip fade, badge update, edge highlight focus |
| `duration-base` | `220ms` | Inspector drawer slide, popover/modal enter, tab indicator |
| `duration-layout` | `360ms` | Graph camera `Fit to View`, auto-layout node repositioning |
| `ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Primary deceleration for drawers, nodes, and panels |
| `ease-enter` | `cubic-bezier(0, 0, 0.2, 1)` | Popovers, command palette, newly spawned node scale-in |
| `ease-exit` | `cubic-bezier(0.4, 0, 1, 1)` | Dismissing modals, toasts, closing overlays |

### Interaction physics and state choreography
- **Spawning a Node.** The Node appears centered under the cursor or viewport at `opacity: 0, scale: 0.96`. It settles to `1, 1` over `duration-fast` with `ease-enter`. The app focuses its title field at once. The author can type without a click.
- **Live Edge Wiring.** A rubber-band Bézier curve tracks the pointer at 60 frames per second. The curve updates the transform or SVG path with no transition lag. On drop, the stroke settles from a `2.5px` dashed preview to its typed resting style over `duration-fast`.
- **Focus / Path Trace Dimming.** Trace `causes`-edge paths from a selected Node. Unrelated Nodes and Edges transition opacity over `duration-fast` with `ease-standard`. The active subgraph stays at `100%` opacity.
- **Auto-Layout & Fit-to-View.** Interpolate node coordinates and the camera transform together over `duration-layout` with `ease-standard`. Users keep spatial memory of where nodes moved.
- **Scroll/Pan Wheel Performance.** Disable hover/tooltip triggers and shadow re-rasterization transitions during active high-velocity panning/zooming.

### Reduced motion compliance
- Suppress all camera fly-to animations, node drag spring scaling, port pulsing halos, and layout sliding interpolations.
- Replace movement transitions with instant state switches or restrained opacity cross-fades `≤ 80ms`.
- Ensure focus rings, selection highlights, and edge-type changes remain immediately legible without animation.

---

## 8. Iconography, imagery, and do and don't guardrails

### Iconography system
- **Style.** Use a unified monoline outline icon family such as Lucide or Phosphor Regular. Draw icons on a `24×24px` grid. Use a `1.75px` stroke weight. Use round caps and joins through `stroke-linecap="round"` and `stroke-linejoin="round"`.
- **Sizing Tokens.** `14px` inline inside compact badges/ports, `16px` default buttons, inputs, rail rows, `20px` top header, floating tool dock, `24px` empty-state illustrations.
- **Preset Glyph Mapping pair with accent color; custom/no preset uses the generic glyph.**
  - **Custom / no preset.** `circle-dot` generic Node glyph; always paired with the author's text label
  - **Character.** `user-round` person silhouette
  - **Scene / Chapter.** `clapperboard` or `book-open` preferred literary default: `book-open`
  - **Location.** `map-pin`
  - **Event / Plot Beat.** `milestone` or `diamond` preferred: `diamond` / `flag`
  - **Lore / Concept.** `sparkles` or `scroll-text` preferred archival default: `scroll-text`
  - **Note / Fragment.** `sticky-note` / `file-text` preferred: `file-text`
- **Status Icon Mapping.** `check-circle-2` Canon/Success, `alert-triangle` Draft/Warning, `alert-octagon` Conflict/Error, `info` Reference/Info.

### Imagery and visual media direction
- **Empty States.** Use restrained archival drafting-line SVG spot illustrations. Use `color-border-default` and one `color-action-primary` highlight. Do not use multi-color cartoonish characters. Keep copy direct. Use one primary call to action. Example copy is Create your first node, with shortcut `N`.

### Do and don't guardrails

| DO | DON'T |
| :--- | :--- |
| **DO** pair every preset color with its dedicated icon glyph and text badge. | **DON'T** communicate Character vs. Scene presets, or Canon vs. Conflict Status, using color dots or tinted borders alone. |
| **DO** use `Literata` for authored story content titles, excerpts, prose and `IBM Plex Sans`/`Mono` for tool chrome & IDs. | **DON'T** mix decorative serif typography into buttons, table headers, zoom controls, or form error messages. |
| **DO** keep node cards compact and scannable on the canvas via zoom level-of-detail truncation; push full forms into the Inspector. | **DON'T** dump 10+ editable form inputs directly onto every resting canvas card. It destroys macro comprehension. |
| **DO** enclose edge verb labels inside `color-surface-card` pills with hairline borders so text stays crisp over overlapping lines. | **DON'T** float bare edge text directly on the canvas dot grid or intersecting connector strokes. |
| **DO** preserve `≥ 3:1` contrast on unselected node borders, input frames, focus rings, and connector strokes in both light and dark themes. | **DON'T** use faint pastel borders, low-contrast `#A0A0A0` placeholders, or glowing neon edges on dark mode. |
| **DO** honor `prefers-reduced-motion` and keep keyboard navigation `Tab`, `Arrow`, `C`, `⌘K` first-class for every graph mutation. | **DON'T** trap graph authoring only inside pointer drag-and-drop gestures without Inspector or keyboard equivalents. |
| **DO** reserve `color-surface-elevated` and heavy shadows only for floating docks, popovers, command palettes, and modals. | **DON'T** apply deep modal shadows or heavy gradients to static resting node cards or sidebars. |
| **DO** consume semantic tokens `--color-action-primary`, `--color-surface-card` across every component specification. | **DON'T** hardcode raw hex values or appearance names `blue-600`, `warm-gray-2` inside component specs. |
