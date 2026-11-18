# Drawing your floor plan

Thuis Open has no built-in home: you draw yours, and the 3D view, the room
list and the rooms you put devices in all come from that drawing. Starting from
the example house, or tracing over a drawing of your home, makes it quicker.

Open the editor from **Settings → Floor plan → Edit floor plan** (or *Draw floor
plan* the first time), or from the setup card on the home screen. It works with
a finger, a pen, a mouse or a trackpad, on a tablet, a computer or (a bit
cramped) a phone. The floor plan can only be changed at home; from outside
(remote access) you can look at it but not save.

![The editor: tools on the left, floors at the top, details on the right](screenshots/ipad-editor.png)

## Getting around

- **Tools** sit in the column on the left (a row at the bottom on a phone).
- **Floors** are the pills at the top; **+** adds a floor on top.
- **Details** for whatever is selected sit on the right (a sheet you pull up on a
  phone). With nothing selected they show the floor: its name, height, rooms,
  tracing image and north.
- **The bar at the bottom** always says what to do next, and holds the options of
  the active tool, such as wall thickness.
- **Undo, redo and Save** are top right. Nothing you draw reaches the app until
  you save; *Not saved* under the title tells you there are changes. Closing with
  unsaved changes asks whether to save, discard or keep editing.
- **Moving around:** drag with two fingers and pinch to zoom; with a mouse, use
  the wheel to zoom and drag empty space (with the Select tool), hold Space, or
  use the middle button to pan. The buttons bottom right zoom out, show the whole
  drawing, and zoom in.

## Starting

An empty plan offers three ways in:

- **Start drawing** picks the Rectangle tool, the quickest way to put down the
  outside walls.
- **Start from the example house**: the two-storey demo house, to change into
  yours.
- **Trace a drawing**: put a photo or scan of a floor plan underneath and draw
  over it (see [Tracing a drawing](#tracing-a-drawing)).

## Walls

**Wall (W)** draws a chain of walls: tap where the first corner goes, then each
next corner. To finish, tap the starting corner (this closes the loop), tap the
last corner again, double-tap, press Enter, or use *Stop*.

**Rectangle (R)** draws four walls with a room inside in one go: drag from one
corner to the opposite one, or tap both corners.

**Thickness** is chosen in the bottom bar: *Outside* (30 cm), *Inside* (10 cm)
or *Custom* (2 to 200 cm). Until you choose, the first walls on an empty floor
are outside walls and later ones inside walls.

### Snapping

While you draw, the pointer snaps, in this order:

1. to an existing **corner**;
2. to an existing **wall**: the new wall then joins it in a T, and the old wall is
   split there by itself;
3. to **angles** of 0°, 45° and 90° from the previous corner, with the length on
   the grid;
4. in line with nearby corners, shown as a dashed guide.

The grid step follows the zoom: 1 m when zoomed far out, then 50 cm, 10 cm and
5 cm close up. Hold **Shift** (or Alt) to draw at any angle and off the grid;
corners and walls still catch, so rooms stay closed. Drawing over an existing
wall never doubles it.

### Typing lengths

With a keyboard, type a length while drawing a wall and press **Enter**: the next
corner goes that many metres along the direction you are pointing. Use a point
or a comma for decimals (`3.45` or `3,45`). Without a keyboard, draw roughly and
type the exact length in the wall's details afterwards.

### Changing walls

With **Select (V)**:

- tap a wall to see its details: length (changing it moves the end of the wall),
  thickness, and height (*Up to the ceiling*, or its own height for a low wall);
- drag a wall to move it sideways; walls attached to it stretch along, and so do
  room corners on it;
- drag a corner to move it; dropping it on the middle of another wall joins the
  two in a T.

**Delete (X)** removes whatever you tap: a wall (with its doors and windows), a
door, a window or a room. With a selection, Delete or Backspace does the same.

## Doors and windows

Pick **Door (D)**, **Window (N)**, **Opening (O)** (a gap without a door) or
**Sliding door (S)** and tap a wall. The opening is centred where you tap, on
5 cm steps. Drag it along its wall with Select to move it.

They start at common sizes, which you change in the details:

| Type | Width | Height |
| --- | --- | --- |
| Door | 90 cm | 2.10 m |
| Window | 1.20 m | from 0.90 m to 2.20 m |
| Opening | 1.00 m | 2.10 m |
| Sliding door | 2.40 m | 2.30 m |

For a window you set the sill height and the top; for the others the height.
A door also has **Hinges** (at the start or the end of the opening) and
**Opens to** (this side or the other side); *Flip* (or **F**) cycles through the
four ways a door can hang. You can change the type later too.

In 3D, doors and openings are gaps in the wall (a door with a threshold), and
windows and sliding doors get glass in a thin frame. Door swings show on the
drawing, not in 3D.

## Rooms

Rooms are what devices belong to. Pick **Room (M)** and choose in the bottom bar
how to make one:

- **Tap a space**: tap inside a space with walls all around and it becomes a room
  with exactly that outline. If the space isn't closed, the bar says so; if it
  would run into a room you already have, it says which.
- **Draw corners**: tap the corners yourself and finish on the first corner,
  with a double-tap, Enter or *Finish*. Use this for open-plan spaces where no
  wall separates, say, the kitchen from the living room.

**Find rooms** (in the floor's details, next to *Rooms*) makes a room of every
closed space that doesn't have one yet. The Rectangle tool makes a room by
itself.

A new room is called *Room* (then *Room 2*, …). In its details you set:

- **Name**: a name that says what the room is (*Kitchen*, *Slaapkamer*,
  *Garden*) also sets the type while it is still *Other*;
- **Type**: living room, kitchen, dining room, bedroom, kids' room, office,
  bathroom, toilet, hall, stairs, laundry room, storage, garage, garden or
  balcony, or other. It sets the room's icon, the look of its floor and which
  Home Assistant names point to it;
- **Inside or outside**: gardens, balconies and terraces are outside. On an upper
  floor, an outside room gets a glass railing along the edges no wall closes;
- **Surface**: how the floor looks in 3D. *Auto* follows the type (bathrooms,
  toilets and laundry rooms wet, halls, storage, garages and stairs utility,
  outside rooms outdoor, the rest wood or tiles);
- **On floor**: move the room to another floor;
- **Draw again**, or **Delete room** (it tells you how many devices would lose
  their room).

A room without an outline still works for devices but isn't in 3D; the floor's
room list shows *Not drawn yet* with a *Draw* button.

Tip: name rooms the way your Home Assistant areas are named. Device suggestions
use those names (see [HOME_ASSISTANT.md](HOME_ASSISTANT.md#how-suggestions-work)).

![A room selected on the first floor; the ground floor shows faintly underneath](screenshots/ipad-editor-room.png)

## Floors

**+** at the top adds a floor on top of the highest one. It starts one ceiling
height plus a 30 cm floor slab higher, and can take a copy of the outside walls
of the floor below (on by default), so both line up. While you draw on an upper
floor, the floor below shows faintly underneath.

In the floor's details (nothing selected) you can rename it, and change its
**Floor level** (height above the ground) and **Ceiling height**. *Delete floor*
removes it with its walls, openings and rooms; a home keeps at least one floor.
Up to 12 floors.

In the app, the 3D view shows one floor at a time with a floor switcher next to
*3D/2D*: the floors below stand underneath it, the floors above are hidden. A
lowest floor at ground level stands on a small plot of land; a flat higher up
(set its floor level, say 9 m) continues as a building below.

## Tracing a drawing

Each floor can have a tracing image under it: a photo, scan or screenshot of a
floor plan (PNG, JPEG or WebP, up to 12 MB). It is only for drawing; the app
itself never shows it.

1. In the floor's details, under **Tracing image**, choose *Add an image*.
2. **Set the scale**: tap two points on the image whose distance you know (two
   ends of a long wall work well), then type the real distance (`4.2`, `4,2`
   or `420 cm`) and *Apply*.
3. **Move** the image to line it up with walls you already drew, and adjust its
   **Opacity** and **Rotation**.
4. Draw over it. *Replace* or *Remove image* when you are done.

Images are stored with the plan on the server, and removed once no floor uses
them.

## North

In the floor's details, under **Home**, turn the compass needle to where north is
on your drawing (drag it, use the arrow keys, the turn buttons, or type the
angle). The small **N** next to the zoom buttons shows it. Thuis uses it, with
Home Assistant's home location, to light the 3D view from where the sun really
is.

## Warnings

A chip at the top tells you when something on the floor needs a look: two
openings overlapping in one wall, an opening wider than its wall, or two rooms
overlapping. *Show* selects the culprit. The plan still saves.

## Keyboard shortcuts

| Key | What it does |
| --- | --- |
| V | Select |
| W | Wall |
| R | Rectangle |
| M | Room |
| D | Door |
| N | Window |
| O | Opening |
| S | Sliding door |
| X | Delete tool |
| F | Flip the selected door |
| Delete, Backspace | Delete the selection |
| Digits, then Enter | While drawing walls: the next wall's length in metres |
| Enter | Finish the wall chain, or the room you are drawing |
| Esc | Step back: the drawing in progress, then the selection, then the tool; then close the editor |
| Shift or Alt (held) | Draw without angle and grid snapping |
| Space (held) + drag | Pan |
| + / − / 0 | Zoom in, zoom out, show the whole drawing |
| ⌘Z / Ctrl+Z | Undo (up to 100 steps) |
| ⌘⇧Z / Ctrl+Shift+Z, Ctrl+Y | Redo |
| ⌘S / Ctrl+S | Save |

## Tips

- Draw the outside first (Rectangle, or a closed chain of walls), then the inside
  walls from wall to wall: they join and split by themselves.
- Zoom in for finer snapping, and type lengths for the walls you measured.
- Close every room with walls and use *Tap a space* or *Find rooms*; draw corners
  only for open-plan spaces.
- A low wall (a kitchen counter, a half-height partition) is a wall with its own
  height.
- Save often. Undo keeps working after a save.

## How it works

### The data model

Writing a plan by hand or with an AI agent instead of drawing it? The JSON
Schema is [schema/plan.schema.json](schema/plan.schema.json), there are
[example plans](../examples/plans), and `npm run thuis -- plan validate|preview|find-rooms|push`
checks, draws and uploads a plan file: see [AI_SETUP.md](AI_SETUP.md#2-the-floor-plan).

The plan is one JSON document, defined in
[`packages/shared/src/plan.ts`](../packages/shared/src/plan.ts):

- A **plan** has a version, a `northBearing` (the compass bearing, in degrees
  clockwise from true north, of the drawing's “up”), and its **floors**.
- A **floor** has an `elevation` (metres above the ground), a ceiling `height`,
  **walls**, **openings**, **rooms** and an optional tracing `background`.
- A **wall** is a centre line from `a` to `b` with a `thickness` and an optional
  own `height`.
- An **opening** sits in a wall (`wallId`) at an `offset` from the wall's start
  to its centre, with a `type` (door, window, opening, sliding door), `width`,
  `sill` and `head`, and for doors `hinge` and `swing`.
- A **room** has an `id`, `name`, `type`, `kind` (indoor or outdoor), a
  `polygon` (empty until it's drawn) and an optional `floorStyle`.

Coordinates are metres, x to the right and y up as drawn. Devices are mapped to
**room ids**, never to geometry, so you can redraw walls and rooms freely. A
room gets its id when it is made, from the name it has then (`room`, `room-2`),
and keeps it when you rename the room, redraw it or move it to another floor.
When a room disappears from the plan, devices in it are kept without a room.

The server ([`apps/server/src/plan`](../apps/server/src/plan)) validates every
save (limits such as 12 floors and 1,500 walls per floor, unique ids across the
home, openings in walls that exist, a top above every bottom), rounds
coordinates to the millimetre and writes `<DATA_DIR>/<mode>/plan.json`
atomically. An unreadable file is set aside, not overwritten. Tracing images
are kept in `<DATA_DIR>/<mode>/plan-images/`, named by their content and
checked by their first bytes.

| API | |
| --- | --- |
| `GET /api/plan` | The plan (it also comes with the app's first snapshot) |
| `PUT /api/plan` | Save a plan; at home only. Every connected app gets the new plan right away |
| `POST /api/plan/images` | Upload a tracing image (the raw PNG, JPEG or WebP); at home only |
| `GET /api/plan/images/:id` | A tracing image |

Demo and live mode keep separate plans. The demo starts from the house in
[`packages/shared/src/demoPlan.ts`](../packages/shared/src/demoPlan.ts); a live
home starts empty.

### From plan to 3D

The browser builds the 3D view from the plan whenever it changes
([`apps/web/src/features/scene/model`](../apps/web/src/features/scene/model)):

- **Walls** are split along their length into stretches: solid wall, or an
  opening with wall below its sill and above its head. Each stretch becomes an
  upright box; windows and sliding doors get a frame and glass. Where walls meet,
  their ends are cut to close up neatly: square corners, mitres for other angles,
  and T-junctions (`joints.ts`).
- **Outside walls** are the ones with indoor rooms on one side only. In the
  cutaway, outside walls on the far side of the camera stay at full height; all
  other walls are cut at 1.10 m, like a floor plan section.
- **Rooms** each get their own floor, coloured by their surface; that is what a
  tap hits, what lights up in a lamp's colour and what tints with temperature.
- **The floor outline** (rooms and walls merged) gives the slab under each floor
  and the base: a plot of land for a house at ground level, or the building
  continuing down for a flat higher up.
- **Floors** below the active one stand at full height, floors above are hidden.
- Each floor ends up as a handful of merged meshes (all opaque wall pieces in one,
  all glass in another) plus soft contact shadows along the walls.
- **2D** is the same scene seen from straight above. Only without WebGL does the
  app draw a flat plan instead.

The server uses the plan too: it lays a grid over each floor
([`apps/server/src/plan/raster.ts`](../apps/server/src/plan/raster.ts)) to move
the demo robot through doorways and to fit a real robot's map onto your rooms.

For working on the editor without the rest of the app there is a harness:
`npm run demo`, then open `/planner-dev.html` on the web port
(`?plan=demo|empty|big`, `&theme=dark`, `&lang=nl`). See [SETUP.md](SETUP.md).
