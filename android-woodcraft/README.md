# WoodCraft Studio (`com.woodcraft.studio`)

Real wood art, a woodworking library and a hands-on 3D workshop in one offline
Android app.

## Tabs

| Tab | What it does |
| --- | --- |
| Gallery | Ten bundled photo-realistic pieces (relief carving, mask, marquetry, intarsia, turned bowl, river table, jewellery box, sculpture, rocking chair, spoons) in six categories, pinch zoom, favourites, wood species and technique notes |
| Learn | Step-by-step projects, 22 tools with safety notes, 20 species (grain swatches, hardness, density, how to work them), 14 joints with an animated 3D viewer, 11 finishes, a stain and finish lab, safety and basics |
| Workshop | Build a board, frame, shelf, box, stool or side table in 3D: mark and saw each part, fit and clamp the joints, sand through the grits and wipe on finish coats; each stage is scored and the finished piece can be saved to My photos |
| My photos | Your own work from the camera or gallery, with title, species, category and notes; stored privately on the phone |

Wood grain is generated procedurally (`web/grain.js`): a log-slice model gives
flat-sawn cathedral arches, quarter-sawn stripes, rays, pores, knots and burl
for each species. The 3D view uses a bundled, pinned three.js build
(`fetch-vendor.sh`); without WebGL the workshop falls back to a 2D rub pad.

## Build

```
./android-woodcraft/build.sh     # -> WoodCraft.apk (v1+v2 signed, minSdk 23)
node android-woodcraft/tests/woodcraft.test.cjs
```

`web/img/src/` holds the unscaled gallery originals; only `img/art` and
`img/thumb` are packaged.
