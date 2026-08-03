# orbital-elements-3d

An interactive 3D visualization of the Keplerian orbital elements (`a, e, i, Ω, ω, ν`) built with Three.js. Drag the sliders to see the geometric meaning of each element, then adjust the Sun direction to inspect the illuminated orbit, penumbra transition, Earth umbra, and live satellite illumination state. Geocentric inertial frame, units in km.

## Run

Static single-page app — dependencies are vendored, nothing to install. Start a local server and open `http://localhost:8000`:

```bash
python3 -m http.server 8000   # or: npx serve
```

You can also just double-click `index.html`, but some browsers restrict local `file://`, so a server is recommended.

## License

MIT. The vendored Three.js (r128) under `libs/` retains its own MIT license. The Earth texture (`libs/earth-tex.js`) is NASA Blue Marble imagery via the Three.js examples, embedded as a base64 data URI so WebGL texturing also works when opening the page via `file://`.
