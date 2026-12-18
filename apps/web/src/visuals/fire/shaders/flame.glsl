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
    float roll=.24*sin(t*.92+seed)+.12*sin(2.1*y-t*.57);
    float plumeX=p.x-(roll+eddy*.41+gust*.23)*y;
    vec3 light=vec3(0.);
    float column=0.;
    for(int i=0;i<9;i++){
        vec4 port=ports[i];
        float id=float(i);
        float phase=t*(1.34+.076*id)+id*2.617+seed;
        float puff=noise(vec2(phase,id+7.));
        float h=(p.y-port.y)/(port.z*(.68+.72*puff));
        float root=smoothstep(-.075,.115,h);
        float cap=1.-smoothstep(.59,1.42,h);
        if(root*cap<.0005) continue;
        float sway=sin(phase-3.7*h+id)*(.026+.069*y);
        float x=plumeX-port.x*(1.-.24*y)-sway;
        float width=port.w*(1.18+.32*puff)*mix(1.,.28,smoothstep(.04,1.23,h));
        vec2 jet=flow*vec2(1.33,.75)+vec2(id*5.7,puff);
        float fold=noise(jet+swirl*1.35)-.5;
        float side=(x-(fold*.13+swirl*.24)*(.25+y))/width;
        float envelope=exp(-1.68*side*side)*root*cap;
        float fuelMix=clamp(.53+1.12*fold+.56*swirl+fine*.21,0.,1.);
        float shear=noise(jet*vec2(3.9,1.17)+vec2(2.8*fold,swirl));
        float air=.12+.88*smoothstep(.11,.86,fuelMix+.25*(shear-.5));
        float filament=exp(-2.8*abs(side+.38+2.2*fold+swirl))*air;
        float depth=envelope*(.14+.68*air+.67*filament)*(.70+.42*puff);
        float heat=smoothstep(.04,.96,depth+.19*shear-.16*h);
        vec3 edge=vec3(.39,.115,.049);
        vec3 source=mix(edge,emission(.61+.28*heat+.10*burn*heat),heat);
        source+=vec3(.47,.27,.11)*filament*heat;
        float foot=1.-smoothstep(.05,.24,h);
        source=mix(source,vec3(.12,.15,.32),foot*(.72+.23*shear));
        source=mix(source,vec3(.09,.36,1.),(fuel.x+.25*fuel.y)*(1.-smoothstep(.1,.56,y)));
        source=mix(source,max(source.r,source.b)*tint,fuel.z*.88);
        light+=source*depth;
        column+=depth;
    }
    float fade=smoothstep(.017,.095,burn)*(1.-smoothstep(1.05,1.29,y));
    float opacity=(1.-exp(-.90*column))*fade;
    color=vec4(light/max(column,.001)*(.96+.50*glow)*flicker*.25,1.)*opacity;
}
