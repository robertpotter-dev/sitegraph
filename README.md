# SiteGraph

**Document one network site as one file you own.**

Devices, ports, cabling, racks, addressing and circuits, for one building, office or home.
SiteGraph runs entirely in the browser. There is no server, no account and no network
request; the site is a JSON file that stays wherever you put it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/overview-dark.png">
  <img alt="The overview of a sample site: three internet circuits lead into a firewall, a core switch and four switches behind it, each with its ports used and the number of devices that rely on it" src="docs/images/overview-light.png">
</picture>

## Is it for you?

It fits if you look after the network of one place and want to know what is plugged in
where: which port, which wall jack, which cable, which address. It was made for the person
who knows the place, not only for network engineers.

It is not for you if you need many sites in one database, several people editing at the same
time, or something that scans the network for you. SiteGraph never touches the network. It
holds what you tell it, and tells you what is still missing.

## Try it

Open [sitegraph.robertpotter.workers.dev](https://sitegraph.robertpotter.workers.dev) and
choose **Explore the sample site**. Nothing you enter leaves your browser.

Or download `sitegraph.html` from the
[latest release](https://github.com/robertpotter-dev/sitegraph/releases/latest) and open it.
That one file is the whole app. It works from disk, from a file share or from a USB stick,
with no connection.

## What it does

**Shows what every port is cabled to.** Each device has a port faceplate. Select a port to
see the device at the other end, the wall jack and the cable, and to connect or unplug it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/device-dark.png">
  <img alt="The page of a core switch: a faceplate of 28 ports with port 3 selected, cabled to a backup NAS with a blue Cat6 cable of 2 m" src="docs/images/device-light.png" width="720">
</picture>

**Knows the path to the internet.** For any device, cabled or wireless, hop by hop, and what
fails with it: the devices that would lose their path if this one went down.

**Draws the map for you.** The topology comes from the cabling, so there is no layout to
maintain. What is wireless is listed under it, by network.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/map-dark.png">
  <img alt="The map of the sample site: a firewall above a core switch, four switches under it, and the devices on each switch in a box below it" src="docs/images/map-light.png" width="720">
</picture>

**Leads you through what a site still needs.** Checks lists what looks wrong and what is
still missing, room by room, each with the button that settles it. Someone who knows the
place and does only what it asks for ends up with a complete site. It never gets in the way:
only hard rules are enforced, on every change.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/checks-dark.png">
  <img alt="Checks: one fixed address that DHCP can give away, and under Still missing a line for each device with what it needs and a Fill in button" src="docs/images/checks-light.png" width="720">
</picture>

**Keeps places and networks.** Nested locations and rack elevations; address use per
network, a map with one cell per address, and circuits.

**Remembers every change.** Each one can be undone, and each record and the site keep a log
in the file.

**Finds anything.** Search covers everything that is filled in, notes and your own fields
included.

**Takes fields and roles of your own**, for what the forms have no place for.

**Exports** the map as a PDF, and the records to a spreadsheet, CSV, a Neo4j script, or a
plain-language digest.

**Works on a phone.** Add it to the home screen and take it to the wiring closet.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/phone-dark.png">
  <img alt="The overview of the sample site on a phone" src="docs/images/phone-light.png" width="280">
</picture>

The pictures show the sample site that comes with SiteGraph. It is made up.

## Your file

The browser keeps every change by itself, and the site is there again on the next visit.
That copy is for convenience, not for keeping: a browser can clear it, and it does not go to
your other devices.

The button at the top right is for the site's file, the one to keep, to back up and to pass
on. In Chrome and Edge it is called Save and writes to the file you opened. On a phone it
opens the share sheet. In other browsers it is called Download. It is blue while there are
changes that are not in a file yet.

If the file was changed by someone else in the meantime, nothing is overwritten: SiteGraph
asks what to do. [docs/SAVING.md](docs/SAVING.md) has all of it.

The file is plain JSON in format 5, described in [docs/SCHEMA.md](docs/SCHEMA.md). Other programs can
check a file against [docs/sitegraph.schema.json](docs/sitegraph.schema.json), a standard JSON Schema.

## Run it from source

You need Node 22 or newer.

```bash
git clone https://github.com/robertpotter-dev/sitegraph.git
cd sitegraph
npm install
npm run dev
```

Then open http://localhost:4173/. The source runs as written, with no build step.
`npm install` only fetches development tools; the app itself has no dependencies.

To produce the single file:

```bash
npm run build
```

That writes `dist/sitegraph.html`: the app, styles, fonts and sample site in one file.

To check a change:

```bash
npm run verify
```

That runs formatting, lint, type checks and the tests, then makes the single file and the
website. The tests that click through the app use the Chrome or Edge on your computer, out
of sight, and are skipped where there is none.

## Where to read next

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the code is arranged and why.
- [docs/SCHEMA.md](docs/SCHEMA.md): the file format, generated from the code.
- [docs/sitegraph.schema.json](docs/sitegraph.schema.json): the same as a JSON Schema, for other
  programs.
- [docs/SAVING.md](docs/SAVING.md): what the browser keeps and what the file is for.
- [docs/DEPLOYING.md](docs/DEPLOYING.md): putting a copy online.
- [AGENTS.md](AGENTS.md): the boundaries, and the test that holds each one.
- [docs/CHANGELOG.md](docs/CHANGELOG.md): what each version brought.
- [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md): reporting a problem, and
  what SiteGraph protects.

This is SiteGraph 2, a rewrite. It does not open the files of SiteGraph 1, which are in
format 4.

## License

[MIT](LICENSE). The fonts that come with it, Inter and JetBrains Mono, are under the
[SIL Open Font License](styles/fonts/OFL.txt).
