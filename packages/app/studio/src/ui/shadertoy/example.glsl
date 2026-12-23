/*
 * Night Sea - shows what openDAW sends to a shader
 *
 * iChannel0       - row 0: spectrum (rays around the moon, swell of the sea), row 1: waveform (outline of the moon)
 * iPeaks          - vec4(leftPeak, rightPeak, leftRMS, rightRMS) (RMS: light from the left and right, glow of the moon)
 * iBeat           - position in quarter notes (pulse, and the satellite circles the moon once every four beats)
 * midiNote(pitch) - velocity or 0.0 if off (lights on the horizon, low notes left, high notes right)
 * midiCC(cc)      - controller value (the modulation wheel turns the blue into violet)
 *
 * For notes and controllers, add a MIDI Output device to a track and select Shadertoy.
 *
 * Sea and stars are based on a shader by int_45h: https://www.shadertoy.com/view/XdGfRR
 * The stars in there are based on xaot88's starfield: https://www.shadertoy.com/view/Md2SR3
 */
#define PI 3.14159265359
#define STAR_THRESHOLD 0.99
#define MIN_DIST 0.04
#define MAX_DIST 40.0
#define MAX_DRAWS 40
#define HORIZON 0.5
#define MOON_RADIUS 0.15
#define NUM_RAYS 40.0
#define LOWEST_KEY 21
#define NUM_KEYS 88

const vec3 BLUE = vec3(0.16, 0.46, 1.0);
const vec3 VIOLET = vec3(0.56, 0.26, 1.0);
const vec3 WARM = vec3(1.0, 0.66, 0.32);

// Set once per pixel in mainImage
float playing; // 0.0 in silence, 1.0 with sound
float pulse;   // 1.0 on the beat, then decays
float swell;   // energy of the low frequencies
vec3 tint;

// Reads iChannel0 with interpolation, row 0: spectrum, row 1: waveform
float audio(float x, int row) {
    float position = clamp(x, 0.0, 1.0) * (iChannelResolution[0].x - 1.0);
    int index = int(position);
    int next = min(index + 1, int(iChannelResolution[0].x) - 1);
    return mix(texelFetch(iChannel0, ivec2(index, row), 0).r, texelFetch(iChannel0, ivec2(next, row), 0).r, fract(position));
}

float hash12(vec2 p) {
    uvec2 q = uvec2(ivec2(p)) * uvec2(1597334673U, 3812015801U);
    uint n = (q.x ^ q.y) * 1597334673U;
    return float(n) * 2.328306437080797e-10;
}

float value2d(vec2 p) {
    vec2 pg = floor(p), pc = p - pg, k = vec2(0.0, 1.0);
    pc *= pc * pc * (3.0 - 2.0 * pc);
    return mix(
        mix(hash12(pg + k.xx), hash12(pg + k.yx), pc.x),
        mix(hash12(pg + k.xy), hash12(pg + k.yy), pc.x),
        pc.y);
}

float starSeed(vec2 p) {
    float s = smoothstep(STAR_THRESHOLD, 1.0, hash12(p));
    return s >= STAR_THRESHOLD ? pow((s - STAR_THRESHOLD) / (1.0 - STAR_THRESHOLD), 10.0) : s;
}

float stars(vec2 p, float a, float t) {
    vec2 pg = floor(p), pc = p - pg, k = vec2(0.0, 1.0);
    pc *= pc * pc * (3.0 - 2.0 * pc);
    float s = mix(
        mix(starSeed(pg + k.xx), starSeed(pg + k.yx), pc.x),
        mix(starSeed(pg + k.xy), starSeed(pg + k.yy), pc.x),
        pc.y);
    return smoothstep(a, a + t, s) * pow(value2d(p * 0.1 + iTime) * 0.5 + 0.5, 8.3);
}

float dust(vec2 uv) {
    vec2 p = uv * 2000.0 * vec2(iResolution.x / iResolution.y, 1.0);
    return pow(0.64 + 0.46 * cos(uv.x * 2.0 * PI), 1.7) * (
        stars(0.10 * p + iTime * vec2(20.0, -10.1), 0.11, 0.71) * 4.0 +
        stars(0.20 * p + iTime * vec2(30.0, -10.1), 0.10, 0.31) * 5.0 +
        stars(0.32 * p + iTime * vec2(40.0, -10.1), 0.10, 0.91) * 2.0);
}

float sea(vec3 p) {
    p *= 2.0;
    float wave = 8.2 * sin(0.05 * p.x + iTime * 0.25)
        + 0.08 * p.z * (1.0 + 2.5 * swell) * sin(p.x * 0.11 + iTime) * sin(p.z * 0.2 + iTime)
        * value2d(vec2(0.03, 0.4) * p.xz + vec2(iTime * 0.5, 0.0));
    return abs(dot(p, normalize(vec3(0.0, 1.0, 0.05))) + 2.5 + wave * 0.5);
}

// Returns the light of the water (x) and how close the ray came to it (y)
vec2 raymarch(vec3 direction, float jitter) {
    float t = jitter * 2.0;
    float light = 0.0;
    float closest = MAX_DIST;
    int draws = 0;
    for (int i = 0; i < 100; i++) {
        vec3 p = direction * t;
        float d = sea(p);
        closest = t > 10.0 ? min(closest, d) : MAX_DIST;
        if (t >= MAX_DIST) break;
        if (d < MIN_DIST) {
            if (draws++ > MAX_DRAWS) break;
            light += 0.015 * smoothstep(0.0, 0.3, p.z * 0.009);
            t += 0.05;
        } else {
            t += d * 0.8;
        }
    }
    return vec2(light, max(1.0 - closest / 3.0, 0.0));
}

vec3 moon(vec2 p) {
    float dist = length(p);
    float angle = abs(atan(p.x, p.y)) / PI; // 0.0 at the top, 1.0 at the bottom, mirrored
    float radius = MOON_RADIUS + 0.012 * pulse;
    // Waveform
    float wave = (audio(angle * 0.5, 1) * 2.0 - 1.0) * playing;
    float outline = abs(dist - radius - wave * 0.035);
    vec3 col = mix(tint, vec3(1.0), 0.6) * (1.0 - smoothstep(0.001, 0.004, outline) + 0.0025 / (outline + 0.006));
    // RMS
    float level = max(iPeaks.z, iPeaks.w);
    col += tint * (1.0 - smoothstep(0.0, radius, dist)) * (0.15 + level * 1.5 + pulse * 0.2);
    // Spectrum
    float ray = angle * NUM_RAYS;
    float spectrum = audio((floor(ray) + 0.5) / NUM_RAYS, 0);
    float height = (dist - radius - 0.04) / 0.1;
    float shape = step(0.0, height)
        * (1.0 - smoothstep(0.28, 0.42, abs(fract(ray) - 0.5)))
        * (1.0 - smoothstep(spectrum - 0.08, spectrum, height));
    float tip = clamp(height, 0.0, 1.0);
    col += mix(tint, vec3(0.5, 1.0, 1.0), tip) * shape * mix(0.75, 0.25, tip);
    // Beat
    float turn = iBeat * 0.5 * PI;
    float satellite = length(p - vec2(sin(turn), cos(turn)) * (radius + 0.024));
    col += WARM * (1.0 - smoothstep(0.005, 0.008, satellite) + 0.003 * (1.0 + pulse) / (satellite + 0.004));
    return col;
}

vec3 notes(vec2 uv) {
    float height = uv.y - HORIZON;
    float depth = 1.0 / (0.06 + abs(height)); // ripples get smaller towards the horizon
    float ripple = height < 0.0 ? sin(depth * 9.0 + iTime * 3.0) : 0.0;
    float lane = uv.x * float(NUM_KEYS) + ripple * 0.35 * sin(depth * 4.0 - iTime * 2.0);
    float light = 0.0;
    for (int i = -3; i <= 3; i++) {
        int key = int(floor(lane)) + i;
        if (key < 0 || key >= NUM_KEYS) continue;
        float offset = lane - float(key) - 0.5;
        light += midiNote(LOWEST_KEY + key) * (exp(-offset * offset * 4.0) + 0.3 * exp(-offset * offset * 0.5));
    }
    return WARM * light * (0.7 + 0.3 * ripple) * exp(-abs(height) * (height > 0.0 ? 14.0 : 7.0));
}

float dither(vec2 p) {
    return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))) + float(iFrame % 64) * 0.61803398875);
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec2 uv = fragCoord / iResolution.xy;
    vec2 p = (fragCoord - 0.5 * iResolution.xy) / iResolution.y;
    playing = smoothstep(0.0, 0.02, max(iPeaks.x, iPeaks.y));
    pulse = exp(-fract(iBeat) * 4.0) * playing;
    swell = (audio(0.1, 0) + audio(0.2, 0) + audio(0.3, 0)) / 3.0;
    tint = mix(BLUE, VIOLET, midiCC(1));
    float noise = dither(fragCoord);
    vec2 water = raymarch(vec3(p, 1.0), noise);
    // Night sky, brighter towards the bottom left
    vec3 col = tint * mix(mix(0.34, 0.24, uv.x), mix(0.10, 0.16, uv.x), uv.y);
    // Stereo RMS, the square root evens out the jumps
    vec2 sides = sqrt(iPeaks.zw) * vec2(exp(-uv.x * 6.0), exp((uv.x - 1.0) * 6.0));
    col += tint * (sides.x + sides.y) * 0.25;
    // Sea and stars
    col = mix(col, mix(tint, vec3(1.0), 0.65), clamp(water.x * (1.0 + pulse * 0.6), 0.0, 1.0));
    col += mix(tint, vec3(1.0), 0.5) * dust(uv) * water.y * 0.3;
    col += moon(p) + notes(uv);
    fragColor = vec4(col + (noise - 0.5) / 255.0, 1.0);
}