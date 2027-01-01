---
name: ExpoOS
description: A calm event CRM inside a painted-truck frame.
colors:
  primary: "#c2185b"
  primary-foreground: "#ffffff"
  primary-edge: "#860f3f"
  deep: "#073f44"
  teal: "#0b686e"
  yellow: "#ffd23f"
  marigold: "#f29a1f"
  cream: "#fff3d6"
  ink: "#15161a"
  tar: "#262a30"
  background: "#ffffff"
  foreground: "#10282b"
  muted: "#f0f6f5"
  muted-foreground: "#4b6568"
  secondary: "#e2f1f0"
  secondary-foreground: "#073f44"
  border: "#d8e6e5"
  input: "#b9cfd0"
  destructive: "#b3261e"
  success: "#256b2a"
  warning: "#8a5300"
  sidebar-foreground: "#f1faf9"
  sidebar-border: "#1c5a60"
  stage-new: "#2f86b5"
  stage-contacted: "#0b686e"
  stage-proposal: "#f29a1f"
  stage-negotiating: "#c2185b"
  stage-booked: "#2e7d32"
typography:
  display:
    fontFamily: "Yatra One, Georgia, serif"
    fontSize: "4.5rem"
    fontWeight: 400
    lineHeight: 1.25
  headline:
    fontFamily: "Yatra One, Georgia, serif"
    fontSize: "1.875rem"
    fontWeight: 400
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  figure:
    fontFamily: "Figtree, Helvetica Neue, Arial, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
    lineHeight: 1
    fontFeature: "tnum"
  title:
    fontFamily: "Figtree, Helvetica Neue, Arial, sans-serif"
    fontSize: "1rem"
    fontWeight: 700
  body:
    fontFamily: "Figtree, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: "Figtree, Helvetica Neue, Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
  code:
    fontFamily: "SFMono-Regular, Menlo, Monaco, Consolas, monospace"
    fontSize: "0.875rem"
rounded:
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "14px"
  2xl: "18px"
  full: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "0 12px"
    height: "36px"
  button-primary-large:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.lg}"
    padding: "0 16px"
    height: "40px"
  button-outline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.lg}"
    height: "36px"
  input:
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    padding: "4px 10px"
    height: "36px"
  nav-item-active:
    backgroundColor: "{colors.yellow}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    height: "32px"
  filter-selected:
    backgroundColor: "{colors.deep}"
    textColor: "{colors.cream}"
    rounded: "{rounded.lg}"
    padding: "0 12px"
  due-today:
    backgroundColor: "{colors.yellow}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "2px 6px"
  panel:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    rounded: "{rounded.xl}"
    padding: "16px"
---

# Design System: ExpoOS

## Overview

**Creative North Star: "The Painted Frame"**

ExpoOS borrows the Funded Expo painted-truck identity and holds it back. The paint lives on the frame: the deep teal shell, the zigzag stripe, the road, the yellow plate, the page title. The work areas inside stay white, quiet and fast. Tables, forms and search are plain so a sales team can scan them and a desk volunteer can find a person in seconds.

It is a product interface of moderate density: 14px body text, compact rows, one column of work inside a rounded inset panel. Touch screens get taller controls. The rejected directions are the grey-sidebar, one-accent default and the all-over festival poster.

**Key Characteristics:**
- Teal frame, white work panel.
- Pink for action, yellow for "here and now".
- Yatra One for titles and the wordmark, Figtree for everything else.
- Two painted patterns only: the zigzag stripe and the road line.
- Flat bordered panels; the primary button is the one raised object.

## Colors

Saturated truck paint on a dark teal shell, with teal-tinted neutrals inside.

### Primary
- **Bumper Pink** (primary): solid action buttons, text links, caret and accent colour, the base of the zigzag stripe, the desktop auth panel.
- **Pink Underside** (primary-edge): the 3px edge under a primary button. Nothing else.

### Secondary
- **Cab Teal** (deep): the sidebar and auth shell, and the selected state of filters and pipeline stops.
- **Panel Teal** (teal): check-in progress fill and the heavy border on the desk search field. The focus ring uses the same value.

### Tertiary
- **Number-plate Yellow** (yellow): the active navigation plate, brand mark, "Today" due tag, stripe teeth, auth frame and wordmark, text selection.
- **Marigold** (marigold): the sample-data notice (15% fill, 60% border) and the "Proposal sent" stage.
- **Road Cream** (cream) and **Tar** (tar): the road line, its stop rings, and text on Cab Teal selections.

### Neutral
- **Paper** (background): every work surface, including cards and popovers.
- **Teal Ink** (foreground) and **Faded Teal Ink** (muted-foreground): text and secondary text.
- **Mist** (muted): table headers, row and stop hover, progress track, note blocks.
- **Hairline** (border) and **Field Edge** (input): dividers and control outlines.
- **Ink** (ink): text on yellow.

### Status and Stage
- destructive, success and warning carry state. Late follow-ups use destructive on a 10% tint.
- Each pipeline stage has one hue (stage-new, stage-contacted, stage-proposal, stage-negotiating, stage-booked), shown as a dot beside its name.

### Dark theme
The same roles with new values: background `#0e1c1e`, card `#132628`, foreground `#e8f3f2`, muted-foreground `#9bbabc`, border `#274347`, primary `#ff7eab` with `#33041a` text and `#a83a66` edge, teal `#3fb3ba`, tar `#4a525d`, sidebar `#062a2e`, selected `#bfe8e6` with `#06282b` text. Yellow, marigold, pink, cream, ink and deep do not change.

### Named Rules
**The Frame, Not Fill Rule.** Paint goes on the shell, titles and wayfinding. Table rows, form fields and list bodies stay on Paper.

**The Dot Has a Name Rule.** A stage colour never appears as the only signal; the stage label sits beside or above it.

## Typography

**Display Font:** Yatra One (with Georgia)
**Body Font:** Figtree (with Helvetica Neue, Arial)
**Mono Font:** system monospace stack, for ticket codes

**Character:** A hand-painted signboard voice for naming places, over a clean friendly sans for doing work.

### Hierarchy
- **Display** (400, 4.5rem, 1.25): the ExpoOS wordmark on the desktop auth panel.
- **Headline** (400, 1.875rem, 1.25): page titles and auth titles. The sidebar wordmark uses the same face at 1.125rem.
- **Figure** (700, 1.5rem, tabular): pipeline stage counts. The arrived count uses 1.25rem.
- **Title** (700, 1rem): section headings inside panels. The lead sheet title is 1.25rem bold.
- **Body** (400, 0.875rem): rows, forms, descriptions. Names are semibold (600); attendee names at the desk are 1rem bold.
- **Label** (600, 0.75rem): due tags, contact lines (400), stage money totals.

### Named Rules
**The Signboard Rule.** Yatra One is for page titles and the wordmark. Never headings inside a panel, buttons, labels, data or numbers.

**The Lined-up Numbers Rule.** Money, counts and times use tabular figures.

## Layout

A collapsible sidebar (16rem, 2.375rem icon rail, 18rem sheet on phones) sits on the Cab Teal canvas. The page is an inset panel with an 8px margin, a 56px header and one scroller; below the medium breakpoint the panel goes edge to edge.

Page content has 16px padding (24px from medium) and 16px vertical rhythm. The dashboard splits follow-ups and check-in 2:1 from the extra-large breakpoint. Check-in is a centred column (max 48rem) with a sticky search and filter bar. Tables become stacked cards below medium. The pipeline has one stop per open stage. Scroll horizontally on phones. Show totals separately for each currency and keep Won and Lost in the closed drawer. Auth is two equal halves from large; on phones the teal half becomes a banner.

On coarse pointers, buttons and inputs grow from 36px to 44px (large from 40px to 48px), and the desk search from 48px to 56px.

## Elevation & Depth

Flat. Depth comes from the teal frame around the white panel and from hairline borders. Work panels carry no shadow. The inset panel has a faint shadow and ring from the shell, and overlays (sheet, menus) keep their library shadows.

### Shadow Vocabulary
- **Pressed edge** (`box-shadow: 0 3px 0 var(--primary-edge)`): primary buttons only. Pressing moves the button down 3px and removes the edge.

### Named Rules
**The One Raised Thing Rule.** Only the primary button has a solid edge. Do not give cards, inputs or secondary buttons one.

## Shapes

Gently rounded throughout: controls 10px, nav items and tags 8px, work panels 14px, the desktop auth frame 18px with an 8px yellow border. Stage dots, road stops and progress bars are full circles or pills. Empty states use a dashed border.

Two painted patterns: the **zigzag stripe** (yellow teeth 18px by 7px on pink) at the top of the sidebar and auth shell, and the **road line** (2px cream dashes, 14px on and 14px off, on tar) under the pipeline and at the foot of the auth frame.

## Components

### Buttons
- **Primary:** Bumper Pink, white semibold text, 10px radius, 36px (large 40px), pressed edge. Hover lightens the fill to 90%.
- **Outline / Ghost:** no edge; hover fills Mist. Ghost carries "Undo" and "Clear filters".
- **Focus:** teal border with a 3px ring at 50%.

### Inputs / Fields
- Transparent fill, Field Edge stroke, 10px radius, search icon inset at the start.
- Focus shifts the border to the ring colour with a 3px ring. Invalid uses destructive border and ring.
- The desk search is the exception: 2px teal border, 48px tall, 1rem text.

### Pickers
No native select, date or datalist controls. A closed picker looks like an input.
- **Select** (`ui/select`): short fixed lists. The chosen row is semibold with a teal check.
- **Search select** (`ui/search-select`): long closed lists such as timezones, currencies and members, with a search field at the top of the list. The search can run on the server.
- **Suggest input** (`ui/suggest-input`): free text with suggestions, such as country.
- **Date picker** (`ui/date-picker`): weeks start on Monday. Today is yellow with ink, the chosen day uses the selected colours, the days between start and end are shaded Mist-teal, and days outside the bounds are struck through.
- There is no time picker. A time of day is an input of type `time`.

### Confirmations
An action that hides or changes a record asks first in a small centred dialog (`ui/confirm-dialog`), never a browser pop-up. Failures show as text on the page.

### Cards / Containers
- Paper, 1px Hairline border, 14px radius, no shadow. Lists divide rows with hairlines; panel headers are separated by a border.

### Chips and Tags
- **Filter toggles:** outlined; pressed state is Cab Teal with cream text.
- **Due tag:** late is destructive on a tint, today is yellow with ink, upcoming is plain faded text.
- **Stage tag:** 10px dot plus name, no pill.
- **Role tag:** Secondary fill with the role name. Roles have no colours of their own.

### Navigation
- Faded near-white items on Cab Teal; hover is a 10% wash; the current page alone gets the yellow plate with ink text and semibold weight.
- The header holds the sidebar toggle, breadcrumbs, search and theme toggle.

### Pipeline Road (signature)
A bordered panel with one column per stage (name, count, value) above a road line with one coloured stop per stage. The last stop is a flag: the event. Stops filter the leads list, or link to it from the dashboard. The selected column turns Cab Teal and its stop grows.

### Sample Notice
A marigold-tinted bar with an info icon at the top of any screen showing sample data.

## Do's and Don'ts

### Do:
- **Do** keep the current page as the only yellow plate in the navigation.
- **Do** use Bumper Pink for the main action and links.
- **Do** label sample data with the sample notice.
- **Do** give touch controls at least 44px height.
- **Do** reuse the two painted patterns as they are.

### Don't:
- **Don't** put stripes, road lines or saturated fills behind tables, forms or search.
- **Don't** set Yatra One on anything but page titles and the wordmark.
- **Don't** add shadows or solid edges to work panels.
- **Don't** show a stage colour without its name.
- **Don't** let decoration slow finding and checking in a person.
