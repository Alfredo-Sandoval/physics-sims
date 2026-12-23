export const observer = { cameraDistance:37.05, cameraAngle:90, cameraPhi:0, spin:0, diskInner:3, diskOuter:13.5 };

// At an equatorial circular photon orbit, the radial potential and its
// derivative both vanish. Convert the critical angular momentum to sky slope
// at a finite observer, independently of the numerical ray integrator.
function edge({ spin, cameraDistance:r }, direction) {
    const a = spin/2;
    const orbit = 1+Math.cos(2/3*Math.acos(-direction*spin));
    const lambda = a+direction*Math.sqrt(2*orbit**3);
    const delta = r*r-r+a*a;
    const area = (r*r+a*a)**2-a*a*delta;
    const sine = -lambda*r*r*Math.sqrt(delta)/(area-a*r*lambda);
    return sine/Math.sqrt(1-sine*sine);
}

export function* boundaryRays() {
    for (const spin of [0,0.6,0.998]) {
        const view = { ...observer, spin };
        for (const sign of [-1,1]) {
            const critical = edge(view,sign);
            for (const scale of [0.99,0.999,1.001,1.01]) {
                const x = critical*scale;
                const expected = scale < 1 ? "Captured" : "Escaped";
                yield {view,x,expected};
            }
        }
    }
}
