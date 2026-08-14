# orbital-elements-3d

An interactive 3D visualization of the Keplerian orbital elements (`a, e, i, Ω, ω, ν`) built with Three.js. Drag the sliders to see the geometric meaning of each element, then select a UTC date to inspect the illuminated orbit, penumbra transition, Earth umbra, and live satellite illumination state. Geocentric inertial frame, units in km.

The Sun direction is derived at 12:00 UTC on the selected date with the approximate
geocentric solar model in NASA TM-105185, rather than entered as two manual
angles. The vendored Air Datepicker calendar provides date, month, and year
views, and closes after selection or when clicking outside it.

The satellite marker can be replaced with a local custom geometry file. STEP/STP,
IGES/IGS, BREP/BRP, STL, and OBJ are supported. CAD files are tessellated locally in
the browser with OpenCascade; models are automatically centered and scaled, and
the selected file is never uploaded.

Satellite attitude supports an LVLH nadir-pointing frame and an ECI inertial
frame. Roll, pitch, and yaw use intrinsic ZYX order and are composed internally
as quaternions. Imported CAD models display an attached, toggleable body-frame
triad: X is red, Y is green, and Z is blue.

The sidebar groups related controls into collapsible panels for Sun and shadow,
satellite model and attitude, and the six Keplerian elements. The elements panel
opens by default; model import, display scale, reference frame, Euler angles,
attitude reset, and the body-frame triad are kept together in the satellite panel.

## Run

Static single-page app — dependencies are vendored, nothing to install. You can
double-click `index.html` on Windows, macOS, or Linux. STEP/IGES/BREP imports use
the embedded offline WebAssembly data in this mode.

For development, start a local server and open `http://localhost:8000`:

```bash
python3 -m http.server 8000   # or: npx serve
```

When served over HTTP, the app loads the smaller binary `.wasm` asset directly;
when opened from `file://`, it lazily loads the embedded JavaScript copy only
after a CAD file is selected.

## License

MIT. The vendored Three.js (r128) under `libs/` retains its own MIT license. The Earth texture (`libs/earth-tex.js`) is NASA Blue Marble imagery via the Three.js examples, embedded as a base64 data URI so WebGL texturing also works when opening the page via `file://`.

The vendored `occt-import-js` and OpenCascade WebAssembly components retain
their LGPL-2.1/OpenCascade licenses; the corresponding notices are included in
`libs/license.occt-import-js.txt` and `libs/license.occt.txt`.

The vendored Air Datepicker 3.6.0 component retains its MIT license; its notice
is included in `libs/license.air-datepicker.txt`.
