/* 轨道六根数 交互式 3D 演示 v3
 * 坐标系：惯性系，原点在地心
 *   +X → 春分点方向(♈)，+Z → 北极，XY 平面 = 参考面(赤道面)
 * 单位：km
 * 平面可视化：赤道面 = 固定半径圆盘 + 轮廓环 + 赤道亮环（地球赤道的延展）
 *            轨道面 = 同心圆盘(包住轨道) + 轮廓环 + 极网格；i 角附二面角楔形
 */
(function () {
  "use strict";

  var MU = 398600.4418;
  var RE = 6371;
  var D2R = Math.PI / 180;

  var els = { a: 26560, e: 0.3, i: 40, Om: 60, w: 45, nu: 30 };
  var playing = false;
  var animSpeed = 1;
  var M0 = 0;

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

  var COLORS = {
    a: 0x4dd0e1, e: 0x80deea, i: 0xffb300,
    Om: 0x69f0ae, w: 0xb388ff, nu: 0xff8a80
  };

  // ---------- 场景 ----------
  var container = document.getElementById("scene");
  var renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  container.appendChild(renderer.domElement);

  var scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1020);

  var camera = new THREE.PerspectiveCamera(
    45, container.clientWidth / container.clientHeight, 100, 1e7);
  camera.up.set(0, 0, 1);
  camera.position.set(70000, -90000, 55000);

  var controls = new THREE.OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;

  // 左侧控制面板占据约 (16 + 348 + 16)px，三维主体应在该面板右侧的剩余可视区域居中，
  // 而非按整个画布居中。用 setViewOffset 把投影轴向左平移面板宽度的一半，
  // 使原点(地心)落在右侧区域的中心。
  function panelOffset() {
    var p = document.getElementById("panel");
    if (!p) return 0;
    var r = p.getBoundingClientRect();
    return r.right + 16; // 面板右边缘 + 右侧 16px 间距
  }
  function applyViewOffset() {
    var w = container.clientWidth, h = container.clientHeight;
    var left = panelOffset();
    if (left <= 0 || left >= w) { camera.clearViewOffset(); return; }
    // visible 中心在 left + (w - left) / 2 = (w + left) / 2
    // 相对画布中心 (w/2) 偏右 (left/2) → offsetX = -left/2 使内容右移
    camera.setViewOffset(w, h, -left / 2, 0, w, h);
  }
  applyViewOffset();

  var ambientLight = new THREE.AmbientLight(0xffffff, 0.24);
  scene.add(ambientLight);
  var sunLight = new THREE.DirectionalLight(0xffffff, 1.15);
  sunLight.target.position.set(0, 0, 0);
  scene.add(sunLight);
  scene.add(sunLight.target);

  var dyn = new THREE.Group();
  var nuG = new THREE.Group();
  var arcsG = new THREE.Group();
  var eqPlaneG = new THREE.Group();   // 赤道面（参考面）相关对象
  var obPlaneG = new THREE.Group();   // 轨道面相关对象（现为轨道填充替代，保留空组）
  var labelsG = new THREE.Group();
  var illumOrbitG = new THREE.Group();
  var sunG = new THREE.Group();
  var shadowG = new THREE.Group();
  dyn.add(arcsG); dyn.add(eqPlaneG); dyn.add(obPlaneG); dyn.add(labelsG);
  dyn.add(illumOrbitG);
  scene.add(dyn); scene.add(nuG); scene.add(sunG); scene.add(shadowG);

  var solarObjs = { sun: null, glow: null, baseOrbit: null };

  // HTML 覆盖层标签：世界坐标锚点 + 对应 DOM 元素
  var axisTips = { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() };
  var axisArrows = {};
  var axisFullLen = 1;
  var axLabelEls = {
    x: document.getElementById("ax-x"),
    y: document.getElementById("ax-y"),
    z: document.getElementById("ax-z")
  };
  // 角度符号（Ω/i/ω/ν）锚点，null 表示当前不显示
  var symAnchors = { Om: null, i: null, w: null, nu: null };
  var symEls = {
    Om: document.getElementById("el-Om"),
    i: document.getElementById("el-i"),
    w: document.getElementById("el-w"),
    nu: document.getElementById("el-nu")
  };
  var solarAnchors = { umbra: null, penumbra: null };
  var solarLabelEls = {
    umbra: document.getElementById("zone-umbra"),
    penumbra: document.getElementById("zone-penumbra")
  };
  var projTmp = new THREE.Vector3();

  // 六根数显示/隐藏状态（点击左侧面板标题行切换）与对应的场景对象
  var elVis = { a: true, e: true, i: true, Om: true, w: true, nu: true };
  var elObjs = { a: [], e: [], i: [], Om: [], w: [] };

  // 每帧更新覆盖层标签：
  // 轴标签直接钉在坐标轴末端；若末端在相机后方或完全超出视口则隐藏。
  // 坐标轴保持固定世界长度，避免缩放视角时 Ω 弧与 +X 轴断开。
  // 角度符号直接投影到各自弧线的中点位置
  function updateOverlayLabels() {
    var w = container.clientWidth, h = container.clientHeight;
    ["x", "y", "z"].forEach(function (k) {
      var el = axLabelEls[k];
      if (!labelsG.visible) { el.style.display = "none"; return; }
      projTmp.copy(axisTips[k]).project(camera);
      if (projTmp.z > 1 ||
          Math.abs(projTmp.x) > 0.92 || Math.abs(projTmp.y) > 0.88) {
        el.style.display = "none"; return;
      }
      el.style.display = "block";
      el.style.left = ((projTmp.x + 1) / 2 * w) + "px";
      el.style.top = ((1 - projTmp.y) / 2 * h) + "px";
    });
    ["Om", "i", "w", "nu"].forEach(function (k) {
      var el = symEls[k], a = symAnchors[k];
      if (!a || !labelsG.visible || !arcsG.visible || !elVis[k]) {
        el.style.display = "none"; return;
      }
      projTmp.copy(a).project(camera);
      if (projTmp.z > 1) { el.style.display = "none"; return; }
      // 轻微钳制在视口内，避免贴近边缘时标签被裁掉一半
      var cx = Math.max(-0.96, Math.min(0.96, projTmp.x));
      var cy = Math.max(-0.92, Math.min(0.92, projTmp.y));
      el.style.display = "block";
      el.style.left = ((cx + 1) / 2 * w) + "px";
      el.style.top = ((1 - cy) / 2 * h) + "px";
    });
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
    // 打开的符号说明跟随符号移动；符号被隐藏时自动关闭
    if (openSym) {
      if (symEls[openSym].style.display === "none") hideSymTip();
      else positionSymTip();
    }
  }

  // ---------- 工具 ----------
  function disposeObj(o) {
    o.traverse(function (c) {
      if (c.geometry) c.geometry.dispose();
      if (c.material) {
        var ms = Array.isArray(c.material) ? c.material : [c.material];
        ms.forEach(function (m) {
          if (fatMats) {
            var fatIndex = fatMats.indexOf(m);
            if (fatIndex >= 0) fatMats.splice(fatIndex, 1);
          }
          if (m.map) m.map.dispose();
          m.dispose();
        });
      }
    });
  }
  function clearGroup(g) {
    while (g.children.length) { var c = g.children[0]; g.remove(c); disposeObj(c); }
  }

  function sunDirectionVector() {
    var d = SolarShadow.directionFromAngles(
      solarState.azimuthDeg, solarState.elevationDeg);
    return new THREE.Vector3(d.x, d.y, d.z);
  }

  function plainVector(v) {
    return { x: v.x, y: v.y, z: v.z };
  }

  function classifySolarPosition(position) {
    return SolarShadow.classifyPosition(
      plainVector(position), plainVector(sunDirectionVector()));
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

  // ---------- 宽线（Line2，linewidth 单位 px，普通 Line 的线宽在浏览器中无效） ----------
  var fatMats = [];      // 所有 LineMaterial，便于统一调宽/更新分辨率
  var lineWidthPx = 2;

  function regMat(m) {
    m.resolution.set(container.clientWidth, container.clientHeight);
    fatMats.push(m);
    return m;
  }
  function flatPts(pts) {
    var a = [];
    pts.forEach(function (p) { a.push(p.x, p.y, p.z); });
    return a;
  }
  // dash 传 {dashSize, gapSize} 则为虚线；width 可覆盖全局线宽
  function fatLine(pts, color, dash, width) {
    var geo = new THREE.LineGeometry();
    geo.setPositions(flatPts(pts));
    var params = { color: color, linewidth: width || lineWidthPx, dashed: !!dash };
    if (dash) { params.dashSize = dash.dashSize; params.gapSize = dash.gapSize; }
    var mat = regMat(new THREE.LineMaterial(params));
    // r128 的 LineMaterial 构造时传 dashed:true 不会设 USE_DASH define，
    // 导致虚线退化成实线；这里显式补上 define。
    if (dash) mat.defines.USE_DASH = '';
    var line = new THREE.Line2(geo, mat);
    if (dash) line.computeLineDistances();
    return line;
  }
  function refatLine(line, pts, dash) { // 重建几何（用于每帧更新的线）
    line.geometry.dispose();
    line.geometry = new THREE.LineGeometry();
    line.geometry.setPositions(flatPts(pts));
    if (dash) line.computeLineDistances();
  }

  // 宽线坐标轴箭头：宽线轴杆（单位长，按 dir 缩放）+ 圆锥头
  // setLength(len) 与 ArrowHelper 用法一致，供每帧随视图伸缩
  var AX_COLOR = 0x5b7cb8;      // 坐标轴统一冷灰蓝，三轴同色以识别为一个坐标系
  var AX_LW = 1.5;              // 轴身比轨道线细一档，弱化视觉权重
  function fatArrow(dir, color) {
    var g = new THREE.Group();
    var V0 = new THREE.Vector3();
    g.add(fatLine([V0, dir.clone()], color, null, AX_LW));
    var coneGeo = new THREE.ConeGeometry(0.5, 1, 16);
    coneGeo.translate(0, 0.5, 0); // 底面在原点，顶点指向 +1
    var cone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({ color: color }));
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    g.add(cone);
    var shaft = g.children[0];
    g.setLength = function (len) {
      shaft.scale.set(dir.x ? len : 1, dir.y ? len : 1, dir.z ? len : 1);
      var h = len * 0.042, w = len * 0.022;
      cone.scale.set(w, h, w);
      cone.position.copy(dir).multiplyScalar(len - h);
    };
    return g;
  }

  function arcLine(center, axis, startVec, angleRad, radius, color) {
    var seg = Math.max(8, Math.round(Math.abs(angleRad) / (Math.PI * 2) * 96));
    var v0 = startVec.clone().normalize().multiplyScalar(radius);
    var pts = [];
    for (var s = 0; s <= seg; s++)
      pts.push(v0.clone().applyAxisAngle(axis, angleRad * s / seg).add(center));
    return fatLine(pts, color);
  }

  // 圆周采样：center 为圆心，baseU/baseV（正交单位向量）张成圆所在平面
  function circlePts(center, baseU, baseV, radius, seg) {
    var p = [];
    for (var s = 0; s <= seg; s++) {
      var t = s / seg * Math.PI * 2;
      p.push(center.clone()
        .addScaledVector(baseU, radius * Math.cos(t))
        .addScaledVector(baseV, radius * Math.sin(t)));
    }
    return p;
  }

  // 角度扇形填充面：从 startVec 绕 axis 扫过 angleRad，半径 radius
  function fanMesh(axis, startVec, angleRad, radius, color, wSeg) {
    wSeg = wSeg || Math.max(10, Math.round(Math.abs(angleRad) / (Math.PI * 2) * 40));
    var v0 = startVec.clone().normalize().multiplyScalar(radius);
    var fan = [];
    for (var ws = 0; ws < wSeg; ws++) {
      fan.push(new THREE.Vector3(),
        v0.clone().applyAxisAngle(axis, angleRad * ws / wSeg),
        v0.clone().applyAxisAngle(axis, angleRad * (ws + 1) / wSeg));
    }
    return new THREE.Mesh(
      new THREE.BufferGeometry().setFromPoints(fan),
      new THREE.MeshBasicMaterial(
        { color: color, transparent: true, opacity: 0.15,
          side: THREE.DoubleSide, depthWrite: false }));
  }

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

  // 锥体端面：接近端用反向圆，让 DoubleSide 朝向正确；远端正常朝向
  function frustumCaps(radiusNear, radiusFar, length, segments) {
    var near = new THREE.Mesh(
      new THREE.CircleGeometry(radiusNear, segments),
      new THREE.MeshBasicMaterial({
        transparent: true, opacity: 0.38,
        side: THREE.DoubleSide, depthWrite: false
      }));
    near.position.set(0, 0, 0);
    near.rotation.x = Math.PI; // 法向朝 -Z
    var far = new THREE.Mesh(
      new THREE.CircleGeometry(radiusFar, segments),
      new THREE.MeshBasicMaterial({
        transparent: true, opacity: 0.38,
        side: THREE.DoubleSide, depthWrite: false
      }));
    far.position.set(0, 0, length);
    return { near: near, far: far };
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

    // 半影：琥珀色半透明锥壳 + 封口
    var penumbraMat = new THREE.MeshBasicMaterial({
      color: 0xffb627, transparent: true, opacity: 0.38,
      side: THREE.DoubleSide, depthWrite: false
    });
    var penumbraSide = new THREE.Mesh(
      frustumSideGeometry(RE, endRadii.penumbraKm, length, 64),
      penumbraMat);
    penumbraSide.quaternion.copy(rotation);
    penumbraSide.renderOrder = -5;
    shadowG.add(penumbraSide);
    var penumbraCaps = frustumCaps(RE, endRadii.penumbraKm, length, 64);
    penumbraCaps.near.material = penumbraMat;
    penumbraCaps.far.material = penumbraMat;
    penumbraCaps.near.quaternion.copy(rotation);
    penumbraCaps.far.position.applyQuaternion(rotation);
    penumbraCaps.near.renderOrder = -5;
    penumbraCaps.far.renderOrder = -5;
    shadowG.add(penumbraCaps.near);
    shadowG.add(penumbraCaps.far);

    // 本影：近黑锥壳 + 封口
    var umbraMat = new THREE.MeshBasicMaterial({
      color: 0x0a101c, transparent: true, opacity: 0.70,
      side: THREE.DoubleSide, depthWrite: false
    });
    var umbraSide = new THREE.Mesh(
      frustumSideGeometry(RE, endRadii.umbraKm, length, 64),
      umbraMat);
    umbraSide.quaternion.copy(rotation);
    umbraSide.renderOrder = -4;
    shadowG.add(umbraSide);
    var umbraCaps = frustumCaps(RE, endRadii.umbraKm, length, 64);
    umbraCaps.near.material = umbraMat;
    umbraCaps.far.material = umbraMat;
    umbraCaps.near.quaternion.copy(rotation);
    umbraCaps.far.position.applyQuaternion(rotation);
    umbraCaps.near.renderOrder = -4;
    umbraCaps.far.renderOrder = -4;
    shadowG.add(umbraCaps.near);
    shadowG.add(umbraCaps.far);

    var frame = shadowFrame(axis);
    [0, Math.PI].forEach(function (angle) {
      shadowG.add(fatLine([
        shadowPoint(axis, frame, 0, RE, angle),
        shadowPoint(axis, frame, length, endRadii.penumbraKm, angle)
      ], 0xffdca3, null, 1.5));
      shadowG.add(fatLine([
        shadowPoint(axis, frame, 0, RE, angle),
        shadowPoint(axis, frame, length, endRadii.umbraKm, angle)
      ], 0x9aadff, null, 2.2));
    });

    var ringX = length * 0.55;
    var ringCenter = axis.clone().multiplyScalar(ringX);
    var ringRadii = SolarShadow.coneRadii(ringX);
    var penumbraRing = fatLine(
      circlePts(ringCenter, frame.u, frame.v, ringRadii.penumbraKm, 96),
      0xffd166, null, 2.5);
    penumbraRing.renderOrder = -2;
    shadowG.add(penumbraRing);
    var umbraRing = fatLine(
      circlePts(ringCenter, frame.u, frame.v, ringRadii.umbraKm, 96),
      0xe8edf5, null, 2.5);
    umbraRing.renderOrder = -1;
    shadowG.add(umbraRing);

    var umbraLabelRadii = SolarShadow.coneRadii(length * 0.48);
    var penumbraLabelRadii = SolarShadow.coneRadii(length * 0.62);
    solarAnchors.umbra = shadowPoint(
      axis, frame, length * 0.48, umbraLabelRadii.umbraKm * 0.35, 0);
    solarAnchors.penumbra = shadowPoint(
      axis, frame, length * 0.62, penumbraLabelRadii.penumbraKm * 1.05, 0);
    shadowG.visible = solarState.showShadowVolume;
  }

  // ---------- 轨道力学 ----------
  function bases() {
    var i = els.i * D2R, Om = els.Om * D2R, w = els.w * D2R;
    var ci = Math.cos(i), si = Math.sin(i);
    var cO = Math.cos(Om), sO = Math.sin(Om);
    var cw = Math.cos(w), sw = Math.sin(w);
    var P = new THREE.Vector3(cw * cO - sw * ci * sO, cw * sO + sw * ci * cO, sw * si);
    var Q = new THREE.Vector3(-sw * cO - cw * ci * sO, -sw * sO + cw * ci * cO, cw * si);
    var W = new THREE.Vector3().crossVectors(P, Q);
    var node = new THREE.Vector3(cO, sO, 0);
    return { P: P, Q: Q, W: W, node: node };
  }
  function radiusAt(nuRad) {
    return els.a * (1 - els.e * els.e) / (1 + els.e * Math.cos(nuRad));
  }
  function posAt(B, nuRad) {
    var r = radiusAt(nuRad);
    return new THREE.Vector3()
      .addScaledVector(B.P, r * Math.cos(nuRad))
      .addScaledVector(B.Q, r * Math.sin(nuRad));
  }
  function nuToM(nuRad, e) {
    var E = 2 * Math.atan2(Math.sqrt(1 - e) * Math.sin(nuRad / 2),
                           Math.sqrt(1 + e) * Math.cos(nuRad / 2));
    return E - e * Math.sin(E);
  }
  function MToNu(M, e) {
    var E = M;
    for (var k = 0; k < 10; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    var nu = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2),
                            Math.sqrt(1 - e) * Math.cos(E / 2));
    if (nu < 0) nu += Math.PI * 2;
    return nu;
  }
  function period() { return 2 * Math.PI * Math.sqrt(Math.pow(els.a, 3) / MU); }

  // ---------- 静态物件（只建一次） ----------
  (function buildPersistent() {
    var earth = new THREE.Mesh(
      new THREE.SphereGeometry(RE, 48, 32),
      new THREE.MeshPhongMaterial({ color: 0x2f6fd0, shininess: 12 }));
    earth.rotation.x = Math.PI / 2;
    scene.add(earth);
    var wire = new THREE.Mesh(
      new THREE.SphereGeometry(RE * 1.002, 24, 16),
      new THREE.MeshBasicMaterial(
        { color: 0x7fb3ff, wireframe: true, transparent: true, opacity: 0.12 }));
    // 与地球一致：网格线汇聚点（极点）对准 ±Z，形成正常的经纬网
    wire.rotation.x = Math.PI / 2;
    scene.add(wire);

    var starGeo = new THREE.BufferGeometry();
    var n = 900, arr = new Float32Array(n * 3);
    for (var s = 0; s < n; s++) {
      var v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1,
                                Math.random() * 2 - 1)
        .normalize().multiplyScalar(2500000);
      arr[s * 3] = v.x; arr[s * 3 + 1] = v.y; arr[s * 3 + 2] = v.z;
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
      color: 0xbcd0ff, size: 1.6, sizeAttenuation: false,
      transparent: true, opacity: 0.8 })));
  })();

  initSolarVisuals();

  // ---------- 全局缩放基准 ----------
  var sceneR = 60000;     // 场景物理尺寸（坐标轴、轨道网格等）
  var visualSize = RE;    // 地心附近教学标注的视觉尺寸，上限 3·RE
  var markerSize = RE;    // 标记尺寸额外保证远距离构图下仍清晰可见

  // ---------- nu 对象缓存（避免每帧销毁/创建） ----------
  var nuObjs = {};

  function initNu() {
    clearGroup(nuG);
    nuObjs = {};

    var sat = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xfff176 }));
    nuG.add(sat); nuObjs.sat = sat;

    var V0 = new THREE.Vector3();
    var rLine = fatLine([V0, V0], 0x90a4ae, { dashSize: 1, gapSize: 1 });
    nuG.add(rLine); nuObjs.rLine = rLine;

    var nuArc = fatLine([V0, V0], COLORS.nu);
    nuG.add(nuArc); nuObjs.nuArc = nuArc;

    var fanNu = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial(
        { color: COLORS.nu, transparent: true, opacity: 0.15,
          side: THREE.DoubleSide, depthWrite: false }));
    fanNu.renderOrder = -1;
    nuG.add(fanNu); nuObjs.fanNu = fanNu;
  }

  function refreshNu() {
    var B = bases();
    var nuRad = els.nu * D2R;
    var pos = posAt(B, nuRad);

    // 卫星球体缩放（几何体半径固定为 1，只调 scale，避免每帧重建）
    nuObjs.sat.scale.setScalar(markerSize * 0.037);
    nuObjs.sat.position.copy(pos);
    nuObjs.sat.visible = elVis.nu;

    // 矢径
    refatLine(nuObjs.rLine, [new THREE.Vector3(), pos], true);
    nuObjs.rLine.material.dashSize = visualSize * 0.040;
    nuObjs.rLine.material.gapSize = visualSize * 0.029;
    nuObjs.rLine.visible = elVis.nu;

    // ν 弧线（轨道平面内，从近地点方向到卫星方向；半径与 ω 弧一致）
    var arcVis = arcsG.visible && elVis.nu && nuRad > 0.0002;
    nuObjs.nuArc.visible = arcVis;
    nuObjs.fanNu.visible = arcVis;
    if (arcVis) {
      var rAngle = Math.max(visualSize * 0.44, RE * 1.15);
      var seg = Math.max(8, Math.round(nuRad / (Math.PI * 2) * 96));
      var v0 = B.P.clone().normalize().multiplyScalar(rAngle);
      var pts = [];
      for (var s = 0; s <= seg; s++)
        pts.push(v0.clone().applyAxisAngle(B.W, nuRad * s / seg));
      refatLine(nuObjs.nuArc, pts, false);

      // ν 扇形：轨道平面内从近地点方向扫到卫星方向
      var fan = [];
      var wSeg = Math.max(10, Math.round(nuRad / (Math.PI * 2) * 40));
      for (var ws = 0; ws < wSeg; ws++) {
        fan.push(new THREE.Vector3(),
          v0.clone().applyAxisAngle(B.W, nuRad * ws / wSeg),
          v0.clone().applyAxisAngle(B.W, nuRad * (ws + 1) / wSeg));
      }
      nuObjs.fanNu.geometry.dispose();
      nuObjs.fanNu.geometry = new THREE.BufferGeometry().setFromPoints(fan);

      // ν 标签锚点（HTML 覆盖层，位置在 ν 弧线中点外侧）
      symAnchors.nu = B.P.clone().applyAxisAngle(B.W, nuRad / 2)
        .multiplyScalar(rAngle * 1.25);
    } else {
      symAnchors.nu = null;
    }
    refreshSolarStatus(pos);
  }

  // ---------- 轨道场景构建（a/e/i/Ω/ω 变化时调用） ----------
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

  function refreshSolarStatus(position) {
    var result = classifySolarPosition(position);
    if (nuObjs.sat) nuObjs.sat.material.color.setHex(STATUS_COLORS[result.state]);
    document.getElementById("lg-light-dot").style.background = STATUS_CSS[result.state];
    document.getElementById("lg-light-state").textContent = STATUS_TEXT[result.state];
    document.getElementById("lg-light-state").style.color = STATUS_CSS[result.state];
    document.getElementById("lg-light-visible").textContent =
      Math.round(result.visibleFraction * 100) + "%";
  }

  function refreshSolarScene() {
    updateSunVisuals();
    buildShadowVolume();
    buildIlluminationOrbit();
    refreshSolarStatus(posAt(bases(), els.nu * D2R));
  }

  function buildStatic() {
    // 清空三个常驻子组的内容（组本身保留，不销毁几何后残留在场景里）
    clearGroup(arcsG);
    clearGroup(eqPlaneG);
    clearGroup(obPlaneG);
    clearGroup(labelsG);
    clearGroup(illumOrbitG);
    fatMats = []; // 宽线材质随场景重建，旧材质引用一并丢弃
    // 清空 dyn 的直接子对象（箭头、轨道线、交点线、标记等），但保留常驻子组
    var keep = [arcsG, eqPlaneG, obPlaneG, labelsG, illumOrbitG];
    for (var j = dyn.children.length - 1; j >= 0; j--) {
      var c = dyn.children[j];
      if (keep.indexOf(c) < 0) { dyn.remove(c); disposeObj(c); }
    }
    var B = bases();
    sceneR = Math.max(els.a * (1 + els.e), RE * 2.4) * 1.18;
    visualSize = Math.max(RE * 1.2, Math.min(els.a * 0.7, RE * 3.0));
    markerSize = Math.max(visualSize, sceneR * 0.325);
    elObjs = { a: [], e: [], i: [], Om: [], w: [] };

    // ---- 参考面（赤道面）：画成“地球赤道的延展” ----
    // 固定半径的透明钢蓝圆盘 + 轮廓环 + 赤道亮环。
    // 平面本身无限延伸，圆盘只是可视化窗口；赤道面固定而小、轨道面半径包住轨道，
    // 两面同心（地心）保证其交线（节点线）恰为两圆的公共弦，几何关系干净。
    var X = new THREE.Vector3(1, 0, 0);
    var Y = new THREE.Vector3(0, 1, 0);
    var Z = new THREE.Vector3(0, 0, 1);
    var V0 = new THREE.Vector3();
    var eqR = Math.max(RE * 2.4, els.a * (1 + els.e) * 1.06);

    var refDisc = new THREE.Mesh(
      new THREE.CircleGeometry(eqR, 96),
      new THREE.MeshBasicMaterial(
        { color: 0x4a6fae, transparent: true, opacity: 0.13,
          side: THREE.DoubleSide, depthWrite: false }));
    refDisc.renderOrder = -3; // 透明 pass 中最先画，压在轨道面之下
    eqPlaneG.add(refDisc);

    // 赤道面轮廓环 + 地球赤道亮环（锚定“赤道面 = 赤道的延展”这一概念）
    eqPlaneG.add(fatLine(circlePts(V0, X, Y, eqR, 128), 0x7ea4e8, null, 1.5));
    eqPlaneG.add(fatLine(circlePts(V0, X, Y, RE * 1.01, 96), 0x9fc0ff, null, 2));

    // 坐标轴（三轴等长，统一按视图动态裁剪，见 updateOverlayLabels）
    var axL = sceneR * 1.06;
    axisFullLen = axL;
    axisArrows.x = fatArrow(new THREE.Vector3(1, 0, 0), AX_COLOR);
    axisArrows.x.setLength(axL);
    dyn.add(axisArrows.x);
    axisArrows.y = fatArrow(new THREE.Vector3(0, 1, 0), AX_COLOR);
    axisArrows.y.setLength(axL);
    dyn.add(axisArrows.y);
    axisArrows.z = fatArrow(new THREE.Vector3(0, 0, 1), AX_COLOR);
    axisArrows.z.setLength(axL);
    dyn.add(axisArrows.z);

    // 轴端标签改为 HTML 覆盖层，每帧投影定位（见 updateOverlayLabels）
    axisTips.x.set(axL * 1.1, 0, 0);
    axisTips.y.set(0, axL * 1.1, 0);
    axisTips.z.set(0, 0, axL * 1.08);

    // 轨道椭圆
    var pts = [];
    for (var s = 0; s <= 360; s++) pts.push(posAt(B, s * D2R));
    var orbLine = fatLine(pts, COLORS.a);
    dyn.add(orbLine); elObjs.a.push(orbLine);
    solarObjs.baseOrbit = orbLine;
    orbLine.material.transparent = true;

    // 轨道填充：用轨道平面局部坐标 (P,Q) 绘制椭圆，再变换到世界坐标系，
    // 保证填充区域与轨道线完全重合
    var orbShape = new THREE.Shape();
    for (var si = 0; si <= 360; si++) {
      var nu = si * D2R;
      var r = radiusAt(nu);
      var lx = r * Math.cos(nu);
      var ly = r * Math.sin(nu);
      if (si === 0) orbShape.moveTo(lx, ly);
      else orbShape.lineTo(lx, ly);
    }
    var orbFill = new THREE.Mesh(
      new THREE.ShapeGeometry(orbShape, 64),
      new THREE.MeshBasicMaterial(
        { color: obPlaneCol, transparent: true, opacity: 0.18,
          side: THREE.DoubleSide, depthWrite: false }));
    var orbBasis = new THREE.Matrix4().makeBasis(B.P, B.Q, B.W);
    orbFill.setRotationFromMatrix(orbBasis);
    orbFill.renderOrder = -1;
    dyn.add(orbFill); elObjs.a.push(orbFill);

    // ---- 原独立轨道面已移除：改由轨道椭圆填充同时表示轨道区域与轨道面 ----
    var obPlaneCol = 0x2c4a55;

    // 交点线：端点取轨道与赤道面的实际交点（升交点 / 降交点），
    // 不再延伸到圆盘边缘，避免节点线比轨道本身还长
    var nuAsc = -els.w * D2R;
    var nuDes = Math.PI - els.w * D2R;
    var rAsc = radiusAt(nuAsc);
    var rDes = radiusAt(nuDes);
    var nlPts = [B.node.clone().multiplyScalar(rAsc),
                 B.node.clone().multiplyScalar(-rDes)];
    var nlLen = rAsc + rDes;
    var nlDash = nlLen * 0.055, nlGap = nlLen * 0.04;
    var nodeLine = fatLine(nlPts, 0x8ea2c9,
      { dashSize: nlDash, gapSize: nlGap });
    dyn.add(nodeLine); elObjs.Om.push(nodeLine);

    // 升交点标记
    var nodePos = B.node.clone().multiplyScalar(radiusAt(-els.w * D2R));
    var nmk = new THREE.Mesh(
      new THREE.SphereGeometry(markerSize * 0.024, 16, 12),
      new THREE.MeshBasicMaterial({ color: COLORS.Om }));
    nmk.position.copy(nodePos); dyn.add(nmk); elObjs.Om.push(nmk);

    // 近地点 / 远地点
    var rp = els.a * (1 - els.e), ra = els.a * (1 + els.e);
    var perPos = B.P.clone().multiplyScalar(rp);
    var apoPos = B.P.clone().multiplyScalar(-ra);
    var pmk = new THREE.Mesh(
      new THREE.SphereGeometry(markerSize * 0.026, 16, 12),
      new THREE.MeshBasicMaterial({ color: COLORS.w }));
    pmk.position.copy(perPos); dyn.add(pmk); elObjs.e.push(pmk);
    var amk = new THREE.Mesh(
      new THREE.SphereGeometry(markerSize * 0.022, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x90a4ae }));
    amk.position.copy(apoPos); dyn.add(amk); elObjs.e.push(amk);

    // 地心→近地点虚线
    var perLine = fatLine([new THREE.Vector3(), perPos], COLORS.w,
      { dashSize: visualSize * 0.044, gapSize: visualSize * 0.033 });
    dyn.add(perLine); elObjs.e.push(perLine);

    // ---- 角度弧线（符号标签为 HTML 覆盖层，这里只记录锚点） ----
    symAnchors.Om = symAnchors.i = symAnchors.w = null;

    if (els.Om > 0.01) {
      var rOm = Math.max(visualSize * 0.75, RE * 1.45);
      var arcOm = arcLine(new THREE.Vector3(), Z,
        new THREE.Vector3(1, 0, 0), els.Om * D2R,
        rOm, COLORS.Om);
      arcsG.add(arcOm); elObjs.Om.push(arcOm);
      // Ω 扇形：赤道面内从 +X 扫到升交点方向
      var fanOm = fanMesh(Z, new THREE.Vector3(1, 0, 0), els.Om * D2R, rOm, COLORS.Om);
      fanOm.renderOrder = -1;
      arcsG.add(fanOm); elObjs.Om.push(fanOm);
      symAnchors.Om = new THREE.Vector3(1, 0, 0)
        .applyAxisAngle(Z, els.Om * D2R / 2)
        .multiplyScalar(Math.max(visualSize * 0.88, RE * 1.62));
    }
    if (els.i > 0.01) {
      var vRef = new THREE.Vector3().crossVectors(Z, B.node);
      var rI = Math.max(visualSize * 0.59, RE * 1.30);
      var arcI = arcLine(new THREE.Vector3(), B.node, vRef,
        els.i * D2R, rI, COLORS.i);
      arcsG.add(arcI); elObjs.i.push(arcI);
      // i 扇形：二面角楔形（升交点垂线方向、从赤道面扫到轨道面）
      var wedge = fanMesh(B.node, vRef, els.i * D2R, rI * 0.985, COLORS.i);
      wedge.renderOrder = -1;
      arcsG.add(wedge); elObjs.i.push(wedge);
      symAnchors.i = vRef.clone().applyAxisAngle(B.node, els.i * D2R / 2)
        .multiplyScalar(Math.max(visualSize * 0.72, RE * 1.47));
    }
    // ω 弧（轨道平面内，从升交点方向到近地点方向）
    var rAngle = Math.max(visualSize * 0.44, RE * 1.15);
    if (els.w > 0.01) {
      var arcW = arcLine(new THREE.Vector3(), B.W, B.node,
        els.w * D2R, rAngle, COLORS.w);
      arcsG.add(arcW); elObjs.w.push(arcW);
      // ω 扇形：轨道平面内从升交点方向扫到近地点方向
      var fanW = fanMesh(B.W, B.node, els.w * D2R, rAngle, COLORS.w);
      fanW.renderOrder = -1;
      arcsG.add(fanW); elObjs.w.push(fanW);
      symAnchors.w = B.node.clone().applyAxisAngle(B.W, els.w * D2R / 2)
        .multiplyScalar(rAngle * 1.25);
    }

    // 重建 ν 相关物件（因为视觉缩放基准可能变了），并应用各根数显隐状态
    initNu();
    applyElVis();
    refreshSolarScene();
  }

  // 应用六根数显示/隐藏状态：场景对象、覆盖层符号、图例行、面板禁用态
  function applyElVis() {
    ["a", "e", "i", "Om", "w"].forEach(function (k) {
      elObjs[k].forEach(function (o) { o.visible = elVis[k]; });
      document.getElementById("ctrl-" + k).classList.toggle("off", !elVis[k]);
    });
    document.getElementById("ctrl-nu").classList.toggle("off", !elVis.nu);
    document.getElementById("lg-row-sat").style.display = elVis.nu ? "" : "none";
    document.getElementById("lg-row-per").style.display = elVis.e ? "" : "none";
    document.getElementById("lg-row-apo").style.display = elVis.e ? "" : "none";
    document.getElementById("lg-row-node").style.display = elVis.Om ? "" : "none";
    illumOrbitG.visible = solarState.showOrbitLighting && elVis.a;
    document.getElementById("lg-row-light-state").style.display =
      elVis.nu ? "" : "none";
    document.getElementById("lg-row-light-visible").style.display =
      elVis.nu ? "" : "none";
    refreshNu(); // ν 组对象（卫星、矢径、ν 弧）在 refreshNu 内按 elVis.nu 处理
  }

  // ---------- 信息面板（右上角图例下半部分） ----------
  function fmtKm(x) { return Math.round(x).toLocaleString("zh-CN") + " km"; }
  function updateInfo() {
    var rp = els.a * (1 - els.e), ra = els.a * (1 + els.e);
    var T = period();
    var Th = Math.floor(T / 3600), Tm = Math.round((T % 3600) / 60);
    var r = radiusAt(els.nu * D2R);
    var v = Math.sqrt(MU * (2 / r - 1 / els.a));
    document.getElementById("lg-per").textContent = fmtKm(rp - RE);
    document.getElementById("lg-apo").textContent = fmtKm(ra - RE);
    document.getElementById("lg-period").textContent =
      (Th > 0 ? Th + " h " : "") + Tm + " min";
    document.getElementById("lg-pos").textContent = fmtKm(r);
    document.getElementById("lg-vel").textContent = v.toFixed(2) + " km/s";
    document.getElementById("lg-warn").style.display =
      rp - RE < 200 ? "" : "none";
  }

  // ---------- UI ----------
  var sliderDefs = [
    ["a", function (v) { return fmtKm(v); }],
    ["e", function (v) { return v.toFixed(4); }],
    ["i", function (v) { return v.toFixed(1) + "°"; }],
    ["Om", function (v) { return v.toFixed(0) + "°"; }],
    ["w", function (v) { return v.toFixed(0) + "°"; }],
    ["nu", function (v) { return v.toFixed(1) + "°"; }]
  ];
  function refreshVals() {
    sliderDefs.forEach(function (d) {
      var k = d[0];
      document.getElementById("s-" + k).value = els[k];
      document.getElementById("v-" + k).textContent = d[1](els[k]);
    });
  }
  function refreshSolarVals() {
    document.getElementById("s-sun-az").value = solarState.azimuthDeg;
    document.getElementById("v-sun-az").textContent =
      solarState.azimuthDeg.toFixed(0) + "°";
    document.getElementById("s-sun-el").value = solarState.elevationDeg;
    document.getElementById("v-sun-el").textContent =
      solarState.elevationDeg.toFixed(0) + "°";
  }
  sliderDefs.forEach(function (d) {
    var k = d[0];
    document.getElementById("s-" + k).addEventListener("input", function (ev) {
      els[k] = parseFloat(ev.target.value);
      document.getElementById("v-" + k).textContent = d[1](els[k]);
      if (k === "nu") { setPlaying(false); refreshNu(); }
      else { M0 = nuToM(els.nu * D2R, els.e); buildStatic(); }
      updateInfo();
    });
  });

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

  // 点击根数标题行：显示/隐藏对应图形与标签
  sliderDefs.forEach(function (d) {
    var k = d[0];
    document.querySelector("#ctrl-" + k + " .ctrl-head")
      .addEventListener("click", function () {
        elVis[k] = !elVis[k];
        applyElVis();
      });
  });

  // 标题旁 ? 图标：点击切换说明弹窗，点击其他任何地方关闭
  var helpPop = document.getElementById("help-pop");
  document.getElementById("help-icon").addEventListener("click", function (ev) {
    ev.stopPropagation();
    helpPop.classList.toggle("show");
  });
  document.addEventListener("click", function (ev) {
    if (!helpPop.contains(ev.target)) helpPop.classList.remove("show");
    if (openSym) hideSymTip(); // 符号说明：点击其他地方关闭
  });

  // 根数标题行悬浮提示：显示该根数的单独说明
  var EL_TIPS = {
    a: "<b style='color:#4dd0e1'>a 半长轴</b> — 轨道的大小。周期 T = 2π√(a³/μ)，a 越大周期越长。",
    e: "<b style='color:#80deea'>e 偏心率</b> — 轨道的形状。近地点 r_p = a(1−e)，远地点 r_a = a(1+e)。",
    i: "<b style='color:#ffb300'>i 轨道倾角</b> — 轨道面与赤道面的夹角，在升交点处量。i=90° 是极轨道。",
    Om: "<b style='color:#69f0ae'>Ω 升交点赤经</b> — 在赤道面内，从春分点方向(♈)向东量到升交点。",
    w: "<b style='color:#b388ff'>ω 近地点幅角</b> — 在轨道面内，从升交点沿运动方向量到近地点。",
    nu: "<b style='color:#ff8a80'>ν 真近点角</b> — 在轨道面内，从近地点量到卫星当前位置（唯一随时间变化的根数）。"
  };
  var ctrlTip = document.getElementById("ctrl-tip");
  var openSym = null; // 当前通过点击符号打开的说明（跟随符号）
  function positionSymTip() {
    var r = symEls[openSym].getBoundingClientRect();
    ctrlTip.style.left = Math.min(r.right + 8, window.innerWidth - 262) + "px";
    ctrlTip.style.top = Math.min(r.top, window.innerHeight - 90) + "px";
  }
  function hideSymTip() {
    openSym = null;
    ctrlTip.style.display = "none";
  }
  sliderDefs.forEach(function (d) {
    var k = d[0];
    var head = document.querySelector("#ctrl-" + k + " .ctrl-head");
    head.addEventListener("mouseenter", function () {
      openSym = null;
      var r = head.getBoundingClientRect();
      ctrlTip.innerHTML = EL_TIPS[k];
      ctrlTip.style.left = (r.right + 10) + "px";
      ctrlTip.style.top = Math.min(r.top, window.innerHeight - 90) + "px";
      ctrlTip.style.display = "block";
    });
    head.addEventListener("mouseleave", function () {
      if (!openSym) ctrlTip.style.display = "none";
    });
  });

  // 场景中的 Ω/i/ω/ν 符号：点击弹出说明，再次点击或点其他地方关闭
  ["Om", "i", "w", "nu"].forEach(function (k) {
    symEls[k].addEventListener("click", function (ev) {
      ev.stopPropagation();
      if (openSym === k) { hideSymTip(); return; }
      openSym = k;
      ctrlTip.innerHTML = EL_TIPS[k];
      ctrlTip.style.display = "block";
      positionSymTip();
    });
  });

  var btnPlay = document.getElementById("btn-play");
  function setPlaying(p) {
    playing = p;
    btnPlay.textContent = p ? "⏸ 暂停" : "▶ 播放轨道运动";
    if (p) M0 = nuToM(els.nu * D2R, els.e);
  }
  btnPlay.addEventListener("click", function () { setPlaying(!playing); });
  document.getElementById("s-speed").addEventListener("input", function (ev) {
    animSpeed = parseFloat(ev.target.value);
  });
  document.getElementById("s-lw").addEventListener("input", function (ev) {
    lineWidthPx = parseFloat(ev.target.value);
    fatMats.forEach(function (m) {
      m.linewidth = lineWidthPx + (m.userData.solarWidthOffset || 0);
    });
  });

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
  document.getElementById("c-arcs").addEventListener("change", function (ev) {
    arcsG.visible = ev.target.checked;
    refreshNu();
  });
  document.getElementById("c-eqplane").addEventListener("change", function (ev) {
    eqPlaneG.visible = ev.target.checked;
  });
  document.getElementById("c-labels").addEventListener("change", function (ev) {
    labelsG.visible = ev.target.checked;
  });
  document.getElementById("btn-view").addEventListener("click", function () {
    var d = sceneR * 2.1;
    camera.position.set(d * 0.75, -d, d * 0.6);
    controls.target.set(0, 0, 0);
  });

  // 预设
  var presets = [
    ["空间站(圆轨道)", { a: 6793, e: 0.001, i: 51.6, Om: 30, w: 0, nu: 40 }],
    ["太阳同步", { a: 7071, e: 0.001, i: 98, Om: 100, w: 0, nu: 0 }],
    ["GPS 中轨", { a: 26560, e: 0.01, i: 55, Om: 60, w: 0, nu: 20 }],
    ["Molniya 闪电", { a: 26560, e: 0.72, i: 63.4, Om: 20, w: 270, nu: 180 }],
    ["GEO 同步", { a: 42164, e: 0.0005, i: 0.1, Om: 0, w: 0, nu: 0 }],
    ["大椭圆逆行", { a: 30000, e: 0.55, i: 120, Om: 300, w: 120, nu: 60 }]
  ];
  var presetBox = document.getElementById("presets");
  presets.forEach(function (p) {
    var b = document.createElement("button");
    b.textContent = p[0];
    b.addEventListener("click", function () {
      Object.keys(p[1]).forEach(function (k) { els[k] = p[1][k]; });
      setPlaying(false);
      M0 = nuToM(els.nu * D2R, els.e);
      refreshVals(); buildStatic(); updateInfo();
    });
    presetBox.appendChild(b);
  });

  // ---------- 动画循环 ----------
  var clock = new THREE.Clock();
  function animate() {
    requestAnimationFrame(animate);
    var dt = Math.min(clock.getDelta(), 0.1);
    if (playing) {
      M0 += animSpeed * (2 * Math.PI / 12) * dt;
      els.nu = MToNu(M0, els.e) / D2R;
      document.getElementById("s-nu").value = els.nu;
      document.getElementById("v-nu").textContent = els.nu.toFixed(1) + "°";
      refreshNu();
      updateInfo();
    }
    controls.update();
    updateOverlayLabels();
    renderer.render(scene, camera);
  }

  window.addEventListener("resize", function () {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
    fatMats.forEach(function (m) {
      m.resolution.set(container.clientWidth, container.clientHeight);
    });
    applyViewOffset();
  });

  // 启动
  refreshVals();
  refreshSolarVals();
  buildStatic();
  updateInfo();
  animate();
})();
