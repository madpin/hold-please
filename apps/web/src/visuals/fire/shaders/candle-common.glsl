#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec4 view, fire, motion, fuel, detail;
uniform float seed, reduced;

float hash(vec2 p) {
    vec3 a = fract((p.xyx + seed * .037) * vec3(.1031,.11369,.13787));
    a += dot(a,a.yzx + 19.19);
    return fract((a.x+a.y)*a.z);
}
float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float cloud(vec2 p) {
    float a=.56*noise(p)+.28*noise(mat2(1.65,-1.34,1.34,1.65)*p);
    return a+.16*noise(p*4.27+7.);
}
float sq(float x) { return x*x; }
float fall(vec2 p) { return 1./(1.+dot(p,p)); }
float box(vec2 p,vec2 size) {
    vec2 d=abs(p)-size;
    return length(max(d,0.))+min(max(d.x,d.y),0.);
}
float oval(vec2 p,vec2 axes) { return (length(p/axes)-1.)*min(axes.x,axes.y); }
float segment(vec2 p,vec2 a,vec2 b) {
    vec2 d=b-a;
    return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));
}
float cover(float d,float softness) { return 1.-smoothstep(-softness,softness,d); }
float edge(float d,float sharpness) { return exp(-abs(d)*sharpness); }
float grit(vec2 p) {
    return .49*noise(p*61.)+.33*noise(p*149.+27.)+.18*hash(floor(p*406.));
}
vec2 scenePoint() { return (uv-view.zw)*view.xy/fire.w; }
vec3 warm(vec2 delta,float depth) {
    float k=1./(1.+dot(delta,delta)+depth*depth);
    return fire.y*k*mix(vec3(1.,.36,.135),vec3(1.,.62,.31),k);
}
vec3 metal(vec2 p,float d,float illumination) {
    float pits=grit(p);
    return vec3(.048,.051,.056)*(.56+.8*pits)+
        vec3(.71,.32,.11)*illumination*(.055+.48*edge(d+.002,205.))*(.62+.49*pits);
}
vec3 timber(vec2 p) {
    float grain=noise(vec2(p.x*7.,p.y*310.)+3.*noise(p*vec2(3.,35.)));
    float ribbons=sin(p.y*196.+8.*noise(p*vec2(2.4,29.))+
        4.*noise(p*vec2(3.,73.)));
    return vec3(.42,.25,.13)*(.52+.28*grain+.14*ribbons+.32*grit(p));
}
vec3 temperature(float hot) {
    return mix(vec3(1.28,.115,.014),vec3(3.6,1.75,.49),smoothstep(.04,.77,hot))+
           vec3(.65,1.1,1.58)*smoothstep(.58,1.,hot);
}
vec3 turbulentFlame(vec2 q,float t,float breadth) {
    if(q.y<-.05 || q.y>1.22 || abs(q.x)>2.35) return vec3(0.);
    float y=clamp(q.y,0.,1.);
    float warp=noise(vec2(q.x*1.15-t*1.1,y*3.1-t*3.7));
    vec2 flow=vec2(q.x*2.7+.3*t,y*4.1-t*4.2);
    float eddies=cloud(flow+vec2(1.6*warp,0.));
    float stem=q.x+(warp-.46)*2.12*y;
    float envelope=1.03-1.08*y-abs(stem)*(.64+.25*y);
    float density=envelope+(eddies-.49)*(.42+1.23*y);
    float alpha=smoothstep(-.17,.23,density)*smoothstep(-.045,.055,q.y)*
        (1.-smoothstep(.79,1.19,q.y));
    float hot=clamp(density*.8+.55*(1.-y)*eddies,0.,1.);
    vec3 radiance=temperature(hot);
    radiance=mix(radiance,vec3(.25,.49,1.45),breadth*(1.-smoothstep(.0,.17,y))*.73);
    return radiance*alpha*(.65+.35*eddies);
}
vec3 sparks(vec2 q,float speed,float spread,float shower) {
    if(q.y<-.095 || q.y>.66 || abs(q.x)>.55 || reduced>.5) return vec3(0.);
    vec3 c=vec3(0.);
    int count=detail.x>1.5?48:26;
    float t=motion.x;
    for(int i=0;i<48;i++) {
        if(i>=count) break;
        float id=float(i);
        float shift=hash(vec2(id,92.))*2.8;
        float life=fract((t+shift)/2.8);
        float cycle=floor((t+shift)/2.8);
        float k=hash(vec2(id,cycle)), z=hash(vec2(id+24.,cycle));
        float hot=hash(vec2(id+61.,cycle));
        if(hot>min(.98,detail.z*(.67+shower)+fire.x*.20)) continue;
        float age=life*2.8;
        float dx=(z-.50)*spread;
        float vy=speed*(.28+1.16*k);
        vec2 head=vec2(dx*(.12+age)+.019*sin(age*4.+id)*age,
                       vy*age-.13*age*age);
        float size=.00048+.0031*pow(hash(vec2(id+3.,cycle)),7.);
        float d=segment(q,head,head-vec2(dx,vy-.26*age)*(.025+.032*k));
        float glow=edge(d,390.)*.22+cover(d-size,.0015);
        c+=temperature(clamp(1.15-age*.8,0.,1.))*glow*(1.-smoothstep(.25,1.08+k,age))*(.35+.65*shower);
    }
    return c;
}
void finishScene(vec3 c) {
    float d=hash(gl_FragCoord.xy)-hash(gl_FragCoord.xy+vec2(23.,17.));
    color=vec4(clamp(c*.25+d*.65/255.,0.,1.),1.);
}
