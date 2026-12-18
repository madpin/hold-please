#version 300 es
precision mediump float;
#ifdef PARTICLE_VERTEX

layout(location=0) in vec4 randoms;
layout(location=1) in vec4 birth;
uniform vec2 viewport, source;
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
    float lift = (.065+.075*randoms.y)*(.7+.6*burn);
    float drag = (1.-exp(-1.6*t))/1.6;
    if (spark) {
        return vec2((randoms.x-.5)*.24*drag+.016*gust*t,
                    (lift*2.7+.05)*t-.155*t*t);
    }
    vec2 phase = 6.28*randoms.zw;
    vec2 eddy = curl(phase+vec2(.7,1.8)*t)-curl(phase);
    return vec2((randoms.x-.5)*.10*drag+gust*.032*t,
                lift*(t-.55*drag)) + eddy*.021;
}

void main() {
    float t = burst ? localTime-birth.x : mod(localTime+birth.x,16.);
    if (reduced) t *= .38;
    float life = spark ? .48+.7*randoms.z : 1.7+2.7*randoms.z;
    vec2 corner = vec2((gl_VertexID & 1)*2-1, (gl_VertexID >> 1)*2-1);
    across = corner;
    if (t<0. || t>=life || activity<=.001) {
        gl_Position = vec4(2.,2.,0.,1.);
        heat=0.; opacity=0.; return;
    }
    float age=t/life;
    vec2 delta = trajectory(t);
    float scale=.58+.62*size;
    vec2 origin=vec2(birth.y*.245,-.009+.018*randoms.y);
    vec2 center=source+(origin+delta)*scale*min(viewport.x,viewport.y)/viewport;
    vec2 dir=normalize(trajectory(t+.008)-delta+vec2(0.,.00001));
    float pixelScale=clamp(min(viewport.x,viewport.y)/720.,.55,2.);
    float radius=(spark ? .65+.85*randoms.w : .75+1.6*pow(randoms.w,3.))*pixelScale;
    float trail=(spark && !reduced) ? (1.7+2.9*randoms.y)*(1.-age) : 0.;
    vec2 pixelOffset=vec2(-dir.y,dir.x)*radius*corner.x+dir*(radius+trail*pixelScale)*corner.y;
    gl_Position=vec4((center+pixelOffset/viewport)*2.-1.,0.,1.);
    heat=(1.-age)*(.55+.45*randoms.w);
    opacity=(spark ? .88 : .7)*birth.z*min(activity,1.)*
        smoothstep(0.,.045,t)*(1.-smoothstep(.55,1.,age));
}

#else

in vec2 across;
in float heat,opacity;
out vec4 color;
void main(){
    float d=dot(across,across);
    float coverage=(1.-smoothstep(.42,1.,d))*opacity;
    vec3 coal=mix(vec3(.21,.024,.004),vec3(2.0,.73,.11),heat*heat);
    color=vec4(coal*(.25*coverage),coverage);
}

#endif
