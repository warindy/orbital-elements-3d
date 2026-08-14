/* Local satellite geometry import for Three.js r128.
 * CAD formats are tessellated in the browser with occt-import-js/OpenCascade.
 */
(function (root) {
  "use strict";

  var occtPromise = null;
  var offlineWasmPromise = null;

  function material(color) {
    var mat = new THREE.MeshPhongMaterial({
      color: color || 0xd9e4f2,
      shininess: 34,
      side: THREE.DoubleSide
    });
    mat.userData.satelliteBaseColor = mat.color.clone();
    return mat;
  }

  function rememberMaterialColors(object) {
    object.traverse(function (child) {
      if (!child.material) return;
      var materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach(function (mat) {
        if (mat.color && !mat.userData.satelliteBaseColor)
          mat.userData.satelliteBaseColor = mat.color.clone();
      });
    });
  }

  function normalize(object) {
    var box = new THREE.Box3().setFromObject(object);
    if (box.isEmpty()) throw new Error("模型中没有可渲染的几何体");
    var size = new THREE.Vector3();
    var center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    var longest = Math.max(size.x, size.y, size.z);
    if (!isFinite(longest) || longest <= 0) throw new Error("模型尺寸无效");

    // 平移和缩放必须分属两层：Three.js 同一节点的平移不会被该节点自身
    // 的 scale 缩放。若 CAD 使用远离原点的工程坐标，同层变换会留下巨大偏移。
    object.position.sub(center);
    var normalized = new THREE.Group();
    normalized.scale.setScalar(2 / longest);
    normalized.add(object);
    var wrapper = new THREE.Group();
    wrapper.add(normalized);
    rememberMaterialColors(wrapper);
    return wrapper;
  }

  function colorFromArray(value, fallback) {
    return value && value.length >= 3 ?
      new THREE.Color(value[0], value[1], value[2]) : new THREE.Color(fallback);
  }

  function buildCadMesh(source) {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",
      new THREE.Float32BufferAttribute(source.attributes.position.array, 3));
    if (source.attributes.normal) {
      geometry.setAttribute("normal",
        new THREE.Float32BufferAttribute(source.attributes.normal.array, 3));
    }
    geometry.setIndex(source.index.array);
    if (!source.attributes.normal) geometry.computeVertexNormals();

    var materials = [material(colorFromArray(source.color, 0xd9e4f2))];
    if (source.brep_faces && source.brep_faces.length) {
      var triangle = 0;
      source.brep_faces.forEach(function (face) {
        if (triangle < face.first)
          geometry.addGroup(triangle * 3, (face.first - triangle) * 3, 0);
        materials.push(material(colorFromArray(face.color, materials[0].color)));
        geometry.addGroup(face.first * 3, (face.last - face.first + 1) * 3,
          materials.length - 1);
        triangle = face.last + 1;
      });
      var total = source.index.array.length / 3;
      if (triangle < total) geometry.addGroup(triangle * 3, (total - triangle) * 3, 0);
    }
    var mesh = new THREE.Mesh(geometry, materials.length === 1 ? materials[0] : materials);
    mesh.name = source.name || "CAD part";
    return mesh;
  }

  function decodeBase64(base64) {
    var binary = atob(base64);
    var bytes = new Uint8Array(binary.length);
    for (var i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }

  function loadOfflineWasm() {
    if (root.OCCT_IMPORT_WASM_BASE64)
      return Promise.resolve(decodeBase64(root.OCCT_IMPORT_WASM_BASE64));
    if (!offlineWasmPromise) {
      offlineWasmPromise = new Promise(function (resolve, reject) {
        var script = document.createElement("script");
        script.src = "libs/occt-import-js.wasm-data.js";
        script.onload = function () {
          if (!root.OCCT_IMPORT_WASM_BASE64) {
            reject(new Error("离线 CAD 解析数据无效"));
            return;
          }
          var bytes = decodeBase64(root.OCCT_IMPORT_WASM_BASE64);
          root.OCCT_IMPORT_WASM_BASE64 = null;
          resolve(bytes);
        };
        script.onerror = function () { reject(new Error("无法读取离线 CAD 解析数据")); };
        document.head.appendChild(script);
      });
    }
    return offlineWasmPromise;
  }

  function getOcct() {
    if (occtPromise) return occtPromise;
    if (location.protocol === "file:") {
      occtPromise = loadOfflineWasm().then(function (wasmBinary) {
        return occtimportjs({ wasmBinary: wasmBinary });
      });
    } else {
      occtPromise = occtimportjs({
        locateFile: function () { return "libs/occt-import-js.wasm"; }
      });
    }
    return occtPromise;
  }

  function loadCad(bytes, extension) {
    if (typeof occtimportjs !== "function")
      return Promise.reject(new Error("CAD 解析器没有加载"));
    return getOcct().then(function (occt) {
      var result;
      if (extension === "step" || extension === "stp")
        result = occt.ReadStepFile(bytes, null);
      else if (extension === "iges" || extension === "igs")
        result = occt.ReadIgesFile(bytes, null);
      else result = occt.ReadBrepFile(bytes, null);
      if (!result || !result.success || !result.meshes || !result.meshes.length)
        throw new Error("CAD 文件解析失败或文件中没有实体");
      var group = new THREE.Group();
      result.meshes.forEach(function (item) { group.add(buildCadMesh(item)); });
      return group;
    });
  }

  function loadBinaryStl(buffer) {
    var view = new DataView(buffer);
    var count = view.getUint32(80, true);
    var positions = new Float32Array(count * 9);
    var normals = new Float32Array(count * 9);
    var offset = 84;
    for (var face = 0; face < count; face++, offset += 50) {
      var nx = view.getFloat32(offset, true);
      var ny = view.getFloat32(offset + 4, true);
      var nz = view.getFloat32(offset + 8, true);
      for (var vertex = 0; vertex < 3; vertex++) {
        var source = offset + 12 + vertex * 12;
        var target = face * 9 + vertex * 3;
        positions[target] = view.getFloat32(source, true);
        positions[target + 1] = view.getFloat32(source + 4, true);
        positions[target + 2] = view.getFloat32(source + 8, true);
        normals[target] = nx; normals[target + 1] = ny; normals[target + 2] = nz;
      }
    }
    return geometryMesh(positions, normals);
  }

  function geometryMesh(positions, normals) {
    var geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    if (normals && normals.length === positions.length)
      geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    else geometry.computeVertexNormals();
    return new THREE.Mesh(geometry, material(0xd9e4f2));
  }

  function loadAsciiStl(text) {
    var values = [];
    var pattern = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g;
    var match;
    while ((match = pattern.exec(text)))
      values.push(Number(match[1]), Number(match[2]), Number(match[3]));
    if (values.length < 9 || values.length % 9 !== 0) throw new Error("STL 文件格式无效");
    return geometryMesh(values, null);
  }

  function loadStl(buffer) {
    if (buffer.byteLength >= 84) {
      var count = new DataView(buffer).getUint32(80, true);
      if (84 + count * 50 <= buffer.byteLength) return loadBinaryStl(buffer);
    }
    return loadAsciiStl(new TextDecoder().decode(buffer));
  }

  function loadObj(text) {
    var vertices = [], normals = [], output = [], outputNormals = [];
    text.split(/\r?\n/).forEach(function (line) {
      var parts = line.trim().split(/\s+/);
      if (parts[0] === "v" && parts.length >= 4)
        vertices.push([Number(parts[1]), Number(parts[2]), Number(parts[3])]);
      else if (parts[0] === "vn" && parts.length >= 4)
        normals.push([Number(parts[1]), Number(parts[2]), Number(parts[3])]);
      else if (parts[0] === "f" && parts.length >= 4) {
        var refs = parts.slice(1);
        for (var i = 1; i < refs.length - 1; i++) {
          [refs[0], refs[i], refs[i + 1]].forEach(function (ref) {
            var indices = ref.split("/");
            var vi = Number(indices[0]);
            vi = vi < 0 ? vertices.length + vi : vi - 1;
            if (!vertices[vi]) throw new Error("OBJ 文件包含无效的顶点索引");
            output.push.apply(output, vertices[vi]);
            if (indices[2]) {
              var ni = Number(indices[2]);
              ni = ni < 0 ? normals.length + ni : ni - 1;
              if (normals[ni]) outputNormals.push.apply(outputNormals, normals[ni]);
            }
          });
        }
      }
    });
    if (!output.length) throw new Error("OBJ 文件中没有可渲染的面");
    return geometryMesh(output, outputNormals);
  }

  function extensionOf(name) {
    var dot = name.lastIndexOf(".");
    return dot < 0 ? "" : name.slice(dot + 1).toLowerCase();
  }

  function load(file) {
    var extension = extensionOf(file.name);
    var supported = ["step", "stp", "iges", "igs", "brep", "brp", "stl", "obj"];
    if (supported.indexOf(extension) < 0)
      return Promise.reject(new Error("不支持 ." + extension + " 文件"));
    return file.arrayBuffer().then(function (buffer) {
      if (extension === "stl") return loadStl(buffer);
      if (extension === "obj") return loadObj(new TextDecoder().decode(buffer));
      return loadCad(new Uint8Array(buffer), extension);
    }).then(normalize);
  }

  function createDefault() {
    var group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), material(0xfff176)));
    group.userData.isDefaultSatellite = true;
    return group;
  }

  function applySolarState(object, state) {
    if (!object) return;
    object.traverse(function (child) {
      if (!child.material) return;
      var materials = Array.isArray(child.material) ? child.material : [child.material];
      materials.forEach(function (mat) {
        if (!mat.color || mat.userData.ignoreSolarState) return;
        var base = mat.userData.satelliteBaseColor || mat.color;
        mat.color.copy(base);
        if (state === "penumbra") mat.color.lerp(new THREE.Color(0xffb74d), 0.48);
        else if (state === "umbra") mat.color.lerp(new THREE.Color(0x26364f), 0.72);
      });
    });
  }

  root.SatelliteModel = {
    load: load,
    createDefault: createDefault,
    applySolarState: applySolarState
  };
})(window);
