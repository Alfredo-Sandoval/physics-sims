import * as THREE from "three";

// The same height function positions the spheres and the trails on the illustrative sheet.
export function height(x,z,field) {
  const { a,b,exponent,wave,phase } = field;
  const well = ([cx,cz,m]) => -m/((x-cx)**2+(z-cz)**2+12+0.16*m)**(exponent/2);
  const r = Math.hypot(x,z);
  return well(a)+well(b)+wave*Math.min(1,r/20)*Math.cos(2*(Math.atan2(z,x)-phase)+0.26*r);
}

export function makeSheet() {
  const uniforms = Object.fromEntries(["a","b","exponent","wave","phase","grid","surface"].map(k => [k,{value:0}]));
  const material = new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    vertexShader: `
      uniform vec3 a,b;
      uniform float exponent,wave,phase;
      varying vec2 p;
      varying float y;
      float well(vec3 body) {
        vec2 d = p-body.xy;
        return -body.z / pow(dot(d,d)+12.0+0.16*body.z, exponent*0.5);
      }
      void main() {
        p = position.xy;
        float r = length(p);
        float angle = r > 0.0 ? atan(p.y,p.x) : 0.0;
        y = well(a)+well(b)+wave*min(1.0,r/20.0)*cos(2.0*(angle-phase)+0.26*r);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(p.x,y,p.y,1.0);
      }`,
    fragmentShader: `
      uniform bool grid, surface;
      varying vec2 p;
      varying float y;
      float line(vec2 v) {
        vec2 d = abs(fract(v+0.5)-0.5) / max(fwidth(v),vec2(0.0001));
        return 1.0 - smoothstep(0.1,1.0,min(d.x,d.y));
      }
      void main() {
        float depth = smoothstep(0.0,13.0,-y);
        float edge = 1.0-smoothstep(62.0,110.0,length(p));
        float mesh = grid ? 0.38*line(p/3.0)+0.40*line(p/15.0) : 0.0;
        vec3 ink = mix(vec3(0.025,0.09,0.17),vec3(0.06,0.60,0.75),depth);
        vec3 c = mix(ink,vec3(0.45,0.87,1.0),mesh);
        gl_FragColor = vec4(c,edge*(surface ? 0.95 : mesh));
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(230,230,220,220),material);
  mesh.frustumCulled = false;
  return mesh;
}
