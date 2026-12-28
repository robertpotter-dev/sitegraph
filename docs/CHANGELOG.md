# Changelog

Newest first. Each version has a Git tag and a GitHub release with these notes and the
single file `sitegraph.html`. How a release is made is in the [release guide](RELEASING.md).

## 2.0.0

The first version with public source. It is a rewrite: its files are in format 5, and it does
not open the files of SiteGraph 1, which are in format 4.

### The site

- Devices with a port faceplate. Select a port to see what it is cabled to, the wall jack and
  the cable, and to connect or unplug it. Duplicate a device to add the next of its kind.
- Each port shows the VLAN it is on, in a color that VLAN has on every device.
- A port has the VLAN fields of its mode: an access VLAN, or a native VLAN and what a trunk
  allows. Changing the mode gives up the others, and Checks points out any that a file still has.
- The path to the internet for any device, cabled or wireless, and what fails with it.
- Places: nested locations and rack elevations.
- Networks: address use per network, a map with one cell per address, and circuits.
- A map drawn from the cabling, with what is wireless listed under it by network.
- Fields and roles of your own.

### Keeping it right

- Checks: what looks wrong and what is still missing, room by room, each with the button
  that settles it.
- Checks reads what a trunk allows, such as `10,20,30-40` or `all`, and points out a trunk
  between a device and its gateway that does not allow the VLAN of that device.
- Every change can be undone, and each record and the site keep a log in the file.
- Hard rules are enforced on every change, and a refused change leaves nothing behind.

### The file

- The browser keeps every change by itself. Save writes the site's file in Chrome and Edge,
  opens the share sheet on a phone, and downloads a copy elsewhere.
- A file that changed in the meantime is never overwritten without asking.
- Export: the map as a PDF, and the records to a spreadsheet, CSV, a Neo4j script, or a
  plain-language digest.

### How it is built

- One self-contained file with no runtime dependencies and no network request.
- Light and dark, on a computer and on a phone.
