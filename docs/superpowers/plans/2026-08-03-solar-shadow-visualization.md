# Solar Shadow Visualization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a manually directed Sun, physically calculated Earth umbra/penumbra, illuminated orbit segments, and live satellite illumination status to the existing orbital-elements demonstration.

**Architecture:** Keep the application as a dependency-free Three.js r128 static page. Put all Sun/Earth occultation math in a small global `SolarShadow` module that works on plain numeric vectors, while `app.js` owns Three.js objects, redraw timing, and DOM updates. Physical calculations use real radii and mean Sun distance; only the displayed Sun size, Sun distance, shadow length, and opacity are teaching-scale values.

**Tech Stack:** Plain ES5-compatible JavaScript, Three.js r128 and vendored Line2 helpers, static HTML/CSS, `python3 -m http.server` for manual browser inspection.

## Global Constraints

- Follow `docs/superpowers/specs/2026-08-03-solar-shadow-visualization-design.md`.
- Preserve the geocentric inertial frame: `+X` is the vernal-equinox direction, `+Z` is north, and `XY` is the equatorial plane.
- Keep all physical distances in km.
- Use `RE = 6371`, `RS = 696340`, and `SUN_DISTANCE = 149597870.7` for shadow calculations.
- Keep the page build-free and add no third-party dependency.
- Do not add date/time ephemerides, automatic Sun motion, atmospheric scattering, volumetric light, realistic Sun/Earth display scale, or antumbra rendering.
- Do not introduce an automated test framework or elaborate error-handling layer. Use syntax checks and the final manual browser checklist only.
- Preserve all existing orbital-element controls, presets, playback, camera controls, labels, and visibility toggles.
- Do not stage or commit `.superpowers/`; it contains temporary brainstorming visuals.

## File Map

- Create `solar-shadow.js`: pure numeric Sun direction, cone dimensions, occultation state, and visible-Sun fraction.
- Modify `index.html`: solar controls, illumination legend rows, zone labels, CSS, and the new script tag.
- Modify `app.js`: solar state, Sun and light objects, shadow meshes, orbit segmentation, satellite status, and UI event wiring.
- Modify `README.md`: mention the solar-shadow demonstration while keeping the same run instructions.

---

### Task 1: Add the solar-shadow math module

**Files:**
- Create: `solar-shadow.js`
- Modify: `index.html:202-209`

**Interfaces:**
- Consumes: plain vectors shaped as `{ x: number, y: number, z: number }`, angles in degrees, and distances in km.
- Produces: `window.SolarShadow.directionFromAngles(azimuthDeg, elevationDeg)`, `window.SolarShadow.coneRadii(axialDistanceKm)`, `window.SolarShadow.classifyPosition(position, sunDirection)`, `window.SolarShadow.UMBRA_LENGTH_KM`, and `window.SolarShadow.constants`.

- [ ] **Step 1: Create the pure numeric module**

Create `solar-shadow.js` with this implementation:

```javascript
(function (root) {
  "use strict";

  var EARTH_RADIUS_KM = 6371;
  var SUN_RADIUS_KM = 696340;
  var SUN_DISTANCE_KM = 149597870.7;
  var D2R = Math.PI / 180;
  var UMBRA_LENGTH_KM = SUN_DISTANCE_KM * EARTH_RADIUS_KM /
    (SUN_RADIUS_KM - EARTH_RADIUS_KM);

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function dot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }

  function length(v) {
    return Math.sqrt(dot(v, v));
  }

  function subtract(a, b) {
    return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
  }

  function scale(v, factor) {
    return { x: v.x * factor, y: v.y * factor, z: v.z * factor };
  }

  function directionFromAngles(azimuthDeg, elevationDeg) {
    var azimuth = azimuthDeg * D2R;
    var elevation = elevationDeg * D2R;
    var horizontal = Math.cos(elevation);
    return {
      x: horizontal * Math.cos(azimuth),
      y: horizontal * Math.sin(azimuth),
      z: Math.sin(elevation)
    };
  }

  function coneRadii(axialDistanceKm) {
    var x = Math.max(0, axialDistanceKm);
    return {
      umbraKm: Math.max(0, EARTH_RADIUS_KM -
        x * (SUN_RADIUS_KM - EARTH_RADIUS_KM) / SUN_DISTANCE_KM),
      penumbraKm: EARTH_RADIUS_KM +
        x * (SUN_RADIUS_KM + EARTH_RADIUS_KM) / SUN_DISTANCE_KM
    };
  }

  function circleOverlapArea(radiusA, radiusB, separation) {
    if (separation >= radiusA + radiusB) return 0;
    if (separation <= Math.abs(radiusA - radiusB)) {
      var smaller = Math.min(radiusA, radiusB);
      return Math.PI * smaller * smaller;
    }

    var a = Math.acos(clamp(
      (separation * separation + radiusA * radiusA - radiusB * radiusB) /
      (2 * separation * radiusA), -1, 1));
    var b = Math.acos(clamp(
      (separation * separation + radiusB * radiusB - radiusA * radiusA) /
      (2 * separation * radiusB), -1, 1));
    var product = (-separation + radiusA + radiusB) *
      (separation + radiusA - radiusB) *
      (separation - radiusA + radiusB) *
      (separation + radiusA + radiusB);
    return radiusA * radiusA * a + radiusB * radiusB * b -
      0.5 * Math.sqrt(Math.max(0, product));
  }

  function classifyPosition(position, sunDirection) {
    var sunCenter = scale(sunDirection, SUN_DISTANCE_KM);
    var toSun = subtract(sunCenter, position);
    var toEarth = scale(position, -1);
    var sunDistance = length(toSun);
    var earthDistance = length(toEarth);
    var sunAngularRadius = Math.asin(clamp(SUN_RADIUS_KM / sunDistance, 0, 1));
    var earthAngularRadius = Math.asin(clamp(EARTH_RADIUS_KM / earthDistance, 0, 1));
    var separation = Math.acos(clamp(
      dot(toSun, toEarth) / (sunDistance * earthDistance), -1, 1));
    var sunDiscArea = Math.PI * sunAngularRadius * sunAngularRadius;
    var coveredArea = circleOverlapArea(
      sunAngularRadius, earthAngularRadius, separation);
    var visibleFraction = clamp(1 - coveredArea / sunDiscArea, 0, 1);
    var epsilon = 1e-6;
    var state = visibleFraction <= epsilon ? "umbra" :
      (visibleFraction >= 1 - epsilon ? "lit" : "penumbra");

    return { state: state, visibleFraction: visibleFraction };
  }

  root.SolarShadow = {
    constants: {
      earthRadiusKm: EARTH_RADIUS_KM,
      sunRadiusKm: SUN_RADIUS_KM,
      sunDistanceKm: SUN_DISTANCE_KM
    },
    UMBRA_LENGTH_KM: UMBRA_LENGTH_KM,
    directionFromAngles: directionFromAngles,
    coneRadii: coneRadii,
    classifyPosition: classifyPosition
  };
})(typeof window !== "undefined" ? window : this);
```

- [ ] **Step 2: Load the module before the application**

In `index.html`, insert the new script immediately before `app.js`:

```html
<script src="libs/OrbitControls.js"></script>
<script src="solar-shadow.js"></script>
<script src="app.js"></script>
```

- [ ] **Step 3: Run the syntax checks**

Run:

```bash
node --check solar-shadow.js
node --check app.js
```

Expected: both commands exit with status `0` and print no syntax error.

- [ ] **Step 4: Commit the math module**

```bash
git add solar-shadow.js index.html
git commit -m "feat: add solar shadow calculations"
```

---

### Task 2: Add solar controls, status rows, and zone labels

**Files:**
- Modify: `index.html:27-104`
- Modify: `index.html:127-129`
- Modify: `index.html:181-200`

**Interfaces:**
- Consumes: no JavaScript interface yet; this task only creates stable DOM IDs.
- Produces: `s-sun-az`, `v-sun-az`, `s-sun-el`, `v-sun-el`, `c-shadow-volume`, `c-orbit-light`, `lg-row-light-state`, `lg-row-light-visible`, `lg-light-dot`, `lg-light-state`, `lg-light-visible`, `zone-umbra`, and `zone-penumbra` elements for later tasks.

- [ ] **Step 1: Add compact styling for the new control group and status colors**

After the existing `.presets button:hover` rule, add:

```css
  .solar-box { --c: #ffd45c; margin-bottom: 14px; border: 1px solid rgba(255,193,7,.18);
    border-radius: 10px; background: rgba(255,193,7,.035); overflow: hidden; }
  .solar-box summary { padding: 8px 11px; color: #ffe082; cursor: pointer;
    user-select: none; font-weight: 600; }
  .solar-body { padding: 0 11px 10px; }
  .solar-slider { margin-top: 7px; }
  .solar-head { display: flex; color: #a9bce4; font-size: 12px; }
  .solar-head .val { color: #ffe082; }
  .solar-row { margin: 7px 0 0; }
  #lg-light-state { color: #fff176; }
  #lg-light-visible { color: #a5f3fc; }
  .zone-label { display: none; font-size: 12px; }
```

- [ ] **Step 2: Insert the collapsible Sun controls after the preset buttons**

Immediately after `<div class="presets" id="presets"></div>`, insert:

```html
  <details class="solar-box" open>
    <summary>☀ 太阳与阴影</summary>
    <div class="solar-body">
      <div class="solar-slider">
        <div class="solar-head"><span>太阳方位角</span><span class="val" id="v-sun-az">180°</span></div>
        <input type="range" id="s-sun-az" min="0" max="360" step="1" value="180">
      </div>
      <div class="solar-slider">
        <div class="solar-head"><span>太阳高度角</span><span class="val" id="v-sun-el">0°</span></div>
        <input type="range" id="s-sun-el" min="-90" max="90" step="1" value="0">
      </div>
      <div class="row solar-row">
        <label class="chk"><input type="checkbox" id="c-shadow-volume" checked> 阴影空间体</label>
        <label class="chk"><input type="checkbox" id="c-orbit-light" checked> 光照分段</label>
      </div>
    </div>
  </details>
```

- [ ] **Step 3: Add live illumination information to the legend**

Insert these rows after the existing “升交点” row and before the next separator:

```html
  <div class="lg-sep"></div>
  <div class="lg-item lg-line" id="lg-row-light-state">
    <span class="dot" id="lg-light-dot" style="background:#fff176"></span>
    <span class="lg-name">光照状态</span>
    <span class="lg-val" id="lg-light-state">光照</span>
  </div>
  <div class="lg-item lg-line" id="lg-row-light-visible">
    <span class="lg-name">太阳可见</span>
    <span class="lg-val" id="lg-light-visible">100%</span>
  </div>
```

- [ ] **Step 4: Add projected labels for the two shadow regions**

After the existing `el-nu` label, add:

```html
<div class="axis-label zone-label" id="zone-umbra" style="color:#9aa9c3">本影</div>
<div class="axis-label zone-label" id="zone-penumbra" style="color:#ffcc80">半影</div>
```

- [ ] **Step 5: Inspect the static layout**

Run:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`, confirm the solar group is compact, the left panel still scrolls, and the new legend rows do not overlap the scene. Stop the server after inspection.

- [ ] **Step 6: Commit the UI structure**

```bash
git add index.html
git commit -m "feat: add solar illumination controls"
```

---

### Task 3: Add the teaching-scale Sun and directional lighting

**Files:**
- Modify: `app.js:11-23`
- Modify: `app.js:63-75`
- Modify: `app.js:287-311`
- Modify: `app.js:395-413`

**Interfaces:**
- Consumes: `SolarShadow.directionFromAngles(number, number)` from Task 1 and the `solarState` angle values introduced here.
- Produces: `solarState`, `STATUS_COLORS`, `sunDirectionVector()`, `initSolarVisuals()`, `updateSunVisuals()`, `sunG`, `shadowG`, `illumOrbitG`, `solarObjs`, and a lower-ambient/stronger-directional-light scene for later tasks.

- [ ] **Step 1: Add solar state and stable status colors near the existing constants**

After `var M0 = 0;`, add:

```javascript
  var solarState = {
    azimuthDeg: 180,
    elevationDeg: 0,
    showShadowVolume: true,
    showOrbitLighting: true
  };

  var STATUS_COLORS = {
    lit: 0xfff176,
    penumbra: 0xffb74d,
    umbra: 0x60708a
  };
  var STATUS_CSS = {
    lit: "#fff176",
    penumbra: "#ffb74d",
    umbra: "#60708a"
  };
  var STATUS_TEXT = { lit: "光照", penumbra: "半影", umbra: "本影" };
```

- [ ] **Step 2: Replace the existing flat lighting and add persistent solar groups**

Replace the current ambient and directional light block with:

```javascript
  var ambientLight = new THREE.AmbientLight(0xffffff, 0.24);
  scene.add(ambientLight);
  var sunLight = new THREE.DirectionalLight(0xffffff, 1.15);
  sunLight.target.position.set(0, 0, 0);
  scene.add(sunLight);
  scene.add(sunLight.target);
```

Extend the group declarations so they read:

```javascript
  var dyn = new THREE.Group();
  var nuG = new THREE.Group();
  var arcsG = new THREE.Group();
  var eqPlaneG = new THREE.Group();
  var obPlaneG = new THREE.Group();
  var labelsG = new THREE.Group();
  var illumOrbitG = new THREE.Group();
  var sunG = new THREE.Group();
  var shadowG = new THREE.Group();
  dyn.add(arcsG); dyn.add(eqPlaneG); dyn.add(obPlaneG); dyn.add(labelsG);
  dyn.add(illumOrbitG);
  scene.add(dyn); scene.add(nuG); scene.add(sunG); scene.add(shadowG);

  var solarObjs = { sun: null, glow: null, baseOrbit: null };
```

- [ ] **Step 3: Add helpers that build and position the visible Sun**

Add these functions after `clearGroup`:

```javascript
  function sunDirectionVector() {
    var d = SolarShadow.directionFromAngles(
      solarState.azimuthDeg, solarState.elevationDeg);
    return new THREE.Vector3(d.x, d.y, d.z);
  }

  function initSolarVisuals() {
    var sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 20),
      new THREE.MeshBasicMaterial({ color: 0xffd45c }));
    var glowMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 32, 20),
      new THREE.MeshBasicMaterial({
        color: 0xffd45c, transparent: true, opacity: 0.13,
        side: THREE.BackSide, depthWrite: false
      }));
    glowMesh.renderOrder = -6;
    sunG.add(glowMesh);
    sunG.add(sunMesh);
    solarObjs.sun = sunMesh;
    solarObjs.glow = glowMesh;
  }

  function updateSunVisuals() {
    var direction = sunDirectionVector();
    var displayDistance = sceneR * 1.42;
    var displayRadius = Math.max(RE * 0.45, sceneR * 0.055);
    var displayPosition = direction.clone().multiplyScalar(displayDistance);
    solarObjs.sun.position.copy(displayPosition);
    solarObjs.sun.scale.setScalar(displayRadius);
    solarObjs.glow.position.copy(displayPosition);
    solarObjs.glow.scale.setScalar(displayRadius * 1.65);
    sunLight.position.copy(direction).multiplyScalar(sceneR * 2);
  }
```

- [ ] **Step 4: Initialize the Sun once and update its teaching scale after every static rebuild**

Call `initSolarVisuals()` once immediately after the persistent Earth/stars builder finishes and before the global scale variables are used.

At the end of `buildStatic()`, after `applyElVis()`, add:

```javascript
    updateSunVisuals();
```

Do not rebuild the Sun geometry when orbital elements change; only change position and scale.

- [ ] **Step 5: Preserve the new illumination group during `buildStatic()` cleanup**

Change the `keep` array in `buildStatic()` to:

```javascript
    var keep = [arcsG, eqPlaneG, obPlaneG, labelsG, illumOrbitG];
```

Clear `illumOrbitG` alongside the other dynamic child groups at the start of `buildStatic()`:

```javascript
    clearGroup(illumOrbitG);
```

Because the shadow and illumination groups are rebuilt repeatedly while a Sun slider is dragged, update the material loop inside `disposeObj()` so disposed `LineMaterial` objects are removed from the global registry:

```javascript
        ms.forEach(function (m) {
          if (fatMats) {
            var fatIndex = fatMats.indexOf(m);
            if (fatIndex >= 0) fatMats.splice(fatIndex, 1);
          }
          if (m.map) m.map.dispose();
          m.dispose();
        });
```

- [ ] **Step 6: Check syntax and commit the Sun lighting layer**

```bash
node --check app.js
git add app.js
git commit -m "feat: render adjustable Sun lighting"
```

---

### Task 4: Render the umbra and penumbra volumes

**Files:**
- Modify: `app.js:77-140`
- Modify: `app.js:142-198`
- Modify: `app.js:395-571`

**Interfaces:**
- Consumes: `sunDirectionVector()`, `SolarShadow.coneRadii(number)`, `sceneR`, `RE`, `shadowG`, and the `zone-umbra`/`zone-penumbra` elements.
- Produces: `solarAnchors`, `frustumSideGeometry()`, `shadowFrame()`, `shadowPoint()`, `buildShadowVolume()`, and projected zone-label behavior.

- [ ] **Step 1: Register the shadow label elements and anchors**

Near `symAnchors` and `symEls`, add:

```javascript
  var solarAnchors = { umbra: null, penumbra: null };
  var solarLabelEls = {
    umbra: document.getElementById("zone-umbra"),
    penumbra: document.getElementById("zone-penumbra")
  };
```

- [ ] **Step 2: Extend `updateOverlayLabels()` to position shadow labels**

After the existing symbol-label loop in `updateOverlayLabels()`, add:

```javascript
    ["umbra", "penumbra"].forEach(function (k) {
      var el = solarLabelEls[k], anchor = solarAnchors[k];
      if (!anchor || !labelsG.visible || !shadowG.visible) {
        el.style.display = "none";
        return;
      }
      projTmp.copy(anchor).project(camera);
      if (projTmp.z > 1 || Math.abs(projTmp.x) > 1 || Math.abs(projTmp.y) > 1) {
        el.style.display = "none";
        return;
      }
      el.style.display = "block";
      el.style.left = ((projTmp.x + 1) / 2 * w) + "px";
      el.style.top = ((1 - projTmp.y) / 2 * h) + "px";
    });
```

- [ ] **Step 3: Add reusable conical-surface geometry helpers**

Add these functions after `fanMesh()`:

```javascript
  function frustumSideGeometry(startRadius, endRadius, length, segments) {
    var vertices = [];
    for (var s = 0; s < segments; s++) {
      var a0 = s / segments * Math.PI * 2;
      var a1 = (s + 1) / segments * Math.PI * 2;
      var p00 = new THREE.Vector3(
        startRadius * Math.cos(a0), startRadius * Math.sin(a0), 0);
      var p01 = new THREE.Vector3(
        startRadius * Math.cos(a1), startRadius * Math.sin(a1), 0);
      var p10 = new THREE.Vector3(
        endRadius * Math.cos(a0), endRadius * Math.sin(a0), length);
      var p11 = new THREE.Vector3(
        endRadius * Math.cos(a1), endRadius * Math.sin(a1), length);
      vertices.push(p00, p10, p11, p00, p11, p01);
    }
    return new THREE.BufferGeometry().setFromPoints(vertices);
  }

  function shadowFrame(axis) {
    var helper = Math.abs(axis.z) < 0.9 ?
      new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
    var u = new THREE.Vector3().crossVectors(helper, axis).normalize();
    var v = new THREE.Vector3().crossVectors(axis, u).normalize();
    return { u: u, v: v };
  }

  function shadowPoint(axis, frame, x, radius, angle) {
    return axis.clone().multiplyScalar(x)
      .addScaledVector(frame.u, radius * Math.cos(angle))
      .addScaledVector(frame.v, radius * Math.sin(angle));
  }
```

- [ ] **Step 4: Build the clipped teaching-scale shadow surfaces and boundary lines**

Add this function after the helpers:

```javascript
  function buildShadowVolume() {
    clearGroup(shadowG);
    solarAnchors.umbra = solarAnchors.penumbra = null;

    var axis = sunDirectionVector().multiplyScalar(-1);
    var length = Math.min(
      Math.max(sceneR * 1.45, els.a * (1 + els.e) * 1.22),
      SolarShadow.UMBRA_LENGTH_KM * 0.95);
    var endRadii = SolarShadow.coneRadii(length);
    var rotation = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 0, 1), axis);

    var penumbra = new THREE.Mesh(
      frustumSideGeometry(RE, endRadii.penumbraKm, length, 64),
      new THREE.MeshBasicMaterial({
        color: 0xffb74d, transparent: true, opacity: 0.12,
        side: THREE.DoubleSide, depthWrite: false
      }));
    penumbra.quaternion.copy(rotation);
    penumbra.renderOrder = -5;
    shadowG.add(penumbra);

    var umbra = new THREE.Mesh(
      frustumSideGeometry(RE, endRadii.umbraKm, length, 64),
      new THREE.MeshBasicMaterial({
        color: 0x030712, transparent: true, opacity: 0.32,
        side: THREE.DoubleSide, depthWrite: false
      }));
    umbra.quaternion.copy(rotation);
    umbra.renderOrder = -4;
    shadowG.add(umbra);

    var frame = shadowFrame(axis);
    [0, Math.PI].forEach(function (angle) {
      shadowG.add(fatLine([
        shadowPoint(axis, frame, 0, RE, angle),
        shadowPoint(axis, frame, length, endRadii.penumbraKm, angle)
      ], 0xffcc80, null, 1));
      shadowG.add(fatLine([
        shadowPoint(axis, frame, 0, RE, angle),
        shadowPoint(axis, frame, length, endRadii.umbraKm, angle)
      ], 0x7f8ba3, null, 1));
    });

    var umbraLabelRadii = SolarShadow.coneRadii(length * 0.48);
    var penumbraLabelRadii = SolarShadow.coneRadii(length * 0.62);
    solarAnchors.umbra = shadowPoint(
      axis, frame, length * 0.48, umbraLabelRadii.umbraKm * 0.35, 0);
    solarAnchors.penumbra = shadowPoint(
      axis, frame, length * 0.62, penumbraLabelRadii.penumbraKm * 1.05, 0);
    shadowG.visible = solarState.showShadowVolume;
  }
```

- [ ] **Step 5: Rebuild the shadow after orbital scale changes**

At the end of `buildStatic()`, immediately after `updateSunVisuals()`, call:

```javascript
    buildShadowVolume();
```

- [ ] **Step 6: Check syntax and commit the shadow volumes**

```bash
node --check app.js
git add app.js
git commit -m "feat: render Earth umbra and penumbra"
```

---

### Task 5: Overlay illumination segments and live satellite status

**Files:**
- Modify: `app.js:315-393`
- Modify: `app.js:395-585`
- Modify: `app.js:587-603`

**Interfaces:**
- Consumes: `SolarShadow.classifyPosition(position, sunDirection)`, `STATUS_COLORS`, `STATUS_CSS`, `STATUS_TEXT`, `fatLine()`, `bases()`, `posAt()`, `illumOrbitG`, and `solarObjs.baseOrbit`.
- Produces: `plainVector()`, `classifySolarPosition()`, `addIlluminationRun()`, `buildIlluminationOrbit()`, `refreshSolarStatus()`, and `refreshSolarScene()`.

- [ ] **Step 1: Add plain-vector conversion and the shared classifier adapter**

After `sunDirectionVector()`, add:

```javascript
  function plainVector(v) {
    return { x: v.x, y: v.y, z: v.z };
  }

  function classifySolarPosition(position) {
    return SolarShadow.classifyPosition(
      plainVector(position), plainVector(sunDirectionVector()));
  }
```

- [ ] **Step 2: Keep a reference to the base orbit line**

In `buildStatic()`, immediately after creating `orbLine`, add:

```javascript
    solarObjs.baseOrbit = orbLine;
    orbLine.material.transparent = true;
```

- [ ] **Step 3: Add orbit-run construction and quarter-degree state sampling**

Add these functions before `buildStatic()`:

```javascript
  function addIlluminationRun(state, points) {
    if (points.length < 2) return;
    var line = fatLine(points, STATUS_COLORS[state], null, lineWidthPx + 1);
    line.material.userData.solarWidthOffset = 1;
    line.renderOrder = 2;
    illumOrbitG.add(line);
  }

  function buildIlluminationOrbit() {
    clearGroup(illumOrbitG);
    var B = bases();
    var firstPoint = posAt(B, 0);
    var currentState = classifySolarPosition(firstPoint).state;
    var run = [firstPoint];
    var sampleCount = 1440;

    for (var sample = 1; sample <= sampleCount; sample++) {
      var degree = sample * 360 / sampleCount;
      var point = posAt(B, degree * D2R);
      var state = classifySolarPosition(point).state;
      if (state !== currentState) {
        run.push(point);
        addIlluminationRun(currentState, run);
        run = [posAt(B, (sample - 1) * 360 / sampleCount * D2R), point];
        currentState = state;
      } else {
        run.push(point);
      }
    }
    addIlluminationRun(currentState, run);

    illumOrbitG.visible = solarState.showOrbitLighting && elVis.a;
    if (solarObjs.baseOrbit) {
      solarObjs.baseOrbit.material.opacity =
        solarState.showOrbitLighting ? 0.28 : 1;
    }
  }
```

- [ ] **Step 4: Add the satellite marker and legend status update**

Add this function after `buildIlluminationOrbit()`:

```javascript
  function refreshSolarStatus(position) {
    var result = classifySolarPosition(position);
    if (nuObjs.sat) nuObjs.sat.material.color.setHex(STATUS_COLORS[result.state]);
    document.getElementById("lg-light-dot").style.background = STATUS_CSS[result.state];
    document.getElementById("lg-light-state").textContent = STATUS_TEXT[result.state];
    document.getElementById("lg-light-state").style.color = STATUS_CSS[result.state];
    document.getElementById("lg-light-visible").textContent =
      Math.round(result.visibleFraction * 100) + "%";
  }
```

At the end of `refreshNu()`, after the `symAnchors.nu` branch, call:

```javascript
    refreshSolarStatus(pos);
```

In `applyElVis()`, keep the illumination overlay and the two status rows aligned with the existing half-major-axis and satellite visibility controls:

```javascript
    illumOrbitG.visible = solarState.showOrbitLighting && elVis.a;
    document.getElementById("lg-row-light-state").style.display =
      elVis.nu ? "" : "none";
    document.getElementById("lg-row-light-visible").style.display =
      elVis.nu ? "" : "none";
```

- [ ] **Step 5: Add a single full-scene solar refresh function**

Add:

```javascript
  function refreshSolarScene() {
    updateSunVisuals();
    buildShadowVolume();
    buildIlluminationOrbit();
    refreshSolarStatus(posAt(bases(), els.nu * D2R));
  }
```

Replace the separate `updateSunVisuals()` and `buildShadowVolume()` calls at the end of `buildStatic()` with:

```javascript
    refreshSolarScene();
```

- [ ] **Step 6: Check syntax and commit orbit/status rendering**

```bash
node --check app.js
git add app.js
git commit -m "feat: show orbit illumination status"
```

---

### Task 6: Wire the controls, document the feature, and inspect the complete demo

**Files:**
- Modify: `app.js:605-630`
- Modify: `app.js:701-730`
- Modify: `app.js:732-786`
- Modify: `README.md:1-13`

**Interfaces:**
- Consumes: all DOM IDs from Task 2 and `refreshSolarScene()` from Task 5.
- Produces: live angle sliders, independent shadow/segment toggles, correct initial UI values, unchanged preset/playback behavior, and updated run documentation.

- [ ] **Step 1: Add a solar-control value refresher**

After `refreshVals()`, add:

```javascript
  function refreshSolarVals() {
    document.getElementById("s-sun-az").value = solarState.azimuthDeg;
    document.getElementById("v-sun-az").textContent =
      solarState.azimuthDeg.toFixed(0) + "°";
    document.getElementById("s-sun-el").value = solarState.elevationDeg;
    document.getElementById("v-sun-el").textContent =
      solarState.elevationDeg.toFixed(0) + "°";
  }
```

- [ ] **Step 2: Wire both Sun direction sliders**

After the orbital-element slider listeners, add:

```javascript
  document.getElementById("s-sun-az").addEventListener("input", function (ev) {
    solarState.azimuthDeg = parseFloat(ev.target.value);
    document.getElementById("v-sun-az").textContent =
      solarState.azimuthDeg.toFixed(0) + "°";
    refreshSolarScene();
  });
  document.getElementById("s-sun-el").addEventListener("input", function (ev) {
    solarState.elevationDeg = parseFloat(ev.target.value);
    document.getElementById("v-sun-el").textContent =
      solarState.elevationDeg.toFixed(0) + "°";
    refreshSolarScene();
  });
```

- [ ] **Step 3: Wire the two independent display toggles**

Near the existing checkbox listeners, add:

```javascript
  document.getElementById("c-shadow-volume").addEventListener("change", function (ev) {
    solarState.showShadowVolume = ev.target.checked;
    shadowG.visible = solarState.showShadowVolume;
  });
  document.getElementById("c-orbit-light").addEventListener("change", function (ev) {
    solarState.showOrbitLighting = ev.target.checked;
    illumOrbitG.visible = solarState.showOrbitLighting && elVis.a;
    if (solarObjs.baseOrbit) {
      solarObjs.baseOrbit.material.opacity =
        solarState.showOrbitLighting ? 0.28 : 1;
    }
  });
```

Update the existing line-width listener so illumination overlays remain one pixel thicker after the user changes the global width:

```javascript
  document.getElementById("s-lw").addEventListener("input", function (ev) {
    lineWidthPx = parseFloat(ev.target.value);
    fatMats.forEach(function (m) {
      m.linewidth = lineWidthPx + (m.userData.solarWidthOffset || 0);
    });
  });
```

- [ ] **Step 4: Initialize the solar UI before the first static scene build**

Change the startup block to:

```javascript
  refreshVals();
  refreshSolarVals();
  buildStatic();
  updateInfo();
  animate();
```

Existing non-`nu` slider changes and preset clicks already call `buildStatic()`, so they will now rebuild illumination segments. Existing `nu` dragging and playback already call `refreshNu()`, so they will update only the current satellite status.

- [ ] **Step 5: Update the README feature description**

Replace the opening description with:

```markdown
An interactive 3D visualization of the Keplerian orbital elements (`a, e, i, Ω, ω, ν`) built with Three.js. Drag the sliders to see the geometric meaning of each element, then adjust the Sun direction to inspect the illuminated orbit, penumbra transition, Earth umbra, and live satellite illumination state. Geocentric inertial frame, units in km.
```

Do not change the existing static-server run instructions.

- [ ] **Step 6: Run syntax and diff checks**

```bash
node --check solar-shadow.js
node --check app.js
git diff --check
```

Expected: all three commands exit with status `0`.

- [ ] **Step 7: Perform the single manual browser inspection requested by the spec**

Run:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000` and check this exact sequence:

1. Default view shows the Sun, a clear Earth day/night boundary, umbra, penumbra, colored orbit segments, and a current status percentage.
2. Move azimuth from `180°` to `0°`; the Sun and shadow move to opposite sides while the status segments recompute.
3. Move elevation to `45°` and `-45°`; Sun, lighting, cones, and segments tilt together.
4. Turn off “阴影空间体”; cones, boundary lines, and their labels disappear while orbit segmentation stays visible.
5. Turn off “光照分段”; colored overlays disappear and the original cyan orbit returns to full opacity.
6. Select 空间站、GPS、Molniya and GEO presets; each rebuild completes without stale segments.
7. Play the orbit; the satellite color, state text, and visible percentage update while the shadow geometry remains stable.
8. Drag all six existing orbital-element sliders, toggle existing labels/planes/arcs, change line width, reset the camera, and confirm those existing interactions still work.

Stop the server after completing the checklist.

- [ ] **Step 8: Commit the completed feature**

```bash
git add app.js index.html solar-shadow.js README.md
git commit -m "feat: visualize solar illumination zones"
```

## Execution Notes

- Each task ends with a coherent commit so a reviewer can isolate math, UI, lighting, shadow geometry, orbit status, and final wiring.
- If transparent surfaces compete with the existing orbit fill, adjust only `opacity` and `renderOrder`; do not add a post-processing stack or new rendering dependency.
- If the left control panel becomes tall on a small viewport, rely on its existing vertical scrolling rather than increasing its width.
- The implementation is complete when the Task 6 manual checklist passes; no automated test suite is required by this plan.
