// Only the three.js pieces the WoodCraft 3D workshop uses. fetch-vendor.sh bundles this with
// esbuild into web/vendor/three.min.js (classic script, global THREE); unused code is tree-shaken.
export {
  WebGLRenderer, Scene, Color, PerspectiveCamera, HemisphereLight, DirectionalLight, PMREMGenerator,
  Mesh, Group, Object3D, BoxGeometry, PlaneGeometry, CylinderGeometry, ExtrudeGeometry, Shape,
  BufferGeometry, BufferAttribute, Float32BufferAttribute,
  MeshStandardMaterial, MeshPhysicalMaterial, MeshBasicMaterial, ShadowMaterial, PointsMaterial, Points,
  CanvasTexture, Raycaster, Vector2, Vector3, Quaternion, Matrix4, Box3, MathUtils,
  SRGBColorSpace, ACESFilmicToneMapping, PCFSoftShadowMap, RepeatWrapping
} from 'three';
export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
export { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
