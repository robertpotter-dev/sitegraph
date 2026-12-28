# How SiteGraph is built

SiteGraph is plain JavaScript modules, HTML and CSS written against the browser. There is
no framework and no runtime dependency. Everything below can be read top to bottom.

## The idea in one paragraph

A site is a **document**: records (nodes) and the relationships between them (edges). The
screen is drawn from the document and never the other way round. To change anything, the
interface asks for a **plan**: a list of small **operations**. The **store** applies the
plan, checks the whole document against the rules, and either keeps the result or puts
everything back. Every operation returns the operation that reverses it, which is all
that undo and redo need.

```
click ─▶ plan (core/plans) ─▶ store.commit ─▶ operations (core/ops)
                                   │                 │
                                   │          validate (core/validate)
                                   │            ok? keep : roll back
                                   ▼
                          listeners ─▶ render (ui) ─▶ working copy (store/workspace)
```

## Layers

Each layer may import only from the layers above it in this table. A test enforces that.

| Folder       | What it is                                         | Knows about the page? |
| ------------ | -------------------------------------------------- | --------------------- |
| `src/core/`  | The document: schema, rules, queries, operations   | No                    |
| `src/io/`    | Exports: spreadsheet, CSV, Cypher, digest, PDF     | No                    |
| `src/store/` | The open document, undo, and the file it came from | Yes                   |
| `src/ui/`    | Everything on screen                               | Yes                   |

### core

- `schema.js` is the single owner of facts: record types, their fields, relationship
  types, built-in roles. Forms, validation, exports and `docs/SCHEMA.md` all read it.
- `fields.js` lists what can be filled in on a record or a cable: the fields of the schema
  and the custom ones the document defines. The forms, the record pages, the search and the
  tables go by that list, so a field cannot be missing from one of them.
- `validate.js` checks a whole document and returns a list of issues, each with a stable
  code. It never throws, whatever it is given, because its input is an untrusted file.
- `graph.js` builds an index for questions: who owns this port, what is this cabled to,
  is this wireless, which network is this address in.
- `way-out.js` works out where the internet comes in, the way out from each device, and what
  is cut off when one fails. The index passes those questions on to it. The page of a
  device, the map and Overview all ask it, so they cannot disagree.
- `ops.js` is the only code that changes a document. Eleven operations, each returning
  its inverse. One that could not be reversed exactly, such as adding a record that is
  already there, is refused.
- `plans.js` turns an intention ("connect these ports", "delete this switch") into
  operations, and refuses with a readable sentence when it makes no sense.
- `definitions.js` does the same for what a site defines for itself: custom fields, roles and
  kinds of location. What is filled in goes along with a change when it can, such as the
  values of a list when a choice is renamed; otherwise the change is refused and names the
  record that stands in the way.
- `advisories.js` lists what looks wrong in a site and what is still missing from it. Neither
  is an error. What a kind of device is asked for is part of its role (`asksFor` in
  `schema.js`), so a role that a site defines is asked for the same as the one it is based on.
- `document.js` reads a file (parse, validate) and writes one canonically: the
  same site always produces the same bytes, so files diff cleanly. Keys it does not know
  are kept, wherever they are, because another program may have put them there.
- `net.js`, `roles.js`, `ids.js` and `words.js` are helpers.

### io

Each export is a function from the document to text or bytes. `tables.js` defines the
tables once; `xlsx.js` and `csv.js` only encode them. `zip.js` and `xlsx.js` are written
here rather than imported, which is what keeps the app dependency-free. Nothing here reads
a file: the one kind the app opens is a site file, and `core/document.js` reads that.

### store

- `store.js` holds the open document. `commit(plan)` is the one way in. It also stamps
  each touched record's history. Every state of the document has a number (`revision`), and
  "unsaved" means the current one is not the one the file holds. A save takes time, so it
  reports the number it wrote, not whatever is current when it ends.
- `workspace.js` connects the store to the outside: the browser's working copy (IndexedDB)
  and the file on disk (File System Access where the browser has it). It remembers the
  text it last read from or wrote to the file. Save reads the file first and writes
  nothing if it holds anything else, because another person or another tab put that there.
  It has to look before the browser asks where to save: a file that is chosen there is
  emptied at once. The working copy follows a moment after every change, or at once when
  the page goes out of sight, because a phone may not give it another moment. Once it has
  the last change and no file is being written (`isSettled`), the tab can be closed
  without a question. A working copy that no longer passes the rules is put aside, and the
  start page offers it as a download. The parts of the browser that TypeScript does not
  know yet are described in `file-access.d.ts`.
- `handOver()` in `workspace.js` gives someone a file, whether it is an export or a save where
  the browser cannot write to files. A phone gets its share sheet, and a computer a download.
  Neither says where the file went, so before the site is closed the app asks whether it
  arrived. Such a save does not take turns with the others, because a phone may never say how
  its sheet was closed.

### ui

- `html.js` is a tagged template that escapes every value. All markup goes through it; a
  test forbids `innerHTML` anywhere else.
- `app.js` is the wiring: routes, the action table (`data-action="…"` on a button names
  an entry in it), and dialogs.
- `sections.js` lists the sections of the app, with their names and addresses. The menu and
  the titles of the pages are made from it.
- `shell.js` is the frame; `views/` has one file per page; `forms.js` builds record
  forms from the schema, and reads back only what was changed in them; `defining.js` does so
  for fields, roles and kinds of location; `dialogs.js` wraps the native `<dialog>`.
- `views/checks.js` is what someone goes by while a site is filled in. What looks wrong is
  listed by kind, since the same step settles all of one kind. What is missing is listed by
  room, with one line for each device, since that is how someone goes around with it. Every line
  has the button that settles it, and leaves the page where it is. A record has its own lines at
  the top of its page as well. Where to find a serial number and the like is said in the form,
  while the field is blank: those words are `where` in `schema.js`.
- `table.js` is every table: which columns a list has, what someone chose to see and to sort
  by, and how that is drawn. A list names the few columns that need some working out; every
  other field of the record, custom ones included, can be added from its Columns menu. The
  choice is kept in local storage and holds for every site.
- `views/map.js` lays the map out, in the arrangement that fills a window best, as a list of
  lines, boxes, dots and words. The page makes an SVG of that list and `io/pdf.js` a PDF, so
  both show the same map.
- `map-view.js` moves around in the map. All of it comes down to one thing: a spot of the map is
  put at a point of the screen, in some size. For a drag that point is the finger or the mouse,
  for a pinch the middle between two fingers, for a scroll with ⌘ or Ctrl the mouse, and for a
  button the middle of the window. The browser keeps where that is, as how far it is scrolled.
  The address of the map can name a device (`#/map/dev-…`), which is then marked and in the
  middle. Show on map leads there, and Jump to… leaves the address like that. The dots behind
  the map are dotted lines in the same drawing, not a background: Safari makes the space between
  the tiles of a background a whole number of pixels, so they trembled in a pinch.
- `views/shape.js` is the drawing on Overview. A small site is drawn whole. On a bigger one,
  such as a site with four IDFs, the drawing stops at what all switches hang from, and the
  switches are listed under it by the closet they are in.
- What can be decided without a page is in small files that are tested without one:
  `state.js` (what someone is looking at, beside the address), `shortcuts.js` (what a key
  press asks for), `focus.js` (where the keyboard goes after a redraw), `saving.js` (what the
  button for the file is called, what to say after a save and before a site with unsaved changes
  is closed, and when a second tab has a site open) and `deleting.js` (what to say before a
  record goes).
- What cannot is tested in a browser. The `test/app*.test.js` files click through the app in the
  Chrome or Edge of this computer: out of sight, with an empty profile and without a network. Where
  there is none these tests are skipped.

A render redraws the page from the document. That is simple, and fast enough for a site.
It keeps the scroll position, and gives the keyboard back to the control that had it, so
typing in a filter is not disturbed. When that control is gone, the keyboard goes to the
part of the page it was in. On Checks it goes on to the next line instead (`data-next`).

Going back shows a page the way it was left: how far it was scrolled, what was folded open,
where the map was, the port that was open, and the search that led on from it. The same goes
for the page that a search was opened on, once the search is closed. `position.js` reads all
that can be seen off a page and puts it back.

## Screen sizes

Navigation takes one of three forms, chosen by the width of the window, not by a guess
about the device:

- **60rem and wider**: the full rail sits beside the page, and the search box is in the bar
  above it.
- **40rem to 60rem** (half a screen, a tablet, an unfolded phone, a phone on its side): a
  strip of icons takes the place of the rail. The menu button at its top lays the full rail
  over the page. On a low screen the strip and the space around everything close up.
- **Under 40rem** (a phone): the sections are a row of tabs under the top bar, which has the
  menu button. The document itself scrolls here, not a panel inside it, and the details of
  a selected port stay at the bottom while the ports scroll behind them. They lie over the
  search button for as long.

Safari on a phone paints a page on under its own bar at the bottom, but it cuts off whatever is
pinned right above that bar. So no more is pinned there than has to be, the shadow of what is
ends before that line, and the map is higher than the screen by `--under-bar`.

Where there is a finger in place of a mouse, search is a round button at the bottom right
below 60rem, and so it is on every phone. A folding phone needs no layout of its own: closed
it is a phone, and open, half open or turned it has the strip. Someone who unfolds or turns a
phone goes on with what was at the top of the page, or in the middle of the map. That is held
on to as a part of the page and not as a number of pixels, since everything gets another
width, and often something else scrolls. It is in `position.js` and `map-view.js`.

The header of a page, tables, the drawing on Overview, the ports of a switch and the tree of
places go by the room they have themselves, not by the window. The columns of a table shorten
what is in them first. Then the less important ones step aside, until someone chooses the
columns: then all of those are there, and the table scrolls sideways when it has to, with a
line beside its first column while others are behind it. Touch screens get larger targets
through `pointer: coarse`, whatever their width. Paper gets the page in one column without
anything to press, always in the light colors, and the map on one sheet. Navigation, touch and
paper are in the last part of `styles/app.css`.

## Where buttons go

A button that does the same thing is in the same place on every page.
`test/app-layout.test.js` measures that in four sizes.

- **The whole site**: the top bar. Search is at the left, and Undo, Redo, Add and Save are at
  the right. Save is only about the file. On a phone it opens the share sheet, and where the
  browser can neither do that nor write to a file it is called Download. The map is there to
  look at, so it has none of those four.
- **The page**: `pageHead` in `parts.js` is the header of every page. Its buttons are at the
  right end of its first line, right under Save. The one that is used most is last, and what
  deletes is a quiet one before it.
- **A list**: what narrows it stands between the title and the button for its columns, which is
  only a glyph, so that all of it stays on one line in a narrow window and on a phone.
- **A part of a page**, such as the ports, one port or its cable: the right end of its own
  line, in the same order. Show on map is in that place on the path to the internet.
- **A line in a list**, such as an address or something on Checks: the right end of that line.
- **Copying**: a glyph right behind what is copied. `isCopied` in `core/fields.js` says which
  fields have one: those that hold an address, a serial number or another identifier. It is on
  the page of a record and not in lists. With a mouse it waits until someone points at it.
- **Adding** is the Add button in the top bar. A page has one of its own only while it is
  empty, or where it adds something in one place, such as ports to a device or a field to the
  site: then it is at the right end of the line with the heading. A list in a form ends with
  what it does not have yet, such as New role… or New location….
- **Going on**, in a dialog: the right end, after Cancel. A form that shows what is there has
  only Close in that place, until something in it is changed. Then it is Done, after Cancel. It
  is not called Save, because the change is not in the file yet. A third answer, such as It is
  on Wi-Fi, is at the left end, away from both. It is red when something is lost with it, as
  with Discard changes.
- **The map**: its controls are at the bottom left, clear of the round search button.
- **Files made from the site** are on Export, all of them, the PDF of the map included.

Blue is for the one button that leads on: Save while there are changes, the main button of a
dialog or an empty page, and the round search button.

## The sample site

`src/sample/prairie-marsh-motors.json` is written by `tools/sample.mjs` (`npm run sample`)
and a test fails if the two disagree. Tests do not read it; they use the small fixture in
`test/fixtures/`, so the sample can grow without changing what any test means.

## The icon

`styles/icon.svg` is the one drawing of the mark. Phones want a PNG for a page added to
the home screen, so `tools/icon.mjs` (`npm run icon`) paints `styles/icon.png` from it;
run that after changing the SVG. The build puts both inside the file.

## Decisions worth knowing

- **Only the current file format opens.** A file says which format it is in, and one in
  another format is refused in a sentence that says so. This is format 5, the first that is
  not the one of SiteGraph 1. Nobody had a file in format 4 to keep, so nothing here upgrades
  one. By the next change of format people will have files, and it has to come with an upgrade.
- **The network of an address is worked out, not stored.** It is the narrowest network around
  the address. So the file cannot have it wrong, and either of the two can be added first. An
  address in no network is allowed, and Checks points it out. Which network a device leases
  from by DHCP cannot be worked out, so that is a relationship in the file.
- **Site files only.** SiteGraph opens its own files and nothing else. Making one out of
  spreadsheets and exports from other programs takes guessing and matching, so that is a
  program of its own. What it hands over is a site file, checked like any other when opened.
- **Hard rules and advisories are separate.** A document that breaks a hard rule cannot
  be opened or produced. Advisories never block, because real sites are untidy.
- **Checks can be finished.** Something is missing only when someone will need it to find a
  device, to reach it or to get help with it, when it applies to a device of that kind, and when
  whoever is there can settle it. So what a device does not have is an answer: None as its IP
  assignment, or none in a field. A list that is never empty is one that nobody looks at. A test
  makes a site out of nothing by doing only what Checks says, until it says nothing any more.
- **No network, by policy and by test.** The page's Content-Security-Policy forbids
  connections, and `test/boundaries.test.js` fails if the source mentions one.
- **The map has no saved layout.** It is computed from the cabling each time, so it
  cannot go stale and there is nothing to arrange. The devices the internet comes in on are
  the top row, and every other device hangs from the next stop on its way out. A second line
  that no cable can be drawn to from there, such as a backup modem on a switch behind the
  firewall, is drawn where it is plugged in. A device wired through another endpoint (a PC
  plugged into a desk phone) is drawn indented under it, unless the site hangs from it. What
  is not cabled is listed under the drawing: wireless devices by network, then those with a
  port and no cable, then those with neither a cable nor a network.
- **No ports means wireless.** A device with a cable is cabled. One without a port cannot be,
  so if it has an address or leases one, it is wireless, and nobody is asked for its cable. One
  that has a port and no cable is not cabled yet, and Checks says so. Connect has It is on Wi-Fi
  for when that is why: it takes the ports away. Two kinds differ:
  infrastructure is always meant to be cabled, so without ports it is asked for them, and
  laptops and tablets are wireless even with a port, because they are seldom plugged in there.
  It is worked out in `connectionOf` of `graph.js`. A field for it could contradict the cabling.
- **The way out is a reading of the file, not a fact in it.** The file records cables and
  circuits, not which way traffic flows. `way-out.js` reads them like this:
  - The internet comes in where an internet circuit lands. If that port is cabled to a modem
    or a router, it comes in through that.
  - Traffic goes through a firewall wherever there is one to go through, even if the cabling
    also shows a way around it.
  - What stands between a firewall and the internet is outside that firewall. On the way to a
    second line, that is only what has nothing else plugged into it.
  - Where no internet circuit lands on anything, the modems stand in for it, or else the
    firewalls, or else the routers. The pages then say what is missing, and never that
    nothing fails.
  - Where one does, a modem without a circuit is not counted as a backup.
  - A wireless device is on one of the access points, and the file does not say which: those
    with a way out through the gateway of its network, or all of them where that is not known.
    Its way goes on where theirs meet, and it fails when all of them do. A Wi-Fi router is an
    access point too. Where there is none, it is taken to be on the gateway itself.

  It cannot tell whether a second line takes over by itself. A site that is read wrongly is
  fixed there and nowhere else, with a test in `core-way-out.test.js` that shows the layout.

- **Types without a compiler.** Types are JSDoc comments checked by `tsc`; what runs in
  the browser is the file you read. Type checking currently covers `core`, `io` and the
  store, not the views.

## What is not here

A tablet "walk the site" mode, offline install as an app, and patch
panel port mapping. None of these needs a change to the layers above.
