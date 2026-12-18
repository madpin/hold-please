#version 300 es
// Turbulent gas volumes rising through the burning wood.
precision highp float;
in vec2 uv;
out vec4 color;

uniform vec2 origin, screen, extent;
uniform vec3 fuel, tint;
uniform float time, seed, burn, gust, flicker, glow;
uniform bool full;
uniform vec3 ramp[5];

float hash(vec2 p) {
    vec3 n = fract(p.xyx * vec3(.1031,.1030,.0973));
    n += dot(n, n.yzx+33.33);
    return fract((n.x+n.y)*n.z);
}
float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float fbm(vec2 p) {
    float n=0., a=.53;
    for(int i=0;i<5;i++){
        n += a*noise(p);
        if(!full && i==2) break;
        p=mat2(1.69,1.19,-1.19,1.69)*p+vec2(8.7,17.1);
        a*=.49;
    }
    return n;
}
vec3 emission(float t) {
    float q=clamp(t,0.,.99999)*4.;
    int i=int(q);
    return mix(ramp[i],ramp[i+1],fract(q));
}
// x, root elevation, plume reach and radius in bed space.
const vec4 sources[6]=vec4[6](
    vec4(-.77,-.064,.37,.14), vec4(-.49,-.040,.76,.235),
    vec4(-.22,.012,.42,.18), vec4(.015,-.055,1.04,.279),
    vec4(.43,-.04,.63,.196), vec4(.72,-.071,.39,.16));

void main() {
    vec2 p=(uv-origin)*screen/extent;
    if(abs(p.x)>1.24 || p.y<-.18 || p.y>1.27){color=vec4(0);return;}
    float y=max(p.y,0.);
    float t=mod(time,1000.);
    vec2 adv=vec2(p.x*3.1+seed,p.y*3.65-t*1.52);
    float eddy=fbm(adv*.72)-.49;
    float curl=full ? fbm(adv*.91+vec2(4.8*eddy,-2.5*eddy)+17.)-.49 : eddy;
    vec2 warped=adv+vec2(2.8*eddy+1.6*curl,-2.1*curl);
    float lean=(eddy*.83+curl*.54)*(.12+y)+gust*y*.26;
    float border=(1.-smoothstep(1.05,1.24,abs(p.x)))*(1.-smoothstep(1.08,1.27,p.y));
    // Ambient air entrained between adjacent jets opens windows through the plume.
    float air=noise(vec2((p.x-lean)*7.4+3.1*curl+seed,y*2.7-t*.92));
    float oxidizer=smoothstep(.22,.74,air+.20*eddy);
    float core=exp(-8.*(p.x-lean+.035)*(p.x-lean+.035))*(1.-smoothstep(.42,.98,y));
    vec4 volume=vec4(0.);
    // The rear and near gas occupy different eddies along the line of sight.
    for(int z=0;z<3;z++){
        if(!full && z==2) break;
        float depth=float(z);
        vec2 flow=warped+vec2(depth*7.61,depth*2.39);
        float mixGas=fbm(flow*vec2(1.82,.83));
        float soot=noise(flow*vec2(5.4,2.1)+mixGas*4.);
        float distort=(mixGas-.48)*(.11+.26*y);
        float x=p.x-lean-distort-.045*(depth-1.);
        float thickness=0.;
        for(int i=0;i<6;i++){
            vec4 source=sources[i];
            if(abs(x-source.x)>.59) continue;
            float height=(p.y-source.y+(depth-1.)*.032)/source.z;
            float h=clamp(height,0.,1.16);
            float taper=max(.16,1.-h*.73);
            float side=(x-source.x*(1.-.20*h))/ (source.w*taper);
            float root=smoothstep(-.075,.135,height+(mixGas-.50)*.29+(soot-.5)*.032);
            float gas=1.-side*side-h*h*.89;
            float turbulent=(mixGas-.49)*(1.5+2.9*h)+(soot-.5)*(.12+.46*h)+curl*.53;
            float plume=smoothstep(-.15,.55,gas+turbulent);
            float port=smoothstep(-.18,.68,1.-1.8*abs(side)-h);
            plume=mix(plume,port,fuel.x*.72);
            float end=1.-smoothstep(.76,1.22,height+(0.49-mixGas)*.41);
            thickness=max(thickness,plume*root*end);
        }
        // Hot pockets give way to a fine, cooler oxidation layer at the edge.
        float filaments=noise(flow*vec2(4.4,1.15)+vec2(2.4*mixGas+curl,eddy));
        float chemical=smoothstep(.34,.70,mixGas+.13*(soot-.5)+.29*(filaments-.5));
        float opacity=(1.-exp(-thickness*(.11+1.48*chemical)))*border;
        opacity*=mix(.12,1.,oxidizer)*(.55+.45*core);
        float temperature=.09+.11*sqrt(thickness)+.36*chemical+.14*core+.06*oxidizer+.07*burn
                         +.05*(1.-min(y,1.))+.16*smoothstep(.69,.98,burn)*chemical;
        vec3 radiance=emission(temperature)*(.48+.25*chemical+.17*core)*flicker*(.72+.38*glow);
        // Redder, lower-density products cool around pockets of incandescent soot.
        float incandescence=smoothstep(.22,.88,chemical)*(.40+.60*core);
        radiance.gb*=mix(vec2(.30,.20),vec2(1.),incandescence);
        float blue=(fuel.x+.25*fuel.y)*(1.-smoothstep(.10,.56,y));
        radiance=mix(radiance,vec3(.07,.34,.96)*(.58+.42*chemical),blue);
        radiance=mix(radiance,max(radiance.r,radiance.b)*tint,fuel.z*.88);
        vec4 slab=vec4(radiance*.25,1.)*opacity;
        volume=slab+volume*(1.-opacity);
    }
    color=volume;
}
