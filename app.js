/* 轨道六根数 交互式 3D 演示 v2
 * 坐标系：惯性系，原点在地心
 *   +X → 春分点方向(♈)，+Z → 北极，XY 平面 = 参考面(赤道面)
 * 单位：km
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

  scene.add(new THREE.AmbientLight(0xffffff, 0.85));
  var sun = new THREE.DirectionalLight(0xffffff, 0.6);
  sun.position.set(1, -1, 0.8);
  scene.add(sun);

  var dyn = new THREE.Group();
  var nuG = new THREE.Group();
  var arcsG = new THREE.Group();
  var planesG = new THREE.Group();
  var labelsG = new THREE.Group();
  dyn.add(arcsG); dyn.add(planesG); dyn.add(labelsG);
  scene.add(dyn); scene.add(nuG);

  // ---------- 工具 ----------
  function disposeObj(o) {
    o.traverse(function (c) {
      if (c.geometry) c.geometry.dispose();
      if (c.material) {
        var ms = Array.isArray(c.material) ? c.material : [c.material];
        ms.forEach(function (m) { if (m.map) m.map.dispose(); m.dispose(); });
      }
    });
  }
  function clearGroup(g) {
    while (g.children.length) { var c = g.children[0]; g.remove(c); disposeObj(c); }
  }

  var labelScaleWorld = 50;
  var FONT = "600 {sz}px 'Microsoft YaHei', 'PingFang SC', system-ui, sans-serif";

  function makeLabel(text, colorHex, big) {
    var fs = big ? 52 : 44;
    var c = document.createElement("canvas");
    var ctx = c.getContext("2d");
    ctx.font = FONT.replace("{sz}", fs);
    var w = Math.ceil(ctx.measureText(text).width);
    c.width = w + 28; c.height = fs + 26;
    ctx = c.getContext("2d");
    ctx.font = FONT.replace("{sz}", fs);
    ctx.textBaseline = "middle";
    ctx.fillStyle = colorHex;
    ctx.fillText(text, 14, c.height / 2);
    var tex = new THREE.CanvasTexture(c);
    tex.minFilter = THREE.LinearFilter;
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, depthTest: false
    }));
    sp.renderOrder = 999;
    sp._cw = c.width; sp._ch = c.height;
    sp.scale.set(c.width * labelScaleWorld, c.height * labelScaleWorld, 1);
    return sp;
  }
  function updateSpriteScale(sp, big) {
    var k = labelScaleWorld * (big ? 1.15 : 1);
    sp.scale.set(sp._cw * k, sp._ch * k, 1);
  }

  function arcLine(center, axis, startVec, angleRad, radius, color) {
    var seg = Math.max(8, Math.round(Math.abs(angleRad) / (Math.PI * 2) * 96));
    var v0 = startVec.clone().normalize().multiplyScalar(radius);
    var pts = [];
    for (var s = 0; s <= seg; s++)
      pts.push(v0.clone().applyAxisAngle(axis, angleRad * s / seg).add(center));
    return new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: color }));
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
    scene.add(earth);
    var wire = new THREE.Mesh(
      new THREE.SphereGeometry(RE * 1.002, 24, 16),
      new THREE.MeshBasicMaterial(
        { color: 0x7fb3ff, wireframe: true, transparent: true, opacity: 0.12 }));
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

    var lbSat = makeLabel("卫星", "#fff176");
    nuG.add(lbSat); nuObjs.lbSat = lbSat;

    var rLine = new THREE.Line(new THREE.BufferGeometry(),
      new THREE.LineDashedMaterial(
        { color: 0x90a4ae, dashSize: 1, gapSize: 1 }));
    nuG.add(rLine); nuObjs.rLine = rLine;

    var nuArc = new THREE.Line(new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: COLORS.nu }));
    nuG.add(nuArc); nuObjs.nuArc = nuArc;

    var lbNu = makeLabel("ν", "#ff8a80", true);
    nuG.add(lbNu); nuObjs.lbNu = lbNu;
  }

  function refreshNu() {
    var B = bases();
    var nuRad = els.nu * D2R;
    var pos = posAt(B, nuRad);

    // 卫星球体缩放
    var sr = markerSize * 0.037;
    nuObjs.sat.geometry.dispose();
    nuObjs.sat.geometry = new THREE.SphereGeometry(sr, 20, 14);
    nuObjs.sat.position.copy(pos);

    // 卫星标签
    nuObjs.lbSat.position.copy(pos.clone().multiplyScalar(1.06));
    updateSpriteScale(nuObjs.lbSat);

    // 矢径
    nuObjs.rLine.geometry.dispose();
    nuObjs.rLine.geometry = new THREE.BufferGeometry().setFromPoints(
      [new THREE.Vector3(), pos]);
    nuObjs.rLine.material.dashSize = visualSize * 0.040;
    nuObjs.rLine.material.gapSize = visualSize * 0.029;
    nuObjs.rLine.computeLineDistances();

    // ν 弧线
    var arcVis = arcsG.visible && nuRad > 0.0002;
    nuObjs.nuArc.visible = arcVis;
    if (arcVis) {
      var seg = Math.max(8, Math.round(nuRad / (Math.PI * 2) * 96));
      var v0 = B.P.clone().normalize()
        .multiplyScalar(Math.max(visualSize * 0.31, RE * 1.02));
      var pts = [];
      for (var s = 0; s <= seg; s++)
        pts.push(v0.clone().applyAxisAngle(B.W, nuRad * s / seg));
      nuObjs.nuArc.geometry.dispose();
      nuObjs.nuArc.geometry = new THREE.BufferGeometry().setFromPoints(pts);
    }

    // ν 标签
    nuObjs.lbNu.visible = arcVis && labelsG.visible;
    if (nuObjs.lbNu.visible) {
      var mN = B.P.clone().applyAxisAngle(B.W, nuRad / 2)
        .multiplyScalar(Math.max(visualSize * 0.38, RE * 1.16));
      nuObjs.lbNu.position.copy(mN);
      updateSpriteScale(nuObjs.lbNu, true);
    }
  }

  // ---------- 轨道场景构建（a/e/i/Ω/ω 变化时调用） ----------
  function buildStatic() {
    // 清空三个常驻子组的内容（组本身保留，不销毁几何后残留在场景里）
    clearGroup(arcsG);
    clearGroup(planesG);
    clearGroup(labelsG);
    // 清空 dyn 的直接子对象（箭头、轨道线、交点线、标记等），但保留三个子组
    var keep = [arcsG, planesG, labelsG];
    for (var j = dyn.children.length - 1; j >= 0; j--) {
      var c = dyn.children[j];
      if (keep.indexOf(c) < 0) { dyn.remove(c); disposeObj(c); }
    }
    var B = bases();
    sceneR = Math.max(els.a * (1 + els.e), RE * 2.4) * 1.18;
    visualSize = Math.max(RE * 1.2, Math.min(els.a * 0.7, RE * 3.0));
    markerSize = Math.max(visualSize, sceneR * 0.325);
    labelScaleWorld = Math.max(visualSize * 0.0024, sceneR * 0.00085);

    // 参考面（赤道面）——与地球绑定，不随半长轴 a 缩放
    var refR = RE * 2.4;
    var grid = new THREE.PolarGridHelper(refR, 16, 6, 64, 0x3a4d7d, 0x253457);
    grid.rotation.x = Math.PI / 2;
    planesG.add(grid);
    var refDisc = new THREE.Mesh(
      new THREE.CircleGeometry(refR, 96),
      new THREE.MeshBasicMaterial(
        { color: 0x3350a0, transparent: true, opacity: 0.06,
          side: THREE.DoubleSide, depthWrite: false }));
    planesG.add(refDisc);

    // 坐标轴
    var axL = sceneR * 1.06;
    dyn.add(new THREE.ArrowHelper(
      new THREE.Vector3(1, 0, 0), new THREE.Vector3(), axL,
      0xff5252, sceneR * 0.035, sceneR * 0.02));
    dyn.add(new THREE.ArrowHelper(
      new THREE.Vector3(0, 1, 0), new THREE.Vector3(), axL,
      0x4a6a9f, sceneR * 0.035, sceneR * 0.02));
    dyn.add(new THREE.ArrowHelper(
      new THREE.Vector3(0, 0, 1), new THREE.Vector3(), axL,
      0x448aff, sceneR * 0.035, sceneR * 0.02));

    var lbVer = makeLabel("♈ 春分点 (X)", "#ff8a80", true);
    lbVer.position.set(axL * 1.1, 0, 0); labelsG.add(lbVer);
    var lbZ = makeLabel("北极 (Z)", "#82b1ff");
    lbZ.position.set(0, 0, axL * 1.08); labelsG.add(lbZ);

    // 轨道椭圆
    var pts = [];
    for (var s = 0; s <= 360; s++) pts.push(posAt(B, s * D2R));
    dyn.add(new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: COLORS.a })));

    // 轨道面半透明圆盘
    var ellCenter = B.P.clone().multiplyScalar(-els.a * els.e);
    var orbDisc = new THREE.Mesh(
      new THREE.CircleGeometry(els.a * (1 + els.e) * 1.06, 96),
      new THREE.MeshBasicMaterial(
        { color: 0x4dd0e1, transparent: true, opacity: 0.055,
          side: THREE.DoubleSide, depthWrite: false }));
    orbDisc.position.copy(ellCenter);
    orbDisc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), B.W);
    planesG.add(orbDisc);

    // 交点线
    var nlPts = [B.node.clone().multiplyScalar(-sceneR),
                 B.node.clone().multiplyScalar(sceneR)];
    var nodeLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(nlPts),
      new THREE.LineDashedMaterial(
        { color: 0x8ea2c9, dashSize: visualSize * 0.055, gapSize: visualSize * 0.040 }));
    nodeLine.computeLineDistances();
    dyn.add(nodeLine);

    // 升交点标记
    var nodePos = B.node.clone().multiplyScalar(radiusAt(-els.w * D2R));
    var nmk = new THREE.Mesh(
      new THREE.SphereGeometry(markerSize * 0.024, 16, 12),
      new THREE.MeshBasicMaterial({ color: COLORS.Om }));
    nmk.position.copy(nodePos); dyn.add(nmk);
    var lbNode = makeLabel("升交点", "#69f0ae");
    lbNode.position.copy(nodePos.clone().multiplyScalar(1.12));
    labelsG.add(lbNode);

    // 近地点 / 远地点
    var rp = els.a * (1 - els.e), ra = els.a * (1 + els.e);
    var perPos = B.P.clone().multiplyScalar(rp);
    var apoPos = B.P.clone().multiplyScalar(-ra);
    var pmk = new THREE.Mesh(
      new THREE.SphereGeometry(markerSize * 0.026, 16, 12),
      new THREE.MeshBasicMaterial({ color: COLORS.w }));
    pmk.position.copy(perPos); dyn.add(pmk);
    var amk = new THREE.Mesh(
      new THREE.SphereGeometry(markerSize * 0.022, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0x90a4ae }));
    amk.position.copy(apoPos); dyn.add(amk);
    var lbPer = makeLabel("近地点 " + Math.round(rp - RE) + " km", "#b388ff");
    lbPer.position.copy(perPos.clone().multiplyScalar(1.14));
    labelsG.add(lbPer);
    var lbApo = makeLabel("远地点 " + Math.round(ra - RE) + " km", "#90a4ae");
    lbApo.position.copy(apoPos.clone().multiplyScalar(1.08));
    labelsG.add(lbApo);

    // 地心→近地点虚线
    var perLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(
        [new THREE.Vector3(), perPos]),
      new THREE.LineDashedMaterial(
        { color: COLORS.w, dashSize: visualSize * 0.044, gapSize: visualSize * 0.033 }));
    perLine.computeLineDistances();
    dyn.add(perLine);

    // ---- 角度弧线 ----
    var Z = new THREE.Vector3(0, 0, 1);

    if (els.Om > 0.01) {
      arcsG.add(arcLine(new THREE.Vector3(), Z,
        new THREE.Vector3(1, 0, 0), els.Om * D2R,
        Math.max(visualSize * 0.75, RE * 1.45), COLORS.Om));
      var mO = new THREE.Vector3(1, 0, 0)
        .applyAxisAngle(Z, els.Om * D2R / 2)
        .multiplyScalar(Math.max(visualSize * 0.88, RE * 1.62));
      var lbO = makeLabel("Ω", "#69f0ae", true);
      lbO.position.copy(mO); labelsG.add(lbO);
    }
    if (els.i > 0.01) {
      var vRef = new THREE.Vector3().crossVectors(Z, B.node);
      arcsG.add(arcLine(new THREE.Vector3(), B.node, vRef,
        els.i * D2R, Math.max(visualSize * 0.59, RE * 1.30), COLORS.i));
      var mI = vRef.clone().applyAxisAngle(B.node, els.i * D2R / 2)
        .multiplyScalar(Math.max(visualSize * 0.72, RE * 1.47));
      var lbI = makeLabel("i", "#ffb300", true);
      lbI.position.copy(mI); labelsG.add(lbI);
    }
    if (els.w > 0.01) {
      arcsG.add(arcLine(new THREE.Vector3(), B.W, B.node,
        els.w * D2R, Math.max(visualSize * 0.44, RE * 1.15), COLORS.w));
      var mW = B.node.clone().applyAxisAngle(B.W, els.w * D2R / 2)
        .multiplyScalar(Math.max(visualSize * 0.54, RE * 1.30));
      var lbW = makeLabel("ω", "#b388ff", true);
      lbW.position.copy(mW); labelsG.add(lbW);
    }

    // 重建 ν 相关物件（因为视觉缩放基准可能变了）
    initNu();
    refreshNu();
  }

  // ---------- 信息面板 ----------
  function fmtKm(x) { return Math.round(x).toLocaleString("zh-CN") + " km"; }
  function updateInfo() {
    var rp = els.a * (1 - els.e), ra = els.a * (1 + els.e);
    var T = period();
    var Th = Math.floor(T / 3600), Tm = Math.round((T % 3600) / 60);
    var r = radiusAt(els.nu * D2R);
    var v = Math.sqrt(MU * (2 / r - 1 / els.a));
    var txt = "近地点高度  " + fmtKm(rp - RE) +
              "\n远地点高度  " + fmtKm(ra - RE) +
              "\n轨道周期    " + (Th > 0 ? Th + " h " : "") + Tm + " min" +
              "\n当前位置    距地心 " + fmtKm(r) +
              "\n当前速度    " + v.toFixed(2) + " km/s";
    if (rp - RE < 200) txt += "\n⚠ 近地点过低，实际会再入大气层！";
    document.getElementById("info").textContent = txt;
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

  document.getElementById("c-arcs").addEventListener("change", function (ev) {
    arcsG.visible = ev.target.checked;
    if (!ev.target.checked) {
      nuObjs.nuArc && (nuObjs.nuArc.visible = false);
      nuObjs.lbNu && (nuObjs.lbNu.visible = false);
    } else { refreshNu(); }
  });
  document.getElementById("c-planes").addEventListener("change", function (ev) {
    planesG.visible = ev.target.checked;
  });
  document.getElementById("c-labels").addEventListener("change", function (ev) {
    labelsG.visible = ev.target.checked;
    if (nuObjs.lbNu) {
      nuObjs.lbNu.visible = ev.target.checked
        && arcsG.visible && els.nu * D2R > 0.0002;
    }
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
    renderer.render(scene, camera);
  }

  window.addEventListener("resize", function () {
    camera.aspect = container.clientWidth / container.clientHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(container.clientWidth, container.clientHeight);
    applyViewOffset();
  });

  // 启动
  refreshVals();
  buildStatic();
  updateInfo();
  animate();
})();
