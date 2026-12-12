# DrawMap Phone

DrawMap for phones and tablets: https://geomaticsllc.github.io/DrawMap-Phone/?data=maine

It is the [DrawMap web page](https://github.com/geomaticsLLC/DrawMap) made for touch screens. It draws the
same layers with the same `DrawMap_LinesAndPoints.cfg` settings (symbols, fill colors, Find, Find Route).
The point symbols (`LAYERn_SYMBOL_TYPE`) are `DOT`, `SQUARE`, `TRIANGLE`, `DIAMOND`, `CROSS` and `STAR`.

Points, lines and polygons can be colored by the value of a .DBF field, with single values or with
ranges of numbers:

```
LAYER3_COLOR_FIELD=PARTY
LAYER3_COLOR_VALUES=D:BLUE:Democrat, R:RED:Republican, I:GREEN:Independent

LAYER1_COLOR_FIELD=ELEV
LAYER1_COLOR_RANGES=0-100:BLUE, 100-500:GREEN, 500+:RED
```

All the rules are in the [DrawMap README](https://github.com/geomaticsLLC/DrawMap#colors-by-value-color_field).

## Using it

| To do this | Do this |
|---|---|
| Move the map | Drag it with one finger. |
| Zoom | Pinch with two fingers, double-tap to zoom in, or use **+** and **−**. |
| Show the whole map | **Full** |
| Zoom to an area | **Window**, then drag a box over the area. Window stays on for the next box; tap **Window** again to stop. |
| Go back to the last view | **◀ Prev** (and **Next ▶**). |
| Show where you are | **Tools ▾** → **Show my location**, or the round button with the target symbol at the lower right (above the zoom box): the map centers on your location with a blue dot, zooming in to street level if the map is zoomed far out. The pale circle around the dot shows how accurate the location is. The browser asks once whether the page may use your location; the location stays on the phone. If you are outside the map's area, the map is not moved. Tap the button again to update. |
| Keep the map on you as you move | **Tools ▾** → **Follow my location**: every few seconds the map centers on your location, at the scale on the screen. The round button is blue while it follows. Dragging the map, or going to another place, pauses it (the button turns pale); tap the round button to follow again. Zooming does not pause it. Choose **Follow my location** again to stop. The screen stays on while following if the phone allows it; following stops while the phone is locked or another app is in front, and goes on when you come back. |
| See a feature's record | **Tools ▾** → **ID** (near the bottom of the list), then tap near a road or a point. **Close** keeps ID on for the next tap; **Cancel** in the record box, or choosing **ID** again, stops it. You can still drag the map in ID mode. |
| Fastest route | **Tools ▾** → **Find Route**, then tap the start point and the end point. The route is drawn and its streets are listed in miles. Each further tap adds a leg, listed after a line with the running total. **Done** finishes the route and leaves it on the map; the next tap starts a new route. **End** turns Find Route off; **✕** removes the route. |
| Go to a latitude and longitude | **Tools ▾** → **Go to Lat Lon…**, type them and tap **Go to**: the map centers there with a yellow dot. Latitude up to 45 and longitude 65 to 72 west (the minus sign may be left out). **Remove dot** in the same box removes it. |
| Copy a latitude and longitude | **Tools ▾** → **Copy Lat Lon**, then tap a spot on the map: its latitude and longitude (for example `43.657012, -70.258134`) are copied, ready to paste into Go to Lat Lon or Google Maps, and the spot gets the yellow dot. Copy Lat Lon stays on for the next tap; choose it again to stop. |
| Measure distances | **Tools ▾** → **Measure Distance**, then tap the points one after another. Each segment shows its bearing and distance, for example `Segment 1, N 45.7388 E, 1,089 ft (0.21 mi.)`, and the running total. A **+** crosshair marks the middle of the map: drag the map to put it on the next spot, and a pale green box shows the bearing and distance to it and the total with it. **Done** finishes the measurement and leaves it on the map; the next tap starts a new one. **End** turns Measure off. |
| Measure an area | **Tools ▾** → **Measure Area**, then tap the corners. The area is shaded, and its perimeter and area are shown in feet, square feet, acres and square miles; the pale green box shows them with the crosshair as the next corner. **Done** finishes the area; **End** turns Measure off. |
| Open Google Maps here | **Tools ▾** → **Launch Google Map**: Google Maps opens at the center of the map, at about the same scale. |
| Turn a layer off or on | Tap its row in the legend (the check box shows whether it is drawn). ID ignores layers that are off. |
| Help | **Tools ▾** → **How to use DrawMap Phone** |

- Find Street (on the **Tools** menu): type a street name, or part of one, and tap **Find**. One match zooms straight to it; several are listed, and a tap on a row zooms there. The
  street is highlighted in yellow until the next Find.
- Find Intersection (on the **Tools** menu): type two street names separated by `&`, for example
  `MAIN ST & ELM`, to zoom to where they meet. One name lists every intersection on that street.
- Manage Bookmarks (on the **Tools** menu): **New…** saves the current map view under a name; tap a name
  later to zoom back to it, or tap **✕** then **Delete?** to delete it. Bookmarks are kept between sessions, so they are still there the next time
  you open the page on the same phone and browser.
- Manage Markups (on the **Tools** menu): your own points and lines, each with a text, drawn on the map in
  magenta. **New…** asks Point or Line and the text; then tap the spot (a line: tap its points, then **Done**).
  The latitude, longitude and map scale are saved with it. Tap a markup in the list to go back to it at that
  scale; **Delete** removes the one picked. Markups are kept in this browser on this phone.
- Copying a location from Google Maps: in the Google Maps app, touch and hold the spot. A pin
  drops and its latitude and longitude (for example `43.49260, -70.45340`) appear in the search
  box at the top; tap them in the panel below to copy them. On a computer, right-click the spot
  instead and click the first line of the menu. Then in DrawMap Phone tap **Tools ▾** →
  **Go to Lat Lon…**, paste into **Latitude** and tap **Go to**: the map centers on that spot at its
  current scale. (Google's **Share** link does not hold the location, so copy the numbers.)

The toolbar is one row: Full, +, −, a dividing line, ◀ Prev, Next ▶, Window, Drag and **Tools ▾** (on narrow
phones Prev and Next show only their arrows). Tools lists, in groups separated by lines: Find Street, Find Intersection,
Find Route; Show my location, Follow my location, Go to Lat Lon, Copy Lat Lon, Measure Distance, Measure Area; Launch Google Map, Manage Bookmarks,
Manage Markups; ID; and the help. Choosing a tool turns the other tools off; zooming, moving the map, Prev, Next, Show my location, Follow my location, Launch Google Map and Manage Bookmarks do not. A tool that is on (Find Route, Follow my location, Copy Lat Lon, Measure Distance, Measure Area,
ID) has a check mark in the list.

Street names are shown along the roads, in black, when you zoom in to 500 feet to the inch on
the screen or closer. To keep the map readable, labels go on the longest straight stretches, overlapping
labels are left out, and a name is not repeated within about 3 inches. The layer settings are
`LAYERn_LABEL_FIELDS` (for example `StreetName,Suffix`, joined with spaces) and
`LAYERn_LABEL_SCALE` (feet to the inch: 500 for Maine, default 200), as in the DrawMap web page.

Find Route uses the road network file (`ME_E911ROADS.rgraph`, about 31 MB) built by the Windows DrawMap.
It is downloaded the first time Find Route is chosen, not when the map opens.

Bookmarks, markups, the layers turned off in the legend and the last map view are kept in the phone's
browser, one set per data set. The map opens where you left it. They are not shared with the
computer version or with other phones.

Shape files in UTM, Web Mercator, or State Plane (Transverse Mercator, for example
NAD_1983_StatePlane_Maine_West_FIPS_1802_Feet) are drawn; the projection is read from the .PRJ file.

## Data

This site has no map data of its own. `?data=maine` reads the files published with the DrawMap web
page (`DrawMap/data/maine/`, listed in its `files.json`), so both sites always show the same data:
update the data there only. The phone downloads the .shp and .shx files (about 70 MB for Maine), so
Wi-Fi is better than a cellular connection. Records (.dbf) are read only a piece at a time. The
street names for the labels come from a small names file, `ME_E911ROADS.labels` (about 0.8 MB),
written by the Windows DrawMap, so the 70 MB roads .dbf file is not downloaded.

Phones cannot open folders. On a computer, **Open Folder…** on the start page opens your own folder of Shape files
as in the DrawMap web page.

## Testing on this computer

```
powershell -ExecutionPolicy Bypass -File tools\devserver.ps1 -Port 8768
```

Then open http://localhost:8768/?data=maine. The test server serves the sample data from
`..\DrawMapWeb\data` at `/DrawMap/data/`, as GitHub Pages does. In Edge or Chrome, press F12 and turn
on the device toolbar (Ctrl+Shift+M) to see a phone-sized screen.

After changing a .js or .css file, run `tools\set-version.ps1 <n>` with a new number so phones load the
new files instead of the old ones.
