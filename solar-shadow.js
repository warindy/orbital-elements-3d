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
