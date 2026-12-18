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
    if(burn<=.017 || abs(p.x)>1.24 || p.y<-.18 || p.y>1.27){color=vec4(0);return;}
    float y=max(p.y,0.);
    float t=mod(time,1000.);
    vec2 adv=vec2(p.x*3.1+seed,p.y*3.65-t*1.52);
    float eddy=fbm(adv*.72)-.49;
    float curl=full ? fbm(adv*.91+vec2(4.8*eddy,-2.5*eddy)+17.)-.49 : eddy;
    vec2 warped=adv+vec2(2.8*eddy+1.6*curl,-2.1*curl);
    float lean=(eddy*.83+curl*.54)*(.12+y)+gust*y*.26;
    float steps=full ? 12. : 4.;
    vec4 volume=vec4(0.);
    for(int i=0;i<12;i++){
        if(float(i)>=steps) break;
        float z=(float(i)+.5)*2./steps-1.;
        vec2 flow=warped+vec2(z*1.35,z*.27);
        float whorl=noise(flow*vec2(2.4,.84));
        float striation=noise(flow*vec2(6.6,2.1)+whorl*2.);
        float x=p.x-lean-(whorl-.5)*(.16+.48*y);
        float gas=0.;
        for(int j=0;j<6;j++){
            vec4 source=sources[j];
            float h=(p.y-source.y)/source.z;
            float radius=source.w*max(.13,1.-.72*max(h,0.));
            float side=(x-source.x*(1.-.12*y))/radius;
            float depth=z+sin(float(j)*2.84)*.37;
            float shell=1.-side*side-depth*depth*3.-h*h
                       +(whorl-.5)*(1.+2.8*y)+(striation-.5)*(.45+.8*y);
            gas=max(gas,smoothstep(-.17,.77,shell)*smoothstep(-.10,.09,h));
        }
        float folds=noise(flow*vec2(4.1,.94)+vec2(whorl*3.1,striation*.38));
        float hot=clamp(.13+.40*gas+.29*whorl+.26*folds+.10*burn-.22*y,0.,1.);
        float entrained=smoothstep(.29,.72,noise(adv*vec2(2.6,.85)+vec2(whorl*2.+z*.32,eddy)));
        float alpha=1.-exp(-gas*(.2+.80*folds)*(.24+1.1*entrained)*4.7/steps);
        vec3 radiance=emission(hot)*flicker*(.81+.42*glow);
        radiance.gb*=mix(vec2(.20,.10),vec2(.81,.75),smoothstep(.62,1.,hot));
        radiance=mix(radiance,vec3(.07,.34,.96),(fuel.x+.25*fuel.y)*(1.-smoothstep(.1,.56,y)));
        radiance=mix(radiance,max(radiance.r,radiance.b)*tint,fuel.z*.88);
        volume=vec4(radiance*.25,1.)*alpha+volume*(1.-alpha);
    }
    color=volume*smoothstep(.017,.095,burn)*(1.-smoothstep(1.05,1.26,y));
}
