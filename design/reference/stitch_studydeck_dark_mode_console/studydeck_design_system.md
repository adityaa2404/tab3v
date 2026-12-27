---
name: "StudyDeck Desk Appliance"
description: "A Braun-inspired retro-modern digital desk appliance and split-flap productivity console in pure black (#000000), matte charcoal (#191919 / #242424), and oversized Anton / Barlow Condensed typography."
---

## Overview

StudyDeck is a dedicated personal study, coding, and interview-preparation console built for a `1024x600` landscape tablet (Samsung Galaxy Tab 3V, Android 4.4.4). Inspired by mechanical split-flap clocks (`flipclock.us`) and Braun desk appliances, the interface treats the screen as a physical instrument rather than a conventional web app: pure black (`#000000`) negative space, matte charcoal (`#191919` / `#242424`) flip panels, crisp `#333333` hairline dividers, and oversized condensed numerals readable from a metre away.

## Colors

Approximately 95% of the interface is pure monochrome (`#000000`, `#191919`, `#242424`, `#F5F5F5`, `#A0A0A0`, `#333333`). Accent colors—muted warm orange (`#E07A38`) and sage green (`#7C9A82`)—are reserved strictly for active functional states (active focus/timer, urgent priority, sync confirmation, and telemetry).

```yaml
colors:
  accent-orange: "#E07A38"
  accent-sage: "#7C9A82"
  temp-accent: "#E07A38"
  aqi-good: "#7C9A82"
  calendar-accent: "#E07A38"
  heatmap-high: "#7C9A82"
  subj-dsa: "#60A5FA"
  subj-dbms: "#E07A38"
  subj-hld: "#A78BFA"
  subj-lld: "#F472B6"
  subj-go: "#38BDF8"
  subj-ai: "#7C9A82"
  subj-os: "#FBBF24"
  subj-cns: "#94A3B8"
  subj-oop: "#FB7185"
  light:
    primary: "#000000"
    on-primary: "#F5F5F5"
    primary-container: "#242424"
    on-primary-container: "#F5F5F5"
    secondary: "#555555"
    on-secondary: "#FFFFFF"
    secondary-container: "#E0E0E0"
    on-secondary-container: "#191919"
    tertiary: "#333333"
    on-tertiary: "#F5F5F5"
    tertiary-container: "#777777"
    on-tertiary-container: "#060606"
    error: "#BA1A1A"
    on-error: "#FFFFFF"
    error-container: "#FFDAD6"
    on-error-container: "#410002"
    background: "#F5F5F5"
    on-background: "#191919"
    surface: "#F5F5F5"
    surface-dim: "#E0E0E0"
    surface-bright: "#FFFFFF"
    surface-container-lowest: "#FFFFFF"
    surface-container-low: "#EEEEEE"
    surface-container: "#E5E5E5"
    surface-container-high: "#DCDCDC"
    surface-container-highest: "#D0D0D0"
    on-surface: "#191919"
    surface-variant: "#E0E0E0"
    on-surface-variant: "#555555"
    outline: "#777777"
    outline-variant: "#CCCCCC"
    inverse-surface: "#191919"
    inverse-on-surface: "#F5F5F5"
    inverse-primary: "#A0A0A0"
    shadow: "#000000"
    scrim: "#000000"
  dark:
    primary: "#F5F5F5"
    on-primary: "#000000"
    primary-container: "#242424"
    on-primary-container: "#F5F5F5"
    secondary: "#A0A0A0"
    on-secondary: "#000000"
    secondary-container: "#333333"
    on-secondary-container: "#F5F5F5"
    tertiary: "#D0D0D0"
    on-tertiary: "#000000"
    tertiary-container: "#666666"
    on-tertiary-container: "#E4E4E4"
    error: "#E07A38"
    on-error: "#000000"
    error-container: "#3B1D0A"
    on-error-container: "#F5F5F5"
    background: "#000000"
    on-background: "#F5F5F5"
    surface: "#000000"
    surface-dim: "#000000"
    surface-bright: "#2E2E2E"
    surface-container-lowest: "#0D0D0D"
    surface-container-low: "#141414"
    surface-container: "#191919"
    surface-container-high: "#242424"
    surface-container-highest: "#2E2E2E"
    on-surface: "#F5F5F5"
    surface-variant: "#242424"
    on-surface-variant: "#A0A0A0"
    outline: "#666666"
    outline-variant: "#333333"
    inverse-surface: "#F5F5F5"
    inverse-on-surface: "#000000"
    inverse-primary: "#555555"
    shadow: "#000000"
    scrim: "#000000"
```

## Typography

Typography is the dominant structural element of StudyDeck:
- **Anton** for oversized split-flap clock numerals, timer displays, and primary numerical readouts.
- **Barlow Condensed** for bold, architectural headings, tile labels, and section titles.
- **Roboto** for crisp supporting labels, metadata, and form controls.

```yaml
typography:
  display-xl:
    fontFamily: "Anton"
    fontSize: 108px
    fontWeight: 400
    lineHeight: 108px
    letterSpacing: 1px
  display-lg:
    fontFamily: "Anton"
    fontSize: 64px
    fontWeight: 400
    lineHeight: 68px
    letterSpacing: 0.5px
  display-lg-mobile:
    fontFamily: "Anton"
    fontSize: 48px
    fontWeight: 400
    lineHeight: 52px
    letterSpacing: 0.5px
  display-md:
    fontFamily: "Anton"
    fontSize: 40px
    fontWeight: 400
    lineHeight: 44px
    letterSpacing: 0.5px
  display-md-mobile:
    fontFamily: "Anton"
    fontSize: 32px
    fontWeight: 400
    lineHeight: 36px
    letterSpacing: 0.25px
  headline-lg:
    fontFamily: "Barlow Condensed"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: 0.5px
  headline-md:
    fontFamily: "Barlow Condensed"
    fontSize: 20px
    fontWeight: 600
    lineHeight: 24px
    letterSpacing: 0.4px
  title-md:
    fontFamily: "Barlow Condensed"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 20px
    letterSpacing: 0.4px
  body-md:
    fontFamily: "Roboto"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
    letterSpacing: 0px
  body-sm:
    fontFamily: "Roboto"
    fontSize: 12px
    fontWeight: 400
    lineHeight: 16px
    letterSpacing: 0.1px
  label-lg:
    fontFamily: "Roboto"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
    letterSpacing: 0.3px
  label-sm:
    fontFamily: "Roboto"
    fontSize: 12px
    fontWeight: 500
    lineHeight: 14px
    letterSpacing: 0.6px
```

## Layout & Spacing

Designed for a `1024x600` landscape tablet (`800x480` minimum) with generous `#000000` negative space and flat `#333333` hairline rules separating regions instead of heavy boxed cards. Interactive touch targets are at least `44px` tall.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 12px
  gutter-lg: 16px
  gutter-xl: 24px
  section: 20px
  page-margin: 16px
```

## Elevation & Depth

Flat matte charcoal panels (`#191919`, `#242424`) set directly on pure black (`#000000`) with subtle `#333333` dividers. Zero drop shadows, zero blur, zero gradients, and zero glassmorphism. Mechanical split-flap digit panels feature a crisp horizontal split line through the vertical center.

## Shapes

Slightly rounded rectangular hardware geometry (`4px` to `12px`).

```yaml
rounded:
  sm: 4px
  DEFAULT: 8px
  md: 10px
  lg: 12px
  xl: 16px
  full: 9999px
```

## Motion & Micro-interaction

Instantaneous color and opacity transitions (`100ms`) suitable for Android 4.4.4 KitKat hardware.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 150ms
    delay: 0ms
    timingFunction: ease-out
```

## Voice & Content Strategy

- **Tone:** Sparse, instrument-like, factual. No explanatory paragraphs or SaaS marketing copy.
- **Numbers:** Oversized `Anton` numerals for time, study totals, and countdowns; `tabular-nums` for alignment.

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Badge** → `@components/badge.html` — `badge-numeric`, `badge-dot`
- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Dialog & Controls** → `@components/dialog.html` — `dialog-compact`, `dialog-confirm`, `dialog-conflict`, `expandable-row`, `native-controls`
- **Application States** → `@components/states.html` — `state-empty`, `state-offline`, `state-pending-sync`, `state-error`
- **Tabs** → `@components/tabs.html` — `tabs-horizontal`, `tabs-with-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`

## Overlays, Dialogs & Application States

All secondary workflows (timer configuration, session save/history, subject/topic CRUD, goal editing, subtasks, recurring tasks, calendar/drive management, and multi-tab settings) use compact matte-charcoal (`#191919`) modal overlays or inline expandable rows on `#000000` rather than adding extra pages:

- **Dialogs**: `max-w-[520px]`, `bg-dark-surface-container`, `border border-dark-outline-variant`, `rounded-lg`, `44px` minimum touch targets on all native `<input>`, `<select>`, and `<button>` controls.
- **Expandable Lists**: Inline toggle rows (`aria-expanded`) revealing subtasks, topic checklists, or session history without leaving the parent screen.
- **Application States**:
  - **Empty**: Centered `#191919` panel with `40px` monochrome icon, `headline-lg` title, `body-md` hint, and primary action button.
  - **Offline / Pending Sync**: Muted `#E07A38` (`accent-orange`) status dot + tabular queue count (`3 PENDING`) in the header/footer bar.
  - **Connection Failure**: Compact `#191919` banner with `#E07A38` indicator and single `Retry` button.
  - **Delete & Restore Conflict**: Two-action confirmation dialog (`Keep Local` / `Use Cloud` or `Cancel` / `Confirm Delete`) with clear record metadata.
