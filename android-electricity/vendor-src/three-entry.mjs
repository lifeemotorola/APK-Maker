// Only the three.js pieces the 3D House uses. fetch-vendor.sh bundles this with esbuild into
// web/vendor/three.min.js (classic script, global THREE) so unused code is tree-shaken away.
export {
  WebGLRenderer, Scene, Color, Fog, PerspectiveCamera, HemisphereLight, DirectionalLight, AmbientLight, PointLight,
  Mesh, Group, Object3D, BoxGeometry, PlaneGeometry, CylinderGeometry, SphereGeometry, ConeGeometry, TorusGeometry, CircleGeometry,
  RingGeometry, TubeGeometry, ExtrudeGeometry, Shape, CatmullRomCurve3, BufferGeometry, Float32BufferAttribute,
  MeshStandardMaterial, MeshLambertMaterial, MeshBasicMaterial, LineBasicMaterial, LineSegments, EdgesGeometry,
  CanvasTexture, Sprite, SpriteMaterial, Points, PointsMaterial, Line, Raycaster, Vector2, Vector3, MathUtils, Clock,
  SRGBColorSpace, ACESFilmicToneMapping, PCFSoftShadowMap, DoubleSide, RepeatWrapping, AdditiveBlending
} from 'three';
export { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
