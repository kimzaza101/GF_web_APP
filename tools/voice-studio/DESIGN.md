---
name: ARIA Voice Studio
description: Thai-first local voice workbench in ARIA's inherited Rose & Ribbon identity.
colors:
  background: "#faf6f5"
  paper: "#fffcfb"
  ink: "#281f27"
  muted: "#75616c"
  accent: "#b5263a"
  accent-hover: "#942137"
  line: "#e6d9de"
  soft: "#f7ecef"
  focus: "#a92947"
typography:
  headline:
    fontFamily: '"Noto Sans Thai", Tahoma, system-ui, sans-serif'
    fontSize: "clamp(30px, 3.3vw, 42px)"
    fontWeight: 650
    lineHeight: 1.4
    letterSpacing: "-0.025em"
  title:
    fontFamily: '"Noto Sans Thai", Tahoma, system-ui, sans-serif'
    fontSize: "21px"
    fontWeight: 650
  field:
    fontFamily: '"Noto Sans Thai", Tahoma, system-ui, sans-serif'
    fontSize: "14px"
    lineHeight: 1.7
  label:
    fontFamily: '"Noto Sans Thai", Tahoma, system-ui, sans-serif'
    fontSize: "13px"
    fontWeight: 550
  help:
    fontFamily: '"Noto Sans Thai", Tahoma, system-ui, sans-serif'
    fontSize: "12px"
    lineHeight: 1.85
rounded:
  control: "8px"
  inset: "12px"
  workspace: "16px"
spacing:
  inline: "12px"
  small: "16px"
  panel-mobile-inline: "20px"
  section: "28px"
  panel-block: "30px"
  panel-inline: "32px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "#ffffff"
    rounded: "{rounded.control}"
    padding: "12px 18px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-secondary:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.accent}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  button-text:
    textColor: "{colors.accent}"
    padding: "4px 0"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "12px 13px"
  workspace:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.workspace}"
  active-banner:
    backgroundColor: "{colors.soft}"
    rounded: "{rounded.inset}"
    padding: "16px 22px"
---

# Design System: ARIA Voice Studio

## Overview

**Creative North Star: "ARIA Rose & Ribbon"**

Mode: Operate. This is a code-led extension of the inherited ARIA identity recorded in the previous local design notes and `apps/client/src/aria-mobile.css`; there is no approved composition to reproduce. Warm paper, plum text, and rose controls form a quiet Thai-language workbench. Labels, spacing, and a shared workspace organize the task.

This document captures `static/index.html`, `static/studio.css`, and `static/studio.js`. The desktop and mobile screenshots in `.impeccable/review/` show an empty voice library, a ready engine, the original active voice, and disabled generation. Visual review disposition: **ship; no material findings within these empty-library screenshots**. New-speaker inference, sample playback, and activation were not verified with an Owner sample. Non-empty and failure states described below come from code, not visual validation.

**Key Characteristics:**

- Thai-first labels and an installed-font stack with no remote assets.
- Warm, flat surfaces with thin plum-tinted divisions.
- Rose emphasis for actions, audio marks, and focus.
- Reference preparation before synthesis in desktop and mobile reading order.

## Colors

### Primary

Rose carries primary actions, recording accents, text actions, native slider and checkbox selection, and the real reference waveform. The darker rose variant is the enabled primary-button hover. Focus rose supplies a separate visible keyboard outline.

### Neutral

Warm background surrounds the ivory paper workspace and header. Ink supports headings and field content; muted plum carries descriptions and metadata. The line token divides panels and history rows; soft rose identifies the active-voice banner and secondary-button hover.

### Semantic

The engine dot uses green when ready and amber otherwise, with a written state alongside it. Inline errors use pale rose and dark red; success notices use pale green and dark green. These state-specific colors remain in component CSS.

**The Written State Rule.** Pair colored status with written readiness or job status.

## Typography

All roles share the Thai-capable stack in the frontmatter. Noto Sans Thai is preferred when installed, with Tahoma and platform fallbacks; there is no downloaded font. Preserve Thai marks and comfortable line spacing. A screenshot's installed fallback is not a separate brand typeface.

The fluid headline introduces the task. Section titles shrink to (19px) at the mobile breakpoint. The speech textarea uses larger type (16px, line-height 1.9); ordinary fields use the field role. Helpers use the help role, and footer and small metadata can fall to (11px). Numeric speed output uses tabular figures.

## Layout

Desktop uses an (82px) header with (5vw) side padding and centered main content capped at (1340px), padded (44px 48px 0). Task introduction and engine readiness share a row; the active-voice banner spans below. The shared workspace has columns (1fr / 1.15fr), reference first and synthesis second, with panel padding (30px 32px) and a vertical divider. History and footer follow.

At widths up to (1000px), main padding becomes (30px 24px 0), panels become (25px 23px), and result actions stack. At widths up to (720px), header height becomes (68px), main padding becomes (28px 16px 0), the introduction stacks, and the header's local-PC label hides. Workspace panels stack with a horizontal divider and padding (25px 20px). History moves sample text below the name while retaining an action column; footer text aligns left. Minimum document width is (320px).

## Elevation & Depth

The implementation has no box shadows, gradients, glass, or floating layers. Depth comes from paper against the warm background, the soft active-voice band, and single-pixel borders. Nested form content stays on the shared workspace surface.

## Shapes

Controls use the small rounded form; the upload target and active banner use the inset radius; the enclosing workspace uses the largest radius. The upload target has a dashed boundary. Inputs and workspace divisions use thin solid strokes. SVG marks use outline strokes; status dots and the progress spinner are small circular exceptions.

## Components

### Buttons

Primary buttons have white text, a minimum height of (46px), and the frontmatter padding. Enabled hover darkens over (0.18s). Save and generate span their panel width. Recording uses a bordered secondary button with soft-rose hover; text actions underline on hover. The transparent refresh icon button uses (10px) padding. Disabled controls use opacity (0.5) and the not-allowed cursor.

### Inputs / Fields

Inputs, select, and textareas share paper fill and a plum-tinted stroke, with visible labels separate from placeholders. Select minimum height is (49px). Textareas resize vertically; the speech field starts at (158px). Buttons, links, and fields have a (3px) focus outline offset by (4px); the upload target uses focus-within. Checkbox and speed slider remain native rose-accented controls.

### Navigation

The single header pairs a rose waveform mark with the ARIA wordmark and quieter Voice Studio suffix. It links to local home. This build has no tabs, sidebar, or mobile menu.

### Workspace and active voice

One bordered workspace holds both task sections. The soft banner above it names the currently active voice and provides the restore-original text action. The screenshots show the original voice active and restore disabled.

### Upload and audio

The centered dashed upload area is at least (144px) high with an icon, action label, and file-format helper. Drag-over strengthens its rose treatment. A valid chosen WAV reveals a waveform derived from decoded audio samples and a native player. The decorative empty-result waveform is not an audio measurement. Native players use full available width and height (42px).

### Progress, results, and history

Generation shows written progress with a small spinner. Queued and generating history actions stay disabled and never read as completed. Completed results expose text, audio, download, and activation. Activation is gated by observed playback progress to the lesser of (2 seconds) and half the sample duration; this UI gate does not prove listening quality. History displays the latest (30) records and ellipsizes sample text. Inline notices describe errors and recovery or successful actions.

Reduced-motion CSS removes animations and transitions, including spinner rotation. History selection still requests smooth scrolling in JavaScript; do not claim all motion behavior has been independently verified.

## Do's and Don'ts

### Do:

- **Do** preserve the inherited Rose & Ribbon palette and Thai-capable font stack.
- **Do** retain reference-before-synthesis reading order when stacking panels.
- **Do** keep visible labels, focus outlines, and written status.
- **Do** distinguish empty-library visual review from real inference and listening validation.

### Don't:

- **Don't** add shadows or remote visual assets to this flat local workbench.
- **Don't** present a decorative waveform as uploaded audio data.
- **Don't** label queued generation or a saved reference as a completed preview or active voice.
- **Don't** describe untested Owner-sample playback or voice quality as verified.

## Follow-up: tuning and readiness

A native details/summary block under speed exposes Steps4–64 and CFG0–5, default32/2.0, with inline explanations and reset. The result metadata records speed/Steps/CFG; activation selects that preview’s values. Engine readiness includes measured memory and updates every10seconds. This follow-up did not receive a new browser screenshot review because the browser binding was unavailable; earlier visual disposition covers the earlier captures only.
