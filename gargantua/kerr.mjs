// CPU inspection of one pixel. Same sky basis and Boyer–Lindquist coordinates
// as the shader, with smaller steps so a probe can check the radial invariant.
function cameraRay({ cameraDistance:r, cameraAngle, cameraPhi, spin }, x, y) {
    const a = spin/2, theta = cameraAngle*Math.PI/180;
    const st = Math.sin(theta), ct = Math.cos(theta);
    const sigma = r*r+a*a*ct*ct, delta = r*r-r+a*a;
    const area = (r*r+a*a)**2-a*a*delta*st*st;
    const norm = Math.hypot(x,y,1);
    const L = -Math.sqrt(area/sigma)*st*x/norm;
    const energy = Math.sqrt(sigma*delta/area)+a*r/area*L;
    const lambda = L/energy;
    const north = Math.sqrt(sigma)*y/(norm*energy), east = -lambda/st;
    const Q = north*north+ct*ct*(east*east-a*a);
    const b2 = Q+lambda*lambda, K = Q+(lambda-a)**2;
    const radial = Math.sqrt(sigma*delta)/(norm*energy*r*r);
    const initial = [st,0,ct,1/r,-ct*north,east,st*north,radial,cameraPhi*Math.PI/180];
    return { a, lambda, Q, b2, K, initial };
}

function drag(u,{ a,lambda }) {
    return -a*u*(1-a*lambda*u)/Math.max(1-u+a*a*u*u,1e-6);
}

function derivative([x,y,z,u,dx,dy,dz,du], ray) {
    const { a, b2, Q, K } = ray;
    const f = -b2-2*a*a*z*z;
    return [dx,dy,dz,du,f*x,f*y,(f+a*a)*z,u*(a*a-b2+u*(1.5*K-2*a*a*Q*u)),drag(u,ray)];
}

function integrate(s,h,ray) {
    const shift = (d,k) => s.map((v,i) => v+k*d[i]);
    const a = derivative(s,ray);
    const b = derivative(shift(a,h/2),ray);
    const c = derivative(shift(b,h/2),ray);
    const d = derivative(shift(c,h),ray);
    return s.map((v,i) => v+h*(a[i]+2*b[i]+2*c[i]+d[i])/6);
}

/** Screen slopes x and y are positive right and up. Distances use 2GM/c². */
export function traceRay(view, x, y) {
    if (![view.cameraAngle,view.cameraDistance,view.cameraPhi,view.spin,x,y].every(Number.isFinite) ||
        view.cameraDistance < 5 || view.spin < 0 || view.spin > 0.998 ||
        view.cameraAngle <= 0 || view.cameraAngle >= 180) throw new RangeError("Invalid observer or screen slope");
    const ray = cameraRay(view,x,y);
    const { a, lambda, Q, b2, K } = ray;
    const horizon = (1+Math.sqrt(1-4*a*a))/2;
    // An inward ray from outside cannot turn below the innermost photon
    // orbit. Stop before the Boyer–Lindquist azimuth diverges at the horizon.
    const photonOrbit = 1+Math.cos(2/3*Math.acos(-view.spin));
    const path = [], hits = [];
    let s = ray.initial, outcome = "Step limit", residual = 0;
    const base = 0.02/Math.max(1,Math.sqrt(Math.max(0,b2+a*a)));
    for (let i=0; i<3000; i++) {
        const [nx,ny,nz,u,,,,du,twist] = s;
        if (u <= 0) { outcome = "Escaped"; break; }
        if (u >= 1/photonOrbit && du > 0) { outcome = "Captured"; break; }
        const radial = (1+a*(a-lambda)*u*u)**2 - (1-u+a*a*u*u)*K*u*u;
        residual = Math.max(residual,Math.abs(du*du-radial));
        const c = Math.cos(twist), t = Math.sin(twist);
        path.push([(c*nx-t*ny)/u,(t*nx+c*ny)/u,nz/u]);
        const h = Math.min(base,0.04/Math.max(1,Math.abs(drag(u,ray))));
        s = integrate(s,h,ray);
        if (nz*s[2] <= 0 && nz !== s[2]) {
            const r = 1/(u+(s[3]-u)*nz/(nz-s[2]));
            if (r >= view.diskInner && r <= view.diskOuter) hits.push(r);
        }
    }
    return { outcome, hits, path, horizon, residual };
}

/** Sky slope of a point measured right and up from the center of a w by h frame. */
export function screenSlope(view, x, y, w, h) {
    const scale = 2*Math.tan(view.fieldOfView*Math.PI/360)/Math.min(w,h);
    const roll = view.cameraRoll*Math.PI/180, c = Math.cos(roll), s = Math.sin(roll);
    const dx = (x-view.frameX*w)*scale, dy = (y-view.frameY*h)*scale;
    return [c*dx+s*dy,c*dy-s*dx];
}

export function showRay(view, event, frameAspect) {
    const w = innerWidth/(view.compareViews ? 2 : 1);
    const h = frameAspect ? Math.min(innerHeight,innerWidth/frameAspect) : innerHeight;
    if (Math.abs(event.clientY-innerHeight/2)>h/2) return;
    const result = traceRay(view,...screenSlope(view,event.clientX%w-w/2,innerHeight/2-event.clientY,w,h));
    const box = document.getElementById("probe");
    const angle = view.cameraPhi*Math.PI/180;
    const span = Math.max(7,Math.min(14,view.cameraDistance));
    const points = result.path.map(([x,y,z]) => {
        const along = x*Math.cos(angle)+y*Math.sin(angle);
        const cross = y*Math.cos(angle)-x*Math.sin(angle);
        return [140+along*125/span,77-(0.7*cross+0.714*z)*125/span];
    });
    box.querySelector("polyline").setAttribute("points",points.join(" "));
    box.querySelector("circle").setAttribute("r",125*result.horizon/span);
    box.querySelector("strong").textContent = result.outcome+" · "+result.hits.length+(result.hits.length === 1 ? " disk crossing" : " disk crossings");
    box.querySelector("span").textContent = result.hits.length ?
        "First crossing at "+result.hits[0].toFixed(2)+" rₛ" : "No crossing within the disk";
    box.hidden = false;
}
