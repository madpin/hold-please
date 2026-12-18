#version 300 es
// Translucent illuminated soot rolling away from the bed.
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec2 origin, screen, extent;
uniform float time, seed, amount, gust, burn;
uniform bool full;
float hash(vec2 p){
    vec3 a=fract(p.xyx*vec3(.1031,.11369,.13787));
    a+=dot(a,a.yzx+19.19);
    return fract((a.x+a.y)*a.z);
}
float noise(vec2 p){
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float fbm(vec2 p){
    float n=0.,a=.54;
    for(int i=0;i<3;i++){n+=a*noise(p);p=mat2(1.78,1.06,-1.06,1.78)*p+13.;a*=.5;}
    return n;
}
void main(){
    vec2 p=(uv-origin)*screen/extent;
    if(p.y<.13||p.y>2.65||abs(p.x)>1.65||amount<.001){color=vec4(0);return;}
    float t=mod(time,1000.);
    vec2 adv=vec2(p.x*2.3+seed,p.y*2.4-t*.66);
    float n=fbm(adv);
    float centre=.12*sin(p.y*3.1-t*.58)+.21*p.y*(gust+.25);
    float spread=.31+.23*p.y;
    float x=(p.x-centre+(n-.47)*.57)/spread;
    float density=exp(-x*x*1.7)*smoothstep(.37,.69,n);
    if(full){
        float wisps=fbm(adv*1.55+vec2(2.8*n,-n)+21.);
        density=.65*density+.43*exp(-1.7*(x+.48)*(x+.48))*smoothstep(.44,.67,wisps);
    }
    float alpha=.22*amount*density*smoothstep(.13,.62,p.y)*(1.-smoothstep(1.15,2.65,p.y))
                *(1.-smoothstep(1.36,1.65,abs(p.x)));
    vec3 lit=mix(vec3(.077,.085,.095),vec3(.56,.235,.092),exp(-1.75*p.y)*(.43+.57*burn));
    color=vec4(.25*lit*alpha,alpha);
}
