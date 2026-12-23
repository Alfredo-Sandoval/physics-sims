import * as THREE from "three";
import { fragmentShader, vertexShader } from "../gargantua/shaders.mjs";
import { observer, boundaryRays } from "./kerr-boundaries.mjs";

// Run the actual fragment integrator on a single pixel. An empty disk prevents
// absorption from ending the path early. Encode its final radius before tonemapping.
export function checkBoundaries() {
    const end = fragmentShader.indexOf("vec3 previous =");
    if (end < 0) throw new Error("Could not locate the end of the Kerr shader loop");
    const diagnostic = fragmentShader.slice(0,end) + `
        bool captured = y.w >= 1.0/photonOrbit && v.w > 0.0;
        gl_FragColor = vec4(captured ? 1.0 : 0.0, y.w <= 0.0 ? 1.0 : 0.0, 0.0, 1.0);
    }`;
    const renderer = new THREE.WebGLRenderer();
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1,1,1,-1,0,1);
    const target = new THREE.WebGLRenderTarget(1,1);
    const params = { ...observer, resolution:[1,1], jitter:[0,0], fieldOfView:90, diskInner:100, diskOuter:99 };
    const uniforms = Object.fromEntries(Object.entries(params).map(([key,value]) => [key,{ value }]));
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader:diagnostic });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2,2),material);
    quad.frustumCulled = false;
    scene.add(quad);
    renderer.setRenderTarget(target);
    const pixel = new Uint8Array(4);
    let count = 0;
    try {
        for (const {view,x,expected} of boundaryRays()) {
            uniforms.spin.value = view.spin;
            uniforms.jitter.value = [x/2,0];
            renderer.render(scene,camera);
            renderer.readRenderTargetPixels(target,0,0,1,1,pixel);
            const actual = pixel[0] === 255 ? "Captured" : pixel[1] === 255 ? "Escaped" : "Step limit";
            if (actual !== expected) throw new Error(`Spin ${view.spin}, slope ${x}, expected ${expected}, got ${actual}`);
            count++;
        }
    } finally {
        quad.geometry.dispose();
        material.dispose();
        target.dispose();
        renderer.dispose();
    }
    return count;
}
