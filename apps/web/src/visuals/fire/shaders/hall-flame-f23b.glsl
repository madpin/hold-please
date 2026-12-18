#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec2 origin, screen, extent;
uniform vec3 fuel, tint, ramp[5];
uniform float time, seed, burn, gust, flicker, glow;
uniform bool full;

float hash(vec2 p) {
    vec3 n=fract((p.xyx+seed)*vec3(.1031,.11369,.13787));
    n+=dot(n,n.yzx+19.19);
    return fract((n.x+n.y)*n.z);
}
float noise(vec2 p) {
    vec2 i=floor(p),f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float turbulence(vec2 p) {
    return .57*noise(p)+.29*noise(mat2(1.7,-1.2,1.2,1.7)*p)+.14*noise(p*4.52+9.);
}
vec3 emission(float hot) {
    float k=clamp(hot,0.,.9999)*4.;
    int i=int(k);
    return mix(ramp[i],ramp[i+1],fract(k));
}
void main() {
    vec2 p=(uv-origin)*screen/extent;
    if(burn<=.017 || abs(p.x)>1.24 || p.y<-.17 || p.y>1.31){
        color=vec4(0.);
        return;
    }
    float t=mod(time,1000.);
    float y=max(0.,p.y);
    float roll=noise(vec2(t*.57,6.1))-.5;
    float shift=roll*.32*y-gust*.25*y;
    float billow=turbulence(vec2(p.x*4.3,y*3.1-t*1.84))-.5;
    float x0=p.x-shift+billow*(.17+.42*y);
    float breath=noise(vec2(t*.89,9.3));
    vec3 feeds=vec3(x0+.60-.23*y,x0-.025-.10*y,x0-.68+.28*y);
    vec3 radii=vec3(.188,.203,.162)*(1.24-.48*y);
    vec3 shape=exp(-1.22*(feeds/radii)*(feeds/radii));
    vec3 crowns=vec3(.55+.27*breath,.91+.26*noise(vec2(t*.43,17.)),
                     .51+.31*noise(vec2(t*.73,31.)));
    shape*=vec3(1.)-smoothstep(crowns*.58,crowns*1.16,vec3(y)+vec3(.26*billow));
    float flowMask=clamp(dot(shape,vec3(.78,1.14,.91)),0.,1.02);
    if(flowMask<.005){
        color=vec4(0.);
        return;
    }
    int slices=full?6:3;
    vec3 radiance=vec3(0.);
    float transmittance=1.;
    for(int i=0;i<6;i++) {
        if(i>=slices) break;
        float z=(float(i)+.5)/float(slices)*2.-1.;
        float x=p.x+(gust*.31-.12)*y+.10*z;
        vec2 flow=vec2(x*3.86+z*2.29,p.y*3.62-t*1.94);
        float rotation=turbulence(flow*.69+vec2(z*3.4,-t*.19))-.5;
        float xShift=x+.64*rotation*(.33+y);
        float pocket=turbulence(flow+vec2(1.86*rotation,.66*z));
        float fine=noise(flow*vec2(2.3,1.83)+vec2(pocket,rotation));
        float folds=noise(flow*vec2(4.58,2.51)+vec2(rotation*3.1,pocket-t*.42));
        float split=noise(vec2(5.3*xShift+z*2.3,1.57*y-t*.79));
        float ceiling=.67+.56*split+.42*rotation;
        float envelope=1.-length(vec2(xShift/(.94-.34*y),z*(.84+.49*y)));
        envelope+=(pocket-.52)*(.67+1.77*y)-.42*y;
        float curl=smoothstep(-.22,.47,envelope+.38*(fine-.48)+.28*(folds-.47));
        float roots=smoothstep(-.14,.095,p.y+.13*(split-.36));
        float tip=1.-smoothstep(.57,1.16,y/max(.28,ceiling));
        float soot=smoothstep(.47,.81,pocket+.16*fine);
        float filament=smoothstep(.40,.79,folds+.30*(fine-.38));
        float density=curl*roots*tip*(.27+.42*soot+.31*filament)*flowMask;
        float heat=clamp(.38+.31*envelope+.51*pocket-.25*y,.05,.94);
        vec3 flame=emission(heat);
        flame+=vec3(.96,.41,.091)*smoothstep(.66,.93,heat)*filament;
        flame=mix(flame,vec3(.21,.32,.61),(fuel.x+.13)*(1.-smoothstep(.02,.23,y)));
        flame=mix(flame,max(flame.r,flame.b)*tint,fuel.z*.88);
        float stepOpacity=density*1.67/float(slices);
        radiance+=transmittance*stepOpacity*flame;
        transmittance*=1.-stepOpacity*.76;
    }
    float fade=smoothstep(.017,.19,burn)*(1.-smoothstep(1.08,1.28,y));
    color=vec4(radiance*(.86+.44*glow)*flicker*.25,(1.-transmittance)*.88)*fade;
}
