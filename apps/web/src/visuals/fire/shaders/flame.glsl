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
// Root position, lift and spread of the gas escaping between split faces.
const vec4 ports[9]=vec4[9](
    vec4(-.79,-.077,.38,.16), vec4(-.62,-.037,.64,.19),
    vec4(-.36,-.065,.51,.22), vec4(-.24,.006,.98,.17),
    vec4(-.035,-.028,.77,.23), vec4(.14,.035,1.05,.20),
    vec4(.35,-.056,.42,.18), vec4(.49,-.043,.70,.19),
    vec4(.76,-.069,.38,.13));

void main() {
    vec2 p=(uv-origin)*screen/extent;
    if(burn<=.017 || abs(p.x)>1.24 || p.y<-.18 || p.y>1.3){color=vec4(0);return;}
    float y=max(p.y,0.), t=mod(time,1000.);
    vec2 adv=vec2(5.7*p.x+seed,3.2*p.y-t*2.45);
    float eddy=fbm(adv*.72)-.5;
    vec2 flow=adv+vec2(eddy*4.8,-eddy*2.1);
    float swirl=fbm(flow)-.5;
    if(full) swirl=.5*(swirl+fbm(flow+vec2(.014,.093))-.5);
    float fine=noise(flow*vec2(6.7,3.8)+swirl*5.)-.5;
    float plumeX=p.x-(eddy*.52+swirl*.48+fine*.068+gust*.23)*(.13+y);
    vec3 energy=vec3(0.);
    float opticalDepth=0.;
    for(int i=0;i<9;i++){
        vec4 port=ports[i];
        float id=float(i);
        float phase=t*(1.55+.10*id)+id*2.617+seed;
        float puff=noise(vec2(phase,id+7.));
        float height=port.z*(.52+.78*puff);
        float h=(p.y-port.y)/height;
        if(h<-.08 || h>1.72) continue;
        float sway=sin(phase*1.53-5.3*h+id)*(.023+.062*y);
        float x=plumeX-port.x*(1.-.18*y)-sway;
        float width=port.w*(.79+.36*puff)*max(.12,1.-.73*max(h,0.));
        float side=x/width;
        if(abs(side)>2.5) continue;
        vec2 jet=flow*vec2(1.94,.83)+vec2(id*5.7,puff);
        float mixGas=noise(jet+vec2(swirl*2.8,eddy));
        float turbulence=(mixGas-.48)*(.48+1.23*y)+fine*(.17+.59*y);
        float depth=1.-side*side-h*h+turbulence;
        float age=fract(phase*.48);
        float centre=.73+.74*age;
        float packet=exp(-side*side*2.-pow(abs(h-centre)/.12,2.))
                    *sin(age*3.14159)*smoothstep(.42,.85,puff);
        float path=sqrt(max(0.,depth+.12))*smoothstep(-.12,.42,depth)*smoothstep(-.04,.10,h)+packet*.68;
        // A folded reaction front surrounds a fuel-rich, less luminous centre.
        float front=side+(mixGas-.5)*2.7+swirl;
        float ridge=exp(-abs(front-(.30+.24*sin(phase-h*4.)))*3.9);
        float air=smoothstep(.22,.74,mixGas+.28*fine+.21*swirl);
        float filigree=noise(jet*vec2(4.5,1.1)+mixGas*2.5);
        float density=path*(.06+.57*air+.52*ridge+.36*filigree)*(.46+.62*puff);
        float root=smoothstep(.018,.23,h);
        float temp=.34+.29*air+.19*ridge+.12*filigree-.13*max(h,0.)+.06*burn;
        float core=smoothstep(.71,.99,burn)*exp(-9.*abs(h-.19))*ridge;
        vec3 radiance=emission(clamp(temp+.30*core,0.,1.));
        radiance.gb*=mix(vec2(.46,.22),vec2(1.13,1.05),smoothstep(.49,.85,temp)+core*.25);
        vec3 foot=mix(vec3(.16,.024,.009),vec3(.039,.071,.15),smoothstep(.38,.84,mixGas));
        radiance=mix(foot,radiance,root);
        radiance=mix(radiance,vec3(.09,.36,1.),(fuel.x+.25*fuel.y)*(1.-smoothstep(.1,.56,y)));
        radiance=mix(radiance,max(radiance.r,radiance.b)*tint,fuel.z*.88);
        energy+=density*radiance;
        opticalDepth+=density;
    }
    float alpha=(1.-exp(-1.85*opticalDepth))*smoothstep(.017,.095,burn);
    color=vec4(energy/max(opticalDepth,.001)*(.86+.43*glow)*flicker*.25,1.)*alpha;
}
