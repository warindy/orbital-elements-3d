/* Satellite attitude composition for Three.js r128.
 * Body convention at zero LVLH attitude:
 *   +X = local along-track, +Y = opposite orbit normal, +Z = nadir.
 */
(function (root) {
  "use strict";

  var D2R = Math.PI / 180;
  var radial = new THREE.Vector3();
  var bodyX = new THREE.Vector3();
  var bodyY = new THREE.Vector3();
  var bodyZ = new THREE.Vector3();
  var basis = new THREE.Matrix4();
  var referenceQ = new THREE.Quaternion();
  var attitudeQ = new THREE.Quaternion();
  var attitudeEuler = new THREE.Euler();

  function setEulerQuaternion(target, angles, euler) {
    euler.set(
      angles.roll * D2R,
      angles.pitch * D2R,
      angles.yaw * D2R,
      "ZYX");
    target.setFromEuler(euler);
  }

  function compose(target, position, orbitNormal, attitude) {
    referenceQ.identity();
    if (attitude.reference === "lvlh") {
      radial.copy(position).normalize();
      bodyZ.copy(radial).negate();
      bodyX.crossVectors(orbitNormal, radial).normalize();
      bodyY.crossVectors(bodyZ, bodyX).normalize();
      basis.makeBasis(bodyX, bodyY, bodyZ);
      referenceQ.setFromRotationMatrix(basis);
    }

    setEulerQuaternion(attitudeQ, attitude, attitudeEuler);
    return target.copy(referenceQ).multiply(attitudeQ).normalize();
  }

  function applyTo(object, position, orbitNormal, attitude) {
    compose(object.quaternion, position, orbitNormal, attitude);
  }

  function axisLabel(text, color, position) {
    var canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    var context = canvas.getContext("2d");
    context.font = "bold 42px sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, 32, 34);
    var texture = new THREE.CanvasTexture(canvas);
    var material = new THREE.SpriteMaterial({
      map: texture, transparent: true, depthTest: false, depthWrite: false
    });
    material.userData.ignoreSolarState = true;
    var sprite = new THREE.Sprite(material);
    sprite.position.copy(position);
    sprite.scale.setScalar(0.34);
    sprite.renderOrder = 20;
    return sprite;
  }

  function createBodyAxes() {
    var axes = new THREE.Group();
    axes.name = "satellite-body-axes";
    axes.userData.isSatelliteBodyAxes = true;
    var length = 1.55, headLength = 0.28, headWidth = 0.15;
    var definitions = [
      ["X", new THREE.Vector3(1, 0, 0), 0xff5a5f, "#ff7b7f"],
      ["Y", new THREE.Vector3(0, 1, 0), 0x58d68d, "#76e6a7"],
      ["Z", new THREE.Vector3(0, 0, 1), 0x5dade2, "#7bc8ff"]
    ];
    definitions.forEach(function (definition) {
      var direction = definition[1];
      var arrow = new THREE.ArrowHelper(
        direction, new THREE.Vector3(), length, definition[2], headLength, headWidth);
      arrow.traverse(function (child) {
        if (child.material) child.material.userData.ignoreSolarState = true;
      });
      axes.add(arrow);
      axes.add(axisLabel(
        definition[0], definition[3], direction.clone().multiplyScalar(length * 1.16)));
    });
    return axes;
  }

  root.SatelliteAttitude = {
    compose: compose,
    applyTo: applyTo,
    createBodyAxes: createBodyAxes
  };
})(window);
