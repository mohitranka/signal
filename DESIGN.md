---
name: Signal
description: Quiet, legible controls for a personal LinkedIn feed filter.
colors:
  primary: "#174f43"
  primary-text: "#ffffff"
  shell: "#e8f0ec"
  surface: "#ffffff"
  surface-secondary: "#dce8e0"
  border: "#b9cbbf"
  text: "#263d35"
  muted: "#52665c"
  accent-soft: "#e3efe7"
  header-muted: "#d0e5db"
  danger: "#bb3f38"
  danger-soft: "#fbe9e7"
  warning: "#8a5a00"
  warning-soft: "#fdf3dc"
  focus: "#256b56"
  dark-shell: "#17241f"
  dark-surface: "#202f28"
  dark-surface-secondary: "#2b3c32"
  dark-border: "#4a6153"
  dark-text: "#e8f0ea"
  dark-muted: "#aec2b4"
  dark-primary: "#95cbb1"
  dark-primary-text: "#112d21"
  dark-accent-soft: "#293f32"
  dark-danger: "#ffaaa2"
  dark-danger-soft: "#422a28"
  dark-warning: "#f2ce86"
  dark-warning-soft: "#3c3220"
  dark-focus: "#a0d9bb"
  dark-header: "#183e31"
typography:
  title:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
    fontSize: "22px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.025em"
  body:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
    fontSize: "12px"
    fontWeight: 600
  metric:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
    fontSize: "17px"
    fontWeight: 650
  annotation:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
    fontSize: "11px"
    fontWeight: 700
    lineHeight: 1.65
    letterSpacing: "0.06em"
  quiet:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
    fontSize: "11px"
    fontWeight: 400
rounded:
  hairline: "1px"
  link: "2px"
  sm: "4px"
  md: "6px"
  pill: "999px"
spacing:
  compact: "4px"
  small: "8px"
  control-gap: "10px"
  section: "12px"
  inset: "18px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-text}"
    rounded: "{rounded.sm}"
    padding: "7px 12px"
    height: "34px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: "7px 12px"
    height: "34px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.sm}"
    padding: "7px 9px"
    height: "34px"
---

# Design System: Signal

## Overview

**Creative North Star: "Library wayfinding"**

Quiet, legible, compact. Deep green identifies the product and selected controls; pale green groups secondary information without repeated boxes. Standard web controls remain recognizable. This is a working extension interface, not a physical-sign imitation.

**Key Characteristics:**
- A committed green shell with clear working surfaces.
- Compact system typography and aligned numerical data.
- Flat separators rather than stacked floating cards.
- Explicit state text and reversible actions.

## Colors

### Primary

Deep sign green identifies the header, selected mode, primary actions and insight state. Light mint supplies the dark-theme accent. Header secondary text is green-tinted rather than neutral gray.

### Neutral

Pale green surrounds white working surfaces in light mode. Dark mode uses green-black shell and green-tinted surfaces, with muted sage text. Component surfaces remain opaque even when LinkedIn uses a different theme.

### Named Rules

**The State Has Words Rule.** Color reinforces state; labels and native selected states carry its meaning.

## Typography

System UI sans throughout; no external fonts or display face. Product title is the largest text. Session figures use tabular numerals, with compact labels underneath; Details retains complete values when a number truncates.

Observed smaller roles: section headings and body at 13px, feed text and buttons at 12.5/12px, help at 12px, counts and version at 12/11px, session labels at 11px, quiet feed verdicts at 11px. Feed state labels are ordinary 12px sentence-case text, not display typography. Functional text must remain legible rather than shrunk to fit.

## Layout

Popup width is 360px with max-width 100% to accommodate classic scrollbars. Horizontal inset is 18px. Standard disclosure groups reveal secondary tasks; closed-state content fits within Chrome's 600px popup height at the reviewed default state.

Filtering uses a full-width working surface. Threshold input is a compact 64px field. Session figures share five minmax columns, with slightly more space for cost. Input grids use two equal columns; button rows and feed controls wrap naturally. Feed reasons receive a 160px preferred flex basis before wrapping.

## Elevation & Depth

Flat surfaces use tonal grouping and single separator rules, not floating card shadows. Existing switch thumbs retain a subtle physical shadow. Focus is a visible outline, not a decorative halo.

## Shapes

Small-radius rectangular controls and containers in the popup; capsule tracks for switches. In-feed annotation buttons stay pills: every action in a bar has the same shape and size. No decorative icon tiles. The existing Signal logo remains an inline vector.

## Components

### Buttons

Clear, compact native buttons. Primary uses solid accent and contrasting foreground; secondary uses opaque surface and border. Hover changes surface; keyboard focus uses a 2px outline. Disabled asynchronous actions retain legible text and use a dashed border with wait cursor.

### Inputs

Opaque surface, compact corners, 34px minimum height. Focus changes border without suppressing keyboard outline. Placeholder uses muted text at full opacity; caret follows accent.

### Mode selection

Native radio group with a filled selected segment. The selected state is reflected in the underlying input and retains a dedicated keyboard outline.

### Disclosures and reports

Single-rule groups, familiar chevrons, and at least 44px top-level summaries. Session numbers are unboxed and left aligned. Model text can truncate without stretching the popup.

### Feed controls

Closed shadow roots isolate styles and actions. Every bar paints an opaque surface, preserving readability independent of the host page. A verdict is a borderless single row: ordinary sentence-case state text, muted reason, and white pill actions. There is no tinted band, uppercase transform, coloured tick or state rule competing with the feed. A collapsed replacement is the quietest row of all: one compact line with its reason clamped to one line, because the post is meant to disappear rather than announce itself. In Active mode a kept or highlighted post carries only one right-aligned **Not interested** pill and no state text. Quiet kept rows use the same plain surface. All action buttons retain the same pill shape, typography and padding, including quiet rows. Review reasons clamp to two lines; actions group so a narrow feed moves them together. Collapsed posts, corrections, repeat notes and show/hide behavior keep their existing accessible names and focus continuity.

### Motion and browser details

Short state transitions only; no entrances. Reduced-motion disables transitions. Selection, caret, scrollbar and focus colors derive from the palette.

## Do's and Don'ts

### Do:
- **Do** preserve explicit state labels and standard controls.
- **Do** keep feed annotations visually secondary to post content.
- **Do** verify normal text contrast in light and dark themes.
- **Do** let actions wrap before squeezing reasons into unreadable slivers.

### Don't:
- **Don't** replace working controls with decorative physical-library metaphors.
- **Don't** introduce ornamental motion into daily filtering tasks.
- **Don't** use opacity to make secondary actions harder to read.
