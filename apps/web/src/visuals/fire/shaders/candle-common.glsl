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
    vec2 block=p*vec2(2.9,9.3);
    vec2 cell=floor(block);
    vec2 knotPoint=.24+.49*vec2(hash(cell+17.),hash(cell-31.));
    vec2 knot=(fract(block)-knotPoint)*vec2(.70,1.9);
    float knotDistance=length(knot);
    float burl=exp(-5.4*knotDistance);
    float slow=noise(p*vec2(4.,16.));
    float warped=p.y+.021*slow+.006*noise(p*vec2(11.,45.))+.024*burl*knot.y;
    float fibers=noise(vec2(p.x*7.7,warped*268.)+vec2(0.,2.8*slow));
    float sweep=noise(vec2(p.x*2.9,warped*74.));
    float rings=.5+.5*cos(knotDistance*43.+4.*slow);
    float grain=.53+.32*fibers+.23*sweep+.11*grit(p);
    grain*=1.-burl*(.28+.18*rings);
    vec3 tint=mix(vec3(.29,.156,.073),vec3(.46,.29,.151),slow);
    return tint*grain;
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
vec4 pebbleField(vec2 grid) {
    vec2 base=floor(grid);
    vec2 offset=vec2(0.);
    float first=10.,second=10.,id=0.;
    for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
        vec2 cell=base+vec2(x,y);
        vec2 centre=cell+.13+.74*vec2(hash(cell),hash(cell+181.));
        vec2 delta=grid-centre;
        float value=hash(cell-27.);
        float d=dot(delta,delta)/(.73+.55*value);
        if(d<first){
            second=first;
            first=d;
            offset=delta;
            id=value;
        } else second=min(second,d);
    }
    return vec4(offset,sqrt(second)-sqrt(first),id);
}
// Integrate emission through a tapered volume using independent depth slices.
vec3 flameVolume(vec2 q,float t,float gas,float turbulence) {
    if(q.y<-.10 || q.y>1.17 || abs(q.x)>2.0) return vec3(0.);
    float y=clamp(q.y,0.,1.);
    float rise=smoothstep(-.075,.07,q.y);
    float tips=1.-smoothstep(.77,1.14,q.y);
    int slices=detail.x>1.5?5:3;
    vec3 light=vec3(0.);
    float transmission=1.;
    for(int i=0;i<5;i++){
        if(i>=slices) break;
        float z=(float(i)+.5)/float(slices)*2.-1.;
        vec2 flow=vec2(q.x*1.6+z*2.7,q.y*3.1-t*3.5);
        float pressure=cloud(flow+vec2(.38*t,z*.7));
        float shearing=noise(flow*vec2(.8,.71)+vec2(13.,z*1.7))-.5;
        float x=q.x+shearing*turbulence*(.50+y)+z*.20;
        float spread=.83+.24*sin(y*5.7)-.56*y;
        float volume=1.-length(vec2(x/spread,z*(.85+.65*y)));
        volume+=(pressure-.51)*(.78+1.67*y)*turbulence;
        float density=smoothstep(-.22,.47,volume)*rise*tips;
        float core=clamp(.24+.57*volume+.73*pressure-.53*y,0.,1.);
        vec3 emission=temperature(core);
        emission=mix(emission,vec3(.27,.54,1.59),gas*(1.-smoothstep(0.,.16,y))*.73);
        float opacity=density*(1.9/float(slices));
        light+=transmission*opacity*emission*(.79+.41*pressure);
        transmission*=1.-opacity;
    }
    return light;
}
vec3 sparks(vec2 q,float speed,float spread,float shower) {
    if(q.y<-.095 || q.y>.66 || abs(q.x)>.55 || reduced>=1.) return vec3(0.);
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
    return (1.-reduced)*(c);
}
void finishScene(vec3 c) {
    float d=hash(gl_FragCoord.xy)-hash(gl_FragCoord.xy+vec2(23.,17.));
    color=vec4(clamp(c*.25+d*.65/255.,0.,1.),1.);
}
