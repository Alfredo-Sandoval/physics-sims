// Units: the Schwarzschild radius is 1 (so M = 0.5), and spin is the
// dimensionless Kerr parameter chi = a / M. The disk lies in the z = 0 plane and
// rotates counterclockwise about +z, the same sense as the hole's spin.

export const vertexShader = `
    void main() {
        gl_Position = vec4(position, 1.0);
    }
`;

// Frames are averaged in a reversible 0-1 encoding, so bright edges antialias
// cleanly, then decoded to linear light for the lens flare and tone curve.
const frameCodec = `
    vec3 encodeFrame(vec3 c) {
        return sqrt(c / (1.0 + max(c.r, max(c.g, c.b))));
    }
    vec3 decodeFrame(vec3 e) {
        e *= e;
        return e / max(1.0 - max(e.r, max(e.g, e.b)), 1e-3);
    }
`;

// In Compare, keeps a lookup inside the fragment's own half so light from one
// view never spills into the other.
const splitLookup = `
    uniform bool compareViews;
    vec2 keepSide(vec2 uv, float side, float texel) {
        if (compareViews) uv.x = clamp(uv.x, 0.5*(side + texel), 0.5*(side + 1.0 - texel));
        return uv;
    }
`;

export const fragmentShader = `
    precision highp float;
    ${frameCodec}

    uniform float time;
    uniform vec2 resolution;
    uniform vec2 jitter;
    uniform float frameAspect;
    uniform float cameraDistance;
    uniform float cameraAngle;
    uniform float cameraPhi;
    uniform float cameraRoll;
    uniform vec2 framing;
    uniform float diskInner;
    uniform float diskOuter;
    uniform float spin;
    uniform float realism;
    uniform float fieldOfView;
    uniform float diskTemperature;
    uniform sampler2D previousFrame;
    uniform float blendWeight;

    const float PI = 3.14159265359;
    const float TAU = 6.28318530718;
    const float MASS = 0.5;
    // Prograde escape paths can wind many times near the critical curve at spin 0.998.
    const int MAX_STEPS = 640;
    uniform bool compareViews;
    const float DISK_SPIN_RATE = 3.0;
    const float FLOW_PERIOD = 18.0;
    const float EXPOSURE = 1.7;
    // Face-on optical depth of the densest gas; the film's disk was
    // "marginally optically thick".
    const float DISK_OPACITY = 0.9;

    float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
    }

    // Value noise that wraps every "period" cells in x, so the disk texture
    // has no seam where the azimuth jumps from +pi to -pi.
    float periodicNoise(vec2 p, float period) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float x0 = mod(i.x, period);
        float x1 = mod(i.x + 1.0, period);
        float a = hash12(vec2(x0, i.y));
        float b = hash12(vec2(x1, i.y));
        float c = hash12(vec2(x0, i.y + 1.0));
        float d = hash12(vec2(x1, i.y + 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
    }

    float periodicFbm(vec2 p, float period) {
        float value = 0.0;
        float amplitude = 0.5;
        for (int i = 0; i < 5; i++) {
            value += amplitude * periodicNoise(p, period);
            p = p * 2.0 + vec2(0.0, 17.3);
            period *= 2.0;
            amplitude *= 0.5;
        }
        return value / 0.96875;
    }

    // Point stars on a cube-mapped grid. Each keeps a width of about one pixel
    // on the undistorted sky, so any arc or stretching comes from lensing.
    vec3 starLayer(vec3 dir, float cells, float density, float width) {
        vec3 m = abs(dir);
        float face;
        vec2 p;
        if (m.x >= m.y && m.x >= m.z) { p = dir.yz/m.x; face = dir.x > 0.0 ? 1.0 : 2.0; }
        else if (m.y >= m.z) { p = dir.xz/m.y; face = dir.y > 0.0 ? 3.0 : 4.0; }
        else { p = dir.xy/m.z; face = dir.z > 0.0 ? 5.0 : 6.0; }
        vec2 grid = p*cells;
        vec2 cell = floor(grid);
        vec2 seed = cell + face*vec2(157.3,311.7);
        if (hash12(seed) > density) return vec3(0.0);
        vec2 center = 0.2 + 0.6*vec2(hash12(seed + 11.1),hash12(seed + 23.7));
        float d = length(fract(grid) - center)/(cells*width);
        // Many faint stars and few bright ones.
        float brightness = 0.03 + 0.9*pow(hash12(seed + 37.9),9.0);
        vec3 tint = mix(vec3(1.0,0.80,0.62),vec3(0.72,0.84,1.0),hash12(seed + 51.3));
        return tint*brightness*exp(-d*d);
    }

    vec3 sampleStars(vec3 dir, float pixelAngle) {
        float width = clamp(pixelAngle,0.0004,0.003);
        vec3 color = starLayer(dir,30.0,0.4,width) + 0.3*starLayer(dir.yzx,80.0,0.3,width);
        // A faint cool band stands in for unresolved starlight.
        float band = dot(dir,normalize(vec3(0.35,-0.45,0.82)));
        return color + vec3(0.0011,0.0016,0.0024)*(0.35 + exp(-14.0*band*band));
    }

    // Linear-light RGB chromaticity of a blackbody (Tanner Helland's fit).
    vec3 blackbody(float kelvin) {
        float t = clamp(kelvin, 1000.0, 40000.0) / 100.0;
        float r = t <= 66.0 ? 1.0 : 1.29293618606 * pow(t - 60.0, -0.1332047592);
        float g = t <= 66.0
            ? 0.39008157876 * log(t) - 0.63184144378
            : 1.12989086089 * pow(t - 60.0, -0.0755148492);
        float b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : 0.54320678911 * log(t - 10.0) - 1.19625408914);
        return pow(clamp(vec3(r, g, b), 0.0, 1.0), vec3(2.2));
    }

    // Gralla & Lupsasca (2020), arXiv:1910.12881, Eqs. 6–8. Integrate
    // u = 1/r and the unit angular direction in past-directed Mino time.
    // Factoring out the radial azimuth term avoids dividing by sin²θ near a pole.
    vec4 kerrAcceleration(vec4 y, vec4 constants) {
        float u = y.w;
        float a2 = constants.x, b2 = constants.y;
        vec3 angular = -(b2 + 2.0*a2*y.z*y.z)*y.xyz;
        angular.z += a2*y.z;
        return vec4(angular, u*(a2-b2 + u*(1.5*constants.z - 2.0*a2*constants.w*u)));
    }

    float dragging(float u, float a, float lambda) {
        return -a*u*(1.0-a*lambda*u) / max(1.0-u+a*a*u*u,1e-6);
    }

    vec3 rotateZ(vec3 n, float angle) {
        float c = cos(angle), s = sin(angle);
        return vec3(c*n.x-s*n.y,s*n.x+c*n.y,n.z);
    }

    void stepKerr(inout vec4 y, inout vec4 v, inout float twist,
                  vec4 constants, float a, float lambda, float h) {
        vec4 k1 = kerrAcceleration(y,constants);
        vec4 y2 = y + 0.5*h*v;
        vec4 k2 = kerrAcceleration(y2,constants);
        vec4 y3 = y2 + 0.25*h*h*k1;
        vec4 k3 = kerrAcceleration(y3,constants);
        vec4 y4 = y + h*v + 0.5*h*h*k2;
        vec4 k4 = kerrAcceleration(y4,constants);
        twist += h/6.0 * (dragging(y.w,a,lambda) + 2.0*dragging(y2.w,a,lambda)
                + 2.0*dragging(y3.w,a,lambda) + dragging(y4.w,a,lambda));
        y += h*v + h*h/6.0 * (k1+k2+k3);
        v += h/6.0 * (k1+2.0*k2+2.0*k3+k4);
    }
    // Kerr prograde circular orbit (Boyer-Lindquist): angular velocity.
    float orbitalOmega(float r) {
        float a = spin * MASS;
        return sqrt(MASS) / (pow(r, 1.5) + a * sqrt(MASS));
    }

    // Kerr prograde circular orbit: time component of the emitter 4-velocity.
    float orbitalLorentz(float r) {
        float a = spin * MASS;
        float r15 = pow(r, 1.5);
        float denom = r15 - 3.0 * MASS * sqrt(r) + 2.0 * a * sqrt(MASS);
        return (r15 + a * sqrt(MASS)) / (pow(r, 0.75) * sqrt(max(denom, 1e-3)));
    }

    // Disk texture in the co-rotating frame: long thin strands broken into
    // filaments, a dense core, and wisps that fray out raggedly toward the
    // outer radius. Two phase-offset layers crossfade so Keplerian shear
    // never winds the pattern into noise.
    //
    // "footprint" is how much of the disk one pixel covers where the ray lands.
    // Strands finer than that fade to their average brightness instead of
    // aliasing into speckle.
    float diskDensity(float r, float azimuth, float footprint, float mu) {
        float radialSpan = footprint / (r * mu);
        float angularSpan = footprint / (TAU * r);
        float coarseFade = smoothstep(0.004, 0.015, radialSpan);
        float fineFade = smoothstep(0.001, 0.004, radialSpan);
        float breakFade = smoothstep(0.008, 0.03, angularSpan);
        float omega = orbitalOmega(r) * DISK_SPIN_RATE;
        float logR = log(r);
        float phase = time / FLOW_PERIOD;
        float density = 0.0;
        for (int layer = 0; layer < 2; layer++) {
            float layerPhase = fract(phase + float(layer) * 0.5);
            float weight = 1.0 - abs(2.0 * layerPhase - 1.0);
            float angle = azimuth - omega * layerPhase * FLOW_PERIOD + float(layer) * 2.39;
            float u = angle / TAU;
            float offset = floor(phase + float(layer) * 0.5) * 7.31;

            // Strands are contour lines of noise stretched along the orbit:
            // fine arcs with dark gaps between them, broken up along their
            // length and bundled more tightly toward the core.
            float warp = periodicFbm(vec2(u * 6.0, logR * 5.0 - offset), 6.0);
            float flow = periodicFbm(vec2(u * 9.0, logR * 16.0 + warp * 2.5 + offset), 9.0);
            float fine = periodicFbm(vec2(u * 16.0 + flow * 3.0, logR * 44.0 + warp * 4.0 - offset), 16.0);
            float coarseLines = 1.0 - smoothstep(0.0, 0.7, abs(fract(flow * 4.0) - 0.5) * 2.0);
            float fineLines = 1.0 - smoothstep(0.0, 0.5, abs(fract(fine * 5.0) - 0.5) * 2.0);
            float breaks = smoothstep(0.3, 0.7, periodicFbm(vec2(u * 18.0 + flow * 4.0, logR * 7.0 - offset), 18.0));
            coarseLines = mix(coarseLines, 0.35, coarseFade);
            fineLines = mix(fineLines, 0.25, fineFade);
            breaks = mix(breaks, 0.5, breakFade);
            float strands = (coarseLines * 0.7 + fineLines * 0.55) * mix(0.15, 1.1, breaks);

            // Ragged outer boundary: the disk's reach varies with azimuth.
            float reach = diskOuter * (0.46 + 0.8 * periodicFbm(vec2(u * 7.0, logR * 3.0 + offset), 7.0));
            float core = 1.0 - smoothstep(0.3, 0.6, r / reach);
            float fray = 1.0 - smoothstep(0.55, 1.0, r / reach);

            // Gas thins with radius, so the disk is brightest at its inner edge.
            float thinning = mix(1.0, 0.4, smoothstep(diskInner, reach * 0.55, r));
            float dense = (0.3 + 0.9 * strands) * thinning;
            float lace = strands * strands * 1.3;
            density += weight * mix(lace * fray, dense, core);
        }
        return density;
    }

    // Emission and opacity where the ray crosses the disk plane. The disk is a
    // thin slab of marginally optically thick gas: its optical depth along the
    // ray grows as 1/cos of the angle to the disk normal, so the thin outer
    // wisps glow brightly edge-on but barely register when seen face-on.
    vec4 shadeDisk(vec3 hit, float mu, float footprint, float shift, float look) {
        float r = length(hit.xy);
        if (r < diskInner || r > diskOuter) {
            return vec4(0.0);
        }

        // Illustrative zero-torque thin disk with a small temperature floor
        // (r = 49/36 of the inner edge). At zero realism the temperature is
        // uniform, as for the film's cooled 4500 K disk.
        float rPeak = diskInner * 49.0 / 36.0;
        float zeroTorque = max(1.0 - sqrt(diskInner / r), 0.0) * 7.0;
        float profile = pow(r / rPeak, -0.75) * pow(zeroTorque + 0.02, 0.25);
        profile = pow(profile, look);

        // Redshift g = E_observed / E_emitted for a circular emitter. The film
        // left out Doppler and gravitational shifts, so realism fades them in.
        float g = shift;
        g = pow(max(g, 1e-3), look);

        float observedT = diskTemperature * profile * g;
        vec3 source = blackbody(observedT) * pow(profile * g, 4.0) * EXPOSURE;

        float density = diskDensity(r, atan(hit.y, hit.x), footprint, mu);
        // Film grade: dense inner gas reads as cream-white, thinner strands as
        // peach, and the outer wisps fall off to a dim orange-brown.
        float heat = 1.0 - smoothstep(rPeak, 0.75 * diskOuter, r);
        float body = smoothstep(0.1, 1.0, density);
        float glowing = heat * mix(0.5, 1.0, body);
        vec3 film = mix(vec3(1.0, 0.55, 0.30), vec3(1.0, 0.74, 0.68), smoothstep(0.0, 0.5, glowing));
        film = mix(film, vec3(1.0, 0.98, 1.10), smoothstep(0.45, 1.0, glowing));
        film *= mix(0.3, 1.9, heat * heat) * mix(0.4, 1.0, body);
        source *= mix(film, vec3(1.0), look);

        float innerEdge = smoothstep(diskInner, diskInner * 1.03, r);
        float alpha = innerEdge * (1.0 - exp(-DISK_OPACITY * density / mu));
        return vec4(source, alpha);
    }

    void main() {
        float frameHeight = frameAspect > 0.0 ? min(resolution.y,resolution.x/frameAspect) : resolution.y;
        vec2 screen = gl_FragCoord.xy + jitter - 0.5*resolution;
        if (abs(gl_FragCoord.y - 0.5*resolution.y) > 0.5*frameHeight + 1.0) {
            gl_FragColor = vec4(0.0,0.0,0.0,1.0);
            return;
        }
        float halfWidth = compareViews ? 0.5*resolution.x : resolution.x;
        float look = compareViews ? step(0.0,screen.x) : realism;
        if (compareViews) screen.x -= (look-0.5)*halfWidth;
        // Framing shifts the lens to place the hole off-center; roll then tilts
        // the camera about it. kerr.mjs repeats this mapping for the probe.
        screen -= framing*vec2(halfWidth,frameHeight);
        float cr = cos(radians(cameraRoll)), sr = sin(radians(cameraRoll));
        screen = vec2(cr*screen.x + sr*screen.y,cr*screen.y - sr*screen.x);
        float pixelAngle = 2.0*tan(radians(fieldOfView)*0.5)/min(halfWidth,frameHeight);
        vec3 d = normalize(vec3(screen*pixelAngle,1.0));

        // Local orthonormal sky of a zero-angular-momentum observer. L and E
        // refer to the future-directed photon arriving along the reversed ray.
        float theta = radians(cameraAngle), phi = radians(cameraPhi);
        float st = sin(theta), ct = cos(theta);
        float a = MASS*spin, r = cameraDistance;
        float sigma = r*r + a*a*ct*ct, delta = r*r-r+a*a;
        float area = pow(r*r+a*a,2.0)-a*a*delta*st*st;
        float L = -sqrt(area/sigma)*st*d.x;
        float energy = sqrt(sigma*delta/area) + a*r/area*L;
        float lambda = L/energy;
        float north = sqrt(sigma)*d.y/energy;
        float east = -lambda/st;
        float carter = north*north + ct*ct*(east*east-a*a);
        float b2 = carter + lambda*lambda;
        vec4 constants = vec4(a*a,b2,carter+(lambda-a)*(lambda-a),carter);
        vec4 y = vec4(st,0.0,ct,1.0/r);
        vec4 v = vec4(-ct*north,east,st*north,sqrt(sigma*delta)*d.z/(energy*r*r));
        float twist = phi;
        float photonOrbit = 1.0+cos((2.0/3.0)*acos(-spin));
        float baseStep = 0.085/max(1.0,sqrt(max(0.0,b2+a*a)));
        vec3 color = vec3(0.0);
        float transmittance = 1.0;
        for (int i=0; i<MAX_STEPS; i++) {
            float u = y.w;
            // Limit the angular step near the prograde photon orbit.
            float h = min(baseStep,0.14/max(1.0,abs(dragging(u,a,lambda))));
            if (v.w < 0.0) h = min(h, -1.001*u/v.w);
            vec4 prev = y;
            float angle = twist;
            stepKerr(y,v,twist,constants,a,lambda,h);
            if (prev.z*y.z <= 0.0 && prev.z != y.z) {
                float t = prev.z/(prev.z-y.z);
                float invR = mix(u,y.w,t);
                if (invR >= 1.0/diskOuter && invR <= 1.0/diskInner) {
                    vec3 hit = rotateZ(normalize(mix(prev.xyz,y.xyz,t)),mix(angle,twist,t))/invR;
                    float footprint = 1.5*pixelAngle*max(length(hit-rotateZ(vec3(st,0.0,ct),phi)*r),0.01);
                    float shift = 1.0/(orbitalLorentz(length(hit))*(1.0-orbitalOmega(length(hit))*lambda));
                    float mu = clamp(sqrt(max(0.0,carter))*invR*shift,0.02,1.0);
                    vec4 disk = shadeDisk(hit,mu,footprint,shift/energy,look);
                    color += transmittance*disk.rgb*disk.a;
                    transmittance *= 1.0-disk.a;
                    if (transmittance < 0.01) break;
                }
            }
            if (y.w >= 1.0/photonOrbit && v.w > 0.0) break;
            if (y.w <= 0.0) {
                color += transmittance*sampleStars(rotateZ(normalize(y.xyz),twist),pixelAngle);
                break;
            }
        }
        vec3 previous = texture2D(previousFrame,gl_FragCoord.xy/resolution).rgb;
        gl_FragColor = vec4(mix(previous,encodeFrame(color),blendWeight),1.0);
    }
`;

// One step of the flare chain: a small box filter into a target half the size
// (or smaller) of its source. Lens scatter is linear, so nothing is thresholded.
export const bloomDownsampleShader = `
    precision highp float;
    ${frameCodec}
    ${splitLookup}

    uniform sampler2D source;
    uniform vec2 sourceTexel;
    uniform vec2 resolution;
    uniform bool encoded;

    vec3 tap(vec2 uv, float side) {
        vec3 color = texture2D(source, keepSide(uv, side, sourceTexel.x)).rgb;
        return encoded ? decodeFrame(color) : color;
    }

    void main() {
        vec2 uv = gl_FragCoord.xy / resolution;
        float side = step(0.5, uv.x);
        vec3 color = tap(uv, side) * 4.0;
        color += tap(uv + sourceTexel * vec2(-1.0, -1.0), side);
        color += tap(uv + sourceTexel * vec2(1.0, -1.0), side);
        color += tap(uv + sourceTexel * vec2(-1.0, 1.0), side);
        color += tap(uv + sourceTexel * vec2(1.0, 1.0), side);
        gl_FragColor = vec4(color / 8.0, 1.0);
    }
`;

export const displayFragmentShader = `
    precision highp float;
    ${frameCodec}
    ${splitLookup}

    uniform sampler2D frame;
    uniform sampler2D bloom0;
    uniform sampler2D bloom1;
    uniform sampler2D bloom2;
    uniform sampler2D bloom3;
    uniform sampler2D bloom4;
    uniform sampler2D bloom5;
    uniform sampler2D bloom6;
    uniform vec2 bloomTexel0;
    uniform vec2 bloomTexel1;
    uniform vec2 bloomTexel2;
    uniform vec2 bloomTexel3;
    uniform vec2 bloomTexel4;
    uniform vec2 bloomTexel5;
    uniform vec2 bloomTexel6;
    uniform float bloomStrength;
    uniform float realism;
    uniform vec2 resolution;
    uniform float frameAspect;
    uniform float grainSeed;

    float grainHash(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
    }

    // 3x3 tent filter so the low-resolution flare levels upsample smoothly.
    vec3 tent(sampler2D level, vec2 uv, vec2 texel, float side) {
        vec3 sum = vec3(0.0);
        sum += texture2D(level, keepSide(uv, side, texel.x)).rgb * 4.0;
        sum += texture2D(level, keepSide(uv + vec2(texel.x, 0.0), side, texel.x)).rgb * 2.0;
        sum += texture2D(level, keepSide(uv - vec2(texel.x, 0.0), side, texel.x)).rgb * 2.0;
        sum += texture2D(level, keepSide(uv + vec2(0.0, texel.y), side, texel.x)).rgb * 2.0;
        sum += texture2D(level, keepSide(uv - vec2(0.0, texel.y), side, texel.x)).rgb * 2.0;
        sum += texture2D(level, keepSide(uv + texel, side, texel.x)).rgb;
        sum += texture2D(level, keepSide(uv - texel, side, texel.x)).rgb;
        sum += texture2D(level, keepSide(uv + vec2(texel.x, -texel.y), side, texel.x)).rgb;
        sum += texture2D(level, keepSide(uv + vec2(-texel.x, texel.y), side, texel.x)).rgb;
        return sum / 16.0;
    }

    vec3 tonemap(vec3 color) {
        const float a = 2.51;
        const float b = 0.03;
        const float c = 2.43;
        const float d = 0.59;
        const float e = 0.14;
        color = clamp((color * (a * color + b)) / (color * (c * color + d) + e), 0.0, 1.0);
        return pow(color, vec3(1.0 / 2.2));
    }

    void main() {
        vec2 uv = gl_FragCoord.xy / resolution;
        float side = step(0.5, uv.x);
        vec3 color = decodeFrame(texture2D(frame, uv).rgb);
        if (bloomStrength > 0.0) {
            // Mostly a broad veiling flare, the soft glow of IMAX lenses, with a
            // little tight bloom. Adding it before the tone curve lets bright gas
            // roll off to white without losing its strands.
            vec3 glow = vec3(0.0);
            glow += tent(bloom0, uv, bloomTexel0, side) * 0.02;
            glow += tent(bloom1, uv, bloomTexel1, side) * 0.04;
            glow += tent(bloom2, uv, bloomTexel2, side) * 0.07;
            glow += tent(bloom3, uv, bloomTexel3, side) * 0.12;
            glow += tent(bloom4, uv, bloomTexel4, side) * 0.20;
            glow += tent(bloom5, uv, bloomTexel5, side) * 0.25;
            glow += tent(bloom6, uv, bloomTexel6, side) * 0.30;
            // The film's haze is a cool gray against the warm disk.
            float look = compareViews ? side : realism;
            vec3 haze = dot(glow, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.84, 1.0, 1.14);
            color += mix(mix(glow, haze, 0.9), glow, look) * bloomStrength * 0.7;
        }
        color = tonemap(color);

        // Cinema mode: letterbox bars, a soft vignette, and fine film grain.
        if (frameAspect > 0.0) {
            vec2 centered = gl_FragCoord.xy - 0.5 * resolution;
            float frameHeight = min(resolution.y, resolution.x / frameAspect);
            vec2 frameUv = centered / vec2(0.5 * resolution.x, 0.5 * frameHeight);
            color *= mix(0.72, 1.0, smoothstep(1.55, 0.35, length(frameUv * vec2(0.85, 1.0))));
            // Grain scales with brightness so empty space stays black.
            color += (grainHash(gl_FragCoord.xy + grainSeed) - 0.5) * 0.035 * (0.08 + color);
            if (abs(centered.y) > 0.5 * frameHeight) {
                color = vec3(0.0);
            }
        }
        gl_FragColor = vec4(clamp(color, 0.0, 1.0), 1.0);
    }
`;
