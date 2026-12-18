#version 300 es
// Turbulent luminous sheets rising from separate pockets in the fuel bed.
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
// x, ignition height, tongue reach, root radius; lengths are relative to the bed.
const vec4 sources[8]=vec4[8](
    vec4(-.78,-.079,.36,.125),vec4(-.49,-.051,.65,.170),
    vec4(-.34,.053,.48,.128),vec4(-.04,-.030,.97,.205),
    vec4(.13,.006,.71,.146),vec4(.32,-.065,.45,.154),
    vec4(.59,.032,.66,.146),vec4(.79,-.062,.33,.111));
void main() {
    vec2 p=(uv-origin)*screen/extent;
    if(abs(p.x)>1.24 || p.y<-.17 || p.y>1.24){color=vec4(0);return;}
    float y=max(p.y,0.);
    float t=mod(time,1000.);
    vec2 adv=vec2(p.x*3.1+seed, p.y*3.8-t*1.72);
    float broad=fbm(adv*.72);
    float turn=full ? fbm(adv*.96+vec2(broad*2.9,-broad*1.7)+17.) : broad;
    float fold=fbm(adv*vec2(2.35,1.13)+vec2(turn*4.8,1.1*broad));
    float lean=(broad-.47)*(.13+.60*y)+(turn-.47)*(.11+.31*y)
                + gust*y*.26;
    float x=p.x-lean;
    float fibre=fbm(vec2(p.x*11.+turn*3.1,p.y*3.9-t*1.53)+seed+39.);
    float skin=0., hot=0.;
    for(int i=0;i<8;i++){
        vec4 s=sources[i];
        if(abs(x-s.x)>.48) continue;
        float reach=s.z*(.87+.22*broad+.10*sin(.9*t+float(i)*4.3+seed));
        float h=(p.y-s.y)/reach;
        float bend=.104*sin(6.8*h+float(i)*2.8+1.32*t)*smoothstep(-.1,.60,h);
        float radius=s.w*(1.-.78*clamp(h,0.,1.));
        float side=(x-s.x-bend)/radius;
        float base=smoothstep(-.10,.17,h+(fibre-.48)*.24);
        float d=1.-side*side-pow(max(h,0.),1.6)+
                (fold-.49)*1.48+(turn-.49)*.45;
        float tip=1.-smoothstep(.72,1.21,h+.37*(.49-fold));
        float gasShape=1.-abs((p.x-s.x-bend*.38)/(s.w*.63))-.85*h;
        d=mix(d,gasShape,fuel.x*.81);
        float envelope=base*tip;
        // A thin sheet radiates more along a fold where the view grazes it.
        float pleat=side+.56*sin(6.9*h+float(i)*2.7+t*.71)+(fold-.49)*2.2;
        float rim=exp(-4.3*abs(pleat-.13));
        float thickness=smoothstep(-.50,.62,d);
        float volume=.14+.67*rim+.39*smoothstep(.35,.68,fibre);
        skin+=envelope*thickness*volume;
        hot+=envelope*thickness*(.19+.83*rim+.50*smoothstep(.33,.69,fold));
    }
    float border=(1.-smoothstep(1.04,1.24,abs(p.x)))*(1.-smoothstep(1.09,1.24,p.y));
    skin*=border;
    hot*=border;
    float alpha=1.-exp(-1.68*skin);
    float temp=clamp(.13+.45*hot+.19*fibre-.065*y+.13*burn,0.,.80+.20*burn);
    vec3 radiance=emission(temp)*(.66+.38*hot)*flicker*(.72+.38*glow);
    float blue=(fuel.x+.25*fuel.y)*(1.-smoothstep(.10,.56,y));
    radiance=mix(radiance,vec3(.07,.34,.96)*(.58+.42*hot),blue);
    radiance=mix(radiance, max(radiance.r,radiance.b)*tint,fuel.z*.88);
    color=vec4(min(radiance,vec3(3.9))*.25*alpha,alpha);
}
