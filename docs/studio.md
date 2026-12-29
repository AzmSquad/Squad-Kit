---
title: Design screens in the Studio
description: Sketch screens with the AI Designer, compare options, link them into a clickable prototype, export a PDF, and hand the chosen screens to the squad as the design a ticket follows.
---

The Studio is where a designer works before a ticket is built. You describe a screen, the AI Designer draws it, you
compare a few options, pick the one you like, link the screens into a prototype you can click through, and share it
as a PDF. When a ticket is written, the squad builds it from the screens you picked.

The Studio is **off** in every project until someone turns it on.

## Turn the Studio on

Open **Settings** and find **Studio**. It reads **The Studio is off**; press **Off: turn it on**. The setting is
saved in the project's settings, so it is on for the whole team once it reaches them through git.

Terminal: `squad config set studio on`, and `squad config set studio off` to hide it again.
`squad config set studio` on its own says which it is.

While the Studio is off:

- **Studio** is not in the sidebar.
- A saved link to a Studio page shows **The Studio is off**, with a button to turn it on.
- The `squad studio` commands stop and say how to turn it on.
- New tickets do not ask whether they follow a design from the Studio.

Turning it off deletes nothing: your sketches stay in the project and come back when it is on again.

## The Studio page

**Studio** sits in the sidebar right after **Conversations**, with a small **New** badge until you first open it.
The page has two tabs, **Sketches** and **Design systems**, and **New sketch** at the end of the same row.

Each sketch is a card with a small picture of its first screen, its name, how many screens it has, and who edited it
last ("Edited 10 minutes ago by AI Designer for Sara"). The newest edit comes first. Click a card to open the sketch.

**Search sketches and screens** finds a sketch by its own name or by the name of one of its screens. A card found
by a screen shows it under **Matches**, and a click opens the sketch at that screen. The search stays in the page
address, so a reload or a link you share shows the same cards.

## Start a sketch

With no sketch yet, the Sketches tab opens on a chat box: **Describe what you want to design**. Write what the
screen is for, or start from one of the example prompts. Under the box:

- **Add a picture**: a sketch on paper, a screenshot or a reference you like. You can also paste a screenshot.
- **A screen from your app**: squad-kit starts your app if it has to and adds a picture of it, so the AI Designer
  starts from what you already have.
- **Frames**: Desktop, Mobile or both. At least one stays on.
- **Variants**: how many options of the first screen to draw, from 1 to 3.

Nothing is saved until you press **Send**. Then squad-kit makes the sketch, opens it, and the AI Designer starts at
once: it names the sketch and its first screen, and asks a question or draws.

Later, **New sketch** opens the same chat box.

## Talk with the AI Designer

Every sketch has a chat on the left. You can:

- **Ask** a question or for advice. A question changes nothing.
- **Ask for a change**, like "make the header smaller" or "add a Payment screen". Each change is saved as a new
  version of the screen, and the older versions stay.
- **Add a picture** to any message. Arabic messages and answers read right to left.

While it works, the chat lists its steps with the time so far ("Read your message", "Drawing variant B: Form",
"Saving"), and each option gets its place on the page at once, marked **Waiting**, **Drawing** or **Redrawing**.
**Stop** keeps the screens that are already finished.

If a teammate changed the same screen while the AI Designer was drawing, its drawings are kept but marked
**Not saved**. **Save them anyway** saves them as a new version on top; the teammate's version stays in the history.

The chat panel is yours to arrange: drag the line between the chat and the screen to make it wider or narrower
(double click puts it back), or press **Hide chat** to give the screen the whole width. **Show chat** brings it back,
with a dot when the AI Designer finished or needs you in the meantime. This browser remembers your choice.

Conversations stay on this computer and come back when you reopen the sketch. **New conversation** starts a fresh
one and keeps every version.

Terminal: `squad studio chat <sketch> "<message>"`. With no message it shows the conversation. `--stop` stops the
answer, `--new` starts a new conversation, and `--save-anyway` saves drawings that were kept **Not saved**.

## Screens and options

A sketch's screens are tabs along the top. **+ Add screen** at the end adds a new one: describe it in the chat, add a
picture, or say "start from a copy of Form". The AI Designer draws it to match the sketch's other screens and gives
it a name from what it shows, like "Payment". Each tab has its own delete, which asks first. Two screens in one
sketch cannot have the same name.

Ask for options ("Draw 3 variants of the Form screen") and they show side by side as cards **A**, **B** and **C**.
Option A is the one in use at first. **Use this one** on another card makes that one the screen's drawing in use;
the other cards stay, marked **Not chosen**, so you can pick them again later. You can also say "Use B" in the chat.
The AI Designer starts its next change from the option you picked.

The sketch's header shows the version in use, like **v2 in use**. There is no approval step: any screen can change
again, and an older version comes back with **Use this one**.

Terminal: `squad studio sketch pick <sketch> <screen> B`, `squad studio sketch screen add <sketch> [name]` and
`squad studio sketch screen delete <sketch> <screen>`.

## See a screen full screen

**Full screen** shows the screen alone on the whole monitor. There you can switch between Desktop and Mobile and
between the options A, B and C, and zoom:

- **−** and **+** zoom out and in, and the level shows between them.
- **Fit** shows the whole screen, and is where every screen starts. **100%** shows it at its real size.
- A zoomed screen scrolls, so you can check every part of it.
- ⌘+ zooms in, ⌘− zooms out and ⌘0 goes back to Fit (Ctrl on Windows).

Another screen or frame starts at Fit again. **Esc** or **×** goes back to the sketch, on the same screen.

## Link screens into a prototype

A sketch's header has **Screens | Prototype**. **Prototype** shows a map of every screen that has a drawing, with
arrows for the links between them, and marks the screen the prototype starts on (**Make start** moves it).

- Pick where any button or link goes: another screen, **Back**, or nowhere.
- Or press **Generate the prototype** and the AI Designer links them all for you. It asks before it replaces links
  you made.
- Tabs along the top show the flow **In use** (each screen at its drawing in use), then **Option A**, **Option B**
  and **Option C**, so you can try each option's flow.
- **Play** opens the start screen at full size. Click through it as a user would, switch Desktop and Mobile, and
  leave with **Esc** or **Close**.

A link whose button is gone from a newer drawing shows as broken, with a short warning, and Play skips it. Arabic
screens link and play right to left. The links are saved with the sketch, so teammates get them through git.

## Export a sketch to PDF

The ⋯ menu on a sketch's card and in its header has **Export sketch to PDF**. Pick the frames and the screens, and
whether to include every option of each screen. squad-kit's own browser makes one PDF, with one page per screen and
frame, right to left when the screen is. It downloads as "<sketch name>.pdf" and changes nothing in the project.

PNG, JPG, SVG and HTML exports are marked **Future** and come later.

## Rename, duplicate and delete

The ⋯ menu on each card has **Rename**, **Duplicate** and **Delete**, and a click on the sketch's name in its header
renames it (**Enter** saves, **Escape** cancels). Two sketches in a project cannot have the same name.
**Duplicate** makes "Booking copy" with every screen, all its variants (A, B, C) and older versions, the same
drawing in use, and no conversation. **Delete** asks
first and says how many screens go with it.

Terminal: `squad studio sketch list`, `rename`, `duplicate` and `delete`, with the same rules.

## Build a ticket from your screens

When the Studio is on and the project has screens, a new ticket on the Full track asks **Does this ticket follow a
design from the Studio?** before the Analyst reads it. Tick one or more screens ("Booking / Form") and press **Use these designs**,
or press **No design**.

- The ticket keeps a copy of each screen as it is now, so a later change in the Studio does not change what it
  builds. Its **Story** tab shows them as cards, with **Remove** until the build starts.
- The Analyst asks only what the screens do not show, and asks which is right when the ticket's words and a screen
  disagree.
- The Architect and the Builder get each screen as the design to follow, and the plan names the page each screen
  becomes.
- On the proof, **Design next to the build** shows each screen beside the Tester's picture of the page you got.

A ticket with no design works as before.

## Design systems

The **Design systems** tab is marked **Future** for now and does not open. The AI Designer draws without one, and
each sketch keeps the design system it follows, so it comes back when the tab does.

## The AI Designer and your settings

The AI Designer is an agent on **Harness → Agents**, like the rest of the squad, with its own steps (Draw, Change,
Design system) and its own rules in `.squad/rules/designer.md`. It only reads: it runs no commands, changes no files
and opens no web pages. squad-kit checks every answer before it saves the screens as a new version, so a broken
answer saves nothing.

Its runs count toward the number of runs at once, with tickets. A waiting Studio run goes before waiting tickets,
without stopping a ticket that already runs.

## Where your work is kept

- Sketches, their screens, every version and the prototype links are files in the project, in `.squad/studio/`, so
  the team shares them through git like the rest of `.squad/`.
- Conversations with the AI Designer, and the pictures you sent in them, stay on this computer.
