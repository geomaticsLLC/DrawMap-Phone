# DrawMap Phone

DrawMap for phones and tablets: https://geomaticsllc.github.io/DrawMap-Phone/?data=maine

It is the [DrawMap web page](https://github.com/geomaticsLLC/drawmap) made for touch screens. It draws the
same layers with the same `DrawMap_LinesAndPoints.cfg` settings (symbols, fill colors, Find boxes).

## Using it

| To do this | Do this |
|---|---|
| Move the map | Drag it with one finger. |
| Zoom | Pinch with two fingers, double-tap to zoom in, or use **+** and **−**. |
| Show the whole map | **Full** |
| Zoom to an area | **Box**, then drag a box over the area. |
| Go back to the last view | **◀ Prev** (and **Next ▶**). |
| See a feature's record | **ID**, then tap near a road or a point. Tap **ID** again to stop. You can still drag the map in ID mode. |
| Measure distances | **📏 Measure**, then tap the points one after another. Tap **Done** to finish. |
| Save a map view | **Bookmarks** → **New…**. Tap a name to go back to it, or **✕** then **Delete?** to delete it. |
| Find a street or an intersection | **🔍 Find** shows the Find boxes in a third row; tap it again to hide them. |
| Turn a layer off or on | Tap its row in the legend (the check box shows whether it is drawn). ID ignores layers that are off. |
| Open a folder (computers), help | **☰** |

The toolbar has two rows of buttons: the map view (Full, +, −, Box, Prev, Next) and the tools
(ID, Measure, Bookmarks, Find, ☰).

Bookmarks, the layers turned off in the legend and the last map view are kept in the phone's
browser, one set per data set. The map opens where you left it. They are not shared with the
computer version or with other phones.

Shape files in UTM, Web Mercator, or State Plane (Transverse Mercator, for example
NAD_1983_StatePlane_Maine_West_FIPS_1802_Feet) are drawn; the projection is read from the .PRJ file.

## Data

This site has no map data of its own. `?data=maine` reads the files published with the DrawMap web
page (`drawmap/data/maine/`, listed in its `files.json`), so both sites always show the same data:
update the data there only. The phone downloads the .shp and .shx files (about 70 MB for Maine), so
Wi-Fi is better than a cellular connection. Records (.dbf) are read only a piece at a time.

Phones cannot open folders. On a computer, **☰ → Open Folder…** opens your own folder of Shape files
as in the DrawMap web page.

## Testing on this computer

```
powershell -ExecutionPolicy Bypass -File tools\devserver.ps1 -Port 8768
```

Then open http://localhost:8768/?data=maine. The test server serves the sample data from
`..\DrawMapWeb\data` at `/drawmap/data/`, as GitHub Pages does. In Edge or Chrome, press F12 and turn
on the device toolbar (Ctrl+Shift+M) to see a phone-sized screen.

After changing a .js or .css file, run `tools\set-version.ps1 <n>` with a new number so phones load the
new files instead of the old ones.
