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
    vec2 adv=vec2(2.7*p.x+seed,2.6*p.y-t*.63);
    float billow=fbm(adv);
    float drift=.19*p.y+gust*p.y*.24+.18*sin(3.2*p.y-t*.57);
    float centre=-.02+drift+.70*(billow-.47);
    float spread=.14+.20*p.y;
    float x=(p.x-centre)/spread;
    float density=exp(-x*x)*smoothstep(.24,.63,billow);
    if(full){
        float folds=fbm(adv*1.72+vec2(billow*2.7,-billow)+21.);
        // At grazing angles a folded sheet of soot catches more of the firelight.
        float rim=x+.52*sin(5.5*p.y-.61*t)+1.55*(folds-.47);
        density=density*(.52+.48*folds)+.51*exp(-4.9*rim*rim)*smoothstep(.31,.63,folds);
    }
    float mask=smoothstep(.15,.55,p.y)*(1.-smoothstep(.85,1.55,p.y))*
               (1.-smoothstep(1.35,1.63,abs(p.x)));
    float alpha=(1.-exp(-.81*amount*density))*mask*(1.-.24*smoothstep(.72,1.58,p.y));
    float light=exp(-.98*p.y)*(.53+.47*burn);
    vec3 scatter=vec3(.07,.073,.079)+vec3(.43,.17,.052)*light*exp(-1.6*p.y);
    float dither=(hash(gl_FragCoord.xy)-.5)/255.;
    color=vec4(max(vec3(0.),.25*scatter*alpha+dither),alpha);
}
