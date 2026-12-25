import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * แสงเงาแบบ "อบไว้ล่วงหน้า" (baked ambient occlusion) — คำนวณครั้งเดียวตอนโหลดฉาก ไม่ใช่ทุกเฟรม
 *  1) ถ่ายภาพความสูงของฉากจากด้านบน (กล้อง orthographic) ลง render target ครั้งเดียว
 *  2) คำนวณ AO จากความสูงรอบ ๆ แต่ละจุด (heightfield AO) → texture 2 ช่อง: R = ค่าความสว่าง AO, G = ความสูง
 *  3) วัสดุ Standard/Lambert/Phong อ่าน texture นี้ 2 ครั้งต่อพิกเซล แล้วลดแสงรอบทิศ (ambient/IBL) ตรงซอก มุมผนังติดพื้น ใต้ต้นไม้/หลังคา
 *  ต้นทุนต่อเฟรม = อ่าน texture 2 ครั้ง (ไม่มี pass เพิ่ม ไม่มี SSAO)
 *  วัตถุที่เคลื่อนที่ (รถ เครื่องบิน ใบพัด) ไม่ถูกอบ — ตรวจจากตำแหน่งที่เปลี่ยนไประหว่างสองช่วงเวลา
 */
export type BakedAO = {
  /** แพตช์วัสดุในฉาก (เรียกก่อนคอมไพล์ shader) */
  patch: (root: THREE.Object3D) => void;
  /** สำเนาวัสดุที่ใช้ shader ตัวเดิม (ไม่ต้องคอมไพล์ใหม่) ; glow = เรืองแสงตามสีผิว (0 = ปกติ) — ใช้ไฮไลต์จุดที่เลือก */
  tint: <T extends THREE.Material>(m: T, glow: number) => T;
  /** จดตำแหน่งวัตถุ (เรียกตอนเริ่ม loop) */
  snapshot: () => void;
  /** อบ AO (วัตถุที่ย้ายตำแหน่งหลัง snapshot ถือว่าเคลื่อนที่ → ไม่อบ) */
  bake: () => number;
  setEnabled: (on: boolean) => void;
  setDetail: (on: boolean) => void;
  /** เวลา (วินาที) ให้เงาเมฆเลื่อน */
  tick: (sec: number) => void;
  /** ความเข้มเงาเมฆ 0–1 (0 = ปิด) */
  setCloudShadow: (k: number) => void;
  debug: (mode: number) => number[];
  dispose: () => void;
};

export function createBakedAO(renderer: THREE.WebGLRenderer, scene: THREE.Scene, area: { cx: number; cz: number; half: number; res?: number; radius?: number; strength?: number }): BakedAO {
  const res = area.res ?? 2048, size = area.half * 2, x0 = area.cx - area.half, z1 = area.cz + area.half;
  const U = { tBakedAO: { value: null as THREE.Texture | null }, uBakedAOB: { value: new THREE.Vector4(x0, z1, size, 0) }, uBaoDetail: { value: 1 }, uBaoCloud: { value: new THREE.Vector3(0, 0, 0.42) } };
  const aoRT = new THREE.WebGLRenderTarget(res, res, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  aoRT.texture.colorSpace = THREE.NoColorSpace;

  const patched = new WeakSet<THREE.Material>(), base = new WeakMap<THREE.Material, { compile: THREE.Material['onBeforeCompile']; key: THREE.Material['customProgramCacheKey'] }>();
  const VDECL = `varying vec3 vBaoW;\nvarying vec3 vBaoN;\n`;
  const VCODE = `
{ vec4 bw = vec4( transformed, 1.0 ); vec3 bn = objectNormal;
#ifdef USE_INSTANCING
  bw = instanceMatrix * bw; bn = mat3( instanceMatrix ) * bn;
#endif
  vBaoW = ( modelMatrix * bw ).xyz; vBaoN = mat3( modelMatrix ) * bn; }`;
  const FDECL = `varying vec3 vBaoW;\nvarying vec3 vBaoN;\nuniform sampler2D tBakedAO;\nuniform vec4 uBakedAOB;\nuniform float uBaoDetail;
uniform float uBaoGlow;
uniform vec3 uBaoCloud;
float bHash( vec2 p ){ p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
float bNoise( vec2 p ){ vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( bHash( i ), bHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( bHash( i + vec2( 0.0, 1.0 ) ), bHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
`;
  /* ผิวไม่เรียบแบบ CG: ด่างเป็นหย่อม ๆ บนพื้น/ถนน/หลังคา (~8 ม. + ~1 ม.) และคราบไหลเป็นแนวตั้งบนผนัง — สร้างจากพิกัดโลก ไม่ใช้ texture
     ลายละเอียดจางหายเมื่ออยู่ไกล (ไม่กระพริบ) ; ข้ามวัสดุมันวาว (กระจก/โลหะ/น้ำ) */
  const FDETAIL = `
if ( uBaoDetail > 0.5 ) {
  float bRough = 1.0;
#ifdef USE_VRM
  bRough = vRM.x * ( 1.0 - vRM.y );   // วัสดุรวม (factoryScene3d vmShader)
#elif defined( STANDARD )
  bRough = roughness * ( 1.0 - metalness );
#endif
  if ( bRough > 0.45 ) {
    vec3 bN = normalize( vBaoN ); float up = abs( bN.y );
    vec2 bt = normalize( vec2( -bN.z, bN.x ) + vec2( 1e-4 ) );
    vec2 p = up > 0.7 ? vBaoW.xz : vec2( dot( vBaoW.xz, bt ), vBaoW.y );
    float fw = max( fwidth( p.x ), fwidth( p.y ) );
    float n1 = bNoise( p * 0.13 + 17.0 ) - 0.5;
    float n2 = ( bNoise( p * 1.1 ) - 0.5 ) * ( 1.0 - smoothstep( 0.25, 0.8, fw ) );
    float k = up > 0.7 ? 0.11 * n1 + 0.07 * n2 : 0.05 * n1 + 0.03 * n2;
    if ( up < 0.3 ) { float st = bNoise( vec2( p.x * 1.7, p.y * 0.06 ) ) * ( 1.0 - smoothstep( 0.2, 0.6, fw ) ); k -= 0.06 * st * st; }
    diffuseColor.rgb *= 1.0 + k;
  }
}`;
  const FCODE = `
totalEmissiveRadiance += diffuseColor.rgb * uBaoGlow;
if ( uBaoCloud.z > 0.0 ) {   // เงาเมฆเลื่อนผ่านพื้น/หลังคา (ลดเฉพาะแสงแดดตรง)
  vec2 cp = ( vBaoW.xz + vec2( uBaoCloud.x * 4.0, uBaoCloud.x * 1.3 ) ) / 420.0;
  float cn = bNoise( cp ) * 0.6 + bNoise( cp * 2.3 + 5.1 ) * 0.3 + bNoise( cp * 5.1 + 9.7 ) * 0.1;
  float cs = 1.0 - uBaoCloud.z * smoothstep( 0.56, 0.72, cn );
  reflectedLight.directDiffuse *= cs; reflectedLight.directSpecular *= cs;
}
if ( uBakedAOB.w > 0.5 ) {
  vec2 bUv = vec2( vBaoW.x - uBakedAOB.x, uBakedAOB.y - vBaoW.z ) / uBakedAOB.z;
  vec2 bE = min( bUv, 1.0 - bUv );
  if ( min( bE.x, bE.y ) > 0.0 ) {
    vec3 bN = normalize( vBaoN );
    vec2 s = texture2D( tBakedAO, bUv ).rg; float dy = vBaoW.y - s.g;
    float aoT = dy < -0.6 ? min( s.r, 0.62 ) : ( dy < 0.8 ? s.r : 1.0 );            // ผิวบน: AO ของจุดนั้น ; อยู่ใต้ของที่คลุม (ต้นไม้/หลังคา) → ร่มทึบ
    vec2 s2 = texture2D( tBakedAO, bUv + vec2( bN.x, -bN.z ) * ( 0.7 / uBakedAOB.z ) ).rg; float dw = vBaoW.y - s2.g;
    float aoW = dw < -0.6 ? 1.0 : mix( s2.r, 1.0, smoothstep( 0.0, 3.2, dw ) );     // ผนัง: มืดลงใกล้จุดที่ผนังจรดพื้น/หลังคาที่ต่ำกว่า
    float bAO = mix( 1.0, aoT, smoothstep( 0.5, 0.85, abs( bN.y ) ) ) * mix( 1.0, aoW, 1.0 - abs( bN.y ) );
    bAO = mix( 1.0, bAO, smoothstep( 0.0, 0.03, min( bE.x, bE.y ) ) );
    if ( uBakedAOB.w > 1.5 ) { reflectedLight.directDiffuse = vec3( bAO ); reflectedLight.indirectDiffuse = vec3( 0.0 ); reflectedLight.directSpecular = vec3( 0.0 ); reflectedLight.indirectSpecular = vec3( 0.0 ); }
    reflectedLight.indirectDiffuse *= bAO; reflectedLight.indirectSpecular *= bAO;
    reflectedLight.directDiffuse *= mix( 1.0, bAO, 0.55 ); reflectedLight.directSpecular *= mix( 1.0, bAO, 0.55 );
  }
}`;
  const NOGLOW = { value: 0 }, glows = new WeakMap<THREE.Material, { value: number }>();
  function patchMat(m: THREE.Material) {
    if (patched.has(m) || m.userData.noBao) return;
    const mm = m as THREE.MeshStandardMaterial;
    if (!(mm.isMeshStandardMaterial || (m as THREE.MeshLambertMaterial).isMeshLambertMaterial || (m as THREE.MeshPhongMaterial).isMeshPhongMaterial)) return;
    patched.add(m);
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey;
    base.set(m, { compile: prev, key: prevKey });
    m.onBeforeCompile = (sh, r) => {
      prev.call(m, sh, r);
      if (!sh.fragmentShader.includes('#include <aomap_fragment>')) return;
      sh.uniforms.tBakedAO = U.tBakedAO; sh.uniforms.uBakedAOB = U.uBakedAOB; sh.uniforms.uBaoDetail = U.uBaoDetail; sh.uniforms.uBaoCloud = U.uBaoCloud; sh.uniforms.uBaoGlow = glows.get(m) ?? NOGLOW;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + VDECL).replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + VCODE);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FDECL).replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + FCODE).replace('#include <color_fragment>', '#include <color_fragment>\n' + FDETAIL);
    };
    m.customProgramCacheKey = () => prevKey.call(m) + '|bakedAO';
    m.needsUpdate = true;
  }
  /** Material.clone() ไม่คัดลอก onBeforeCompile/cache key → ถ้าไม่ใส่คืน three จะคอมไพล์ shader ใหม่ทุกครั้ง (หน้าจอค้าง) */
  function tint<T extends THREE.Material>(m: T, glow: number): T {
    const c = m.clone() as T;
    if (!patched.has(m)) return c;
    const src = base.get(m)!;
    c.onBeforeCompile = src.compile; c.customProgramCacheKey = src.key;
    if (m.defines) c.defines = { ...m.defines };
    glows.set(c, { value: glow });
    patchMat(c);
    return c;
  }
  function patch(root: THREE.Object3D) {
    root.traverse(o => { const mat = (o as THREE.Mesh).material; if (!mat || !(o as THREE.Mesh).isMesh) return; for (const m of Array.isArray(mat) ? mat : [mat]) patchMat(m) });
  }

  // ---------- ตรวจวัตถุเคลื่อนที่ ----------
  let snap = new Map<THREE.Object3D, string>();
  const sig = (o: THREE.Object3D) => { const e = o.matrixWorld.elements; let s = ''; for (const i of [0, 2, 12, 13, 14]) s += e[i].toFixed(2) + ','; const im = (o as THREE.InstancedMesh).instanceMatrix; return s + (im ? im.version : '') };
  function snapshot() { snap = new Map(); scene.updateMatrixWorld(); scene.traverse(o => { if ((o as THREE.Mesh).isMesh) snap.set(o, sig(o)) }) }

  // ---------- อบ ----------
  const camY = 800, near = 1, far = camY + 20;
  const oc = new THREE.OrthographicCamera(-area.half, area.half, area.half, -area.half, near, far);
  oc.position.set(area.cx, camY, area.cz); oc.up.set(0, 0, -1); oc.lookAt(area.cx, 0, area.cz); oc.updateMatrixWorld();
  const depthM = new THREE.MeshDepthMaterial({ depthPacking: THREE.BasicDepthPacking, side: THREE.DoubleSide });
  const aoQ = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: { tH: { value: null }, uD: { value: new THREE.Vector4(camY, near, far, size) }, uR: { value: area.radius ?? 14 }, uS: { value: area.strength ?? 1.6 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }',
    fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D tH; uniform vec4 uD; uniform float uR, uS;
      float H( vec2 uv ){ float r = texture2D( tH, uv ).r; return uD.x - uD.y - ( 1.0 - r ) * ( uD.z - uD.y ); }
      void main(){
        float h0 = H( vUv ), occ = 0.0, ws = 0.0;
        for ( int i = 0; i < 96; i ++ ) {
          float t = ( float( i ) + 0.5 ) / 96.0, r = mix( 0.45, uR, t * sqrt( t ) ), a = float( i ) * 2.39996323;
          float dh = H( vUv + vec2( cos( a ), sin( a ) ) * r / uD.w ) - h0 - 0.12;
          float w = 1.0 - 0.6 * t;
          occ += w * clamp( dh / ( r * 1.15 ), 0.0, 1.0 ); ws += w;
        }
        float ao = clamp( 1.0 - uS * occ / ws, 0.3, 1.0 );
        gl_FragColor = vec4( ao, h0, 0.0, 1.0 );
      }`,
    depthTest: false, depthWrite: false,
  }));
  function bake() {
    const t0 = performance.now();
    scene.updateMatrixWorld();
    const hRT = new THREE.WebGLRenderTarget(res, res, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    const hidden: THREE.Object3D[] = [];
    scene.traverse(o => {
      if (!o.visible) return;
      const mesh = o as THREE.Mesh, mat = mesh.material as THREE.Material | THREE.Material[] | undefined, m0 = Array.isArray(mat) ? mat[0] : mat;
      let skip = !mesh.isMesh ? ((o as THREE.Sprite).isSprite || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) : false;
      if (mesh.isMesh) skip = o.renderOrder < 0 || !m0 || (m0.transparent && (!m0.depthWrite || m0.opacity < 0.5)) || (m0 as THREE.ShaderMaterial).isShaderMaterial || (o.userData && o.userData.veh) || (snap.has(o) && snap.get(o) !== sig(o));
      if (skip) { o.visible = false; hidden.push(o) }
    });
    const pRT = renderer.getRenderTarget(), pOv = scene.overrideMaterial, pBg = scene.background, pFog = scene.fog, pAuto = renderer.shadowMap.autoUpdate, pCol = new THREE.Color(), pA = renderer.getClearAlpha();
    renderer.getClearColor(pCol);
    scene.overrideMaterial = depthM; scene.background = null; scene.fog = null; renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(hRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, oc);
    scene.overrideMaterial = pOv; scene.background = pBg; scene.fog = pFog; renderer.shadowMap.autoUpdate = pAuto;
    for (const o of hidden) o.visible = true;
    (aoQ.material as THREE.ShaderMaterial).uniforms.tH.value = hRT.texture;
    renderer.setRenderTarget(aoRT); aoQ.render(renderer);
    renderer.setRenderTarget(pRT); renderer.setClearColor(pCol, pA);
    hRT.dispose();
    U.tBakedAO.value = aoRT.texture; U.uBakedAOB.value.w = 1;
    return performance.now() - t0;
  }
  return {
    patch, tint, snapshot, bake,
    setEnabled: on => { U.uBakedAOB.value.w = on && U.tBakedAO.value ? 1 : 0 },
    setDetail: on => { U.uBaoDetail.value = on ? 1 : 0 },
    tick: (sec: number) => { U.uBaoCloud.value.x = sec % 100000 },
    setCloudShadow: (k: number) => { U.uBaoCloud.value.z = k },
    debug: (mode: number) => { U.uBakedAOB.value.w = mode; const px = new Uint16Array(4 * 64), out: number[] = [];
      for (let i = 0; i < 8; i++) { renderer.readRenderTargetPixels(aoRT, (res * (i + 0.5) / 8) | 0, (res / 2) | 0, 8, 8, px); out.push(+THREE.DataUtils.fromHalfFloat(px[0]).toFixed(3), +THREE.DataUtils.fromHalfFloat(px[1]).toFixed(1)) } return out },
    dispose: () => { aoRT.dispose(); depthM.dispose(); aoQ.dispose(); (aoQ.material as THREE.Material).dispose() },
  };
}
