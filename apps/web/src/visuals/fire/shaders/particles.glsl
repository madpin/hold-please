#version 300 es
// Instanced ember and spark sprites.
precision mediump float;
#ifdef PARTICLE_VERTEX

layout(location=0) in vec2 corner;
layout(location=1) in vec4 randoms;
layout(location=2) in vec4 birth;
uniform vec2 viewport, source;
uniform float projection;
uniform float localTime, burn, size, gust, activity;
uniform bool spark, reduced, burst;
out vec2 across;
out float heat, opacity;

// Curl of a two-mode stream function along a rising column.
vec2 curl(vec2 p) {
    return vec2(cos(p.y)*sin(p.x)+.39*cos(1.3*p.y+p.x),
                -cos(p.x)*sin(p.y)-.3*cos(1.3*p.y+p.x));
}

vec2 trajectory(float t) {
    float lift = (.078+.15*randoms.y*randoms.y)*(.7+.6*burn);
    float drag = (1.-exp(-1.6*t))/1.6;
    if (spark) {
        return vec2((randoms.x-.46)*(.25+.49*randoms.z)*drag+.016*gust*t,
                    (lift*2.7+.05)*t-.18*t*t);
    }
    vec2 phase = 6.28*randoms.zw;
    vec2 eddy = curl(phase+vec2(.7,1.8)*t)-curl(phase);
    return vec2((randoms.x-.46)*.23*drag+(.016+gust*.032)*t,
                lift*(t-.55*drag)) + eddy*.021;
}

void main() {
    // Reduced motion ages at .38x, so the ambient cycle must outlast the longest life (4.65) and divide the 16s clock wrap.
    float t = burst ? localTime-birth.x : mod(localTime+birth.x,reduced ? 16. : 8.);
    if (reduced) t *= .38;
    float life = spark ? .39+.99*randoms.z : 1.25+3.4*randoms.z;
    across = corner;
    if (t<0. || t>=life || activity<=.001) {
        gl_Position = vec4(2.,2.,0.,1.);
        heat=0.; opacity=0.; return;
    }
    float age=t/life;
    vec2 delta = trajectory(t);
    float scale=.58+.62*size;
    vec2 origin=vec2(birth.y*.31,-.009+.018*randoms.y);
    vec2 center=source+(origin+delta)*scale*projection*.74*min(viewport.x,viewport.y)/viewport;
    vec2 dir=normalize(trajectory(t+.008)-delta+vec2(0.,.00001));
    float pixelScale=clamp(min(viewport.x,viewport.y)/720.,.55,2.);
    float radius=(spark ? .92+1.25*pow(randoms.w,4.) : 1.05+3.4*pow(randoms.w,5.))*pixelScale;
    radius*=mix(1.,3.7,smoothstep(1.4,2.7,projection)*smoothstep(.76,.98,randoms.w));
    float trail=(spark && !reduced) ? (2.3+12.*randoms.y*randoms.y)*(1.-age) : 0.;
    radius*=1.62;
    vec2 pixelOffset=vec2(-dir.y,dir.x)*radius*corner.x+dir*(radius+trail*pixelScale)*corner.y;
    gl_Position=vec4((center+pixelOffset/viewport)*2.-1.,0.,1.);
    heat=clamp((1.13-.83*age-.38*max(delta.y,0.))*(.84+.24*randoms.w),0.,1.);
    float ignition=burst ? min(1.,sqrt(activity)*1.6) : smoothstep(0.,.16,min(.86,2.1*sqrt(activity))-birth.w);
    float gustFront=.5+.5*sin(6.283*(localTime-t)/2.+4.*birth.y);
    opacity=ignition*(burst ? 1. : .66+.34*gustFront)*(.60+.40*birth.z)*
        smoothstep(0.,.045,t)*(1.-smoothstep(.63,1.,age));
}

#else

in vec2 across;
in float heat,opacity;
out vec4 color;
void main(){
    float d=dot(across,across);
    float glow=exp(-3.9*d)*(1.-smoothstep(.62,1.,d));
    vec2 coreAxis=across-vec2(0.,.17);
    float core=exp(-dot(coreAxis*vec2(3.2,2.1),coreAxis*vec2(3.2,2.1)))*(1.-smoothstep(.62,1.,d));
    float coverage=opacity*(.75*core+.25*glow);
    vec3 coal=mix(vec3(.29,.027,.009),vec3(3.65,1.56,.31),heat*heat);
    vec3 emission=coal*.25*coverage+opacity*.16*glow*vec3(.69,.14,.014)*heat;
    color=vec4(emission,coverage);
}

#endif
