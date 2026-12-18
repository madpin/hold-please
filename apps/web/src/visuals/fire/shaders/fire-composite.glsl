#version 300 es
// Hearth surround fallback and quarter-exposure layer composition.
precision highp float;
in vec2 uv;
out vec4 color;
#ifdef KARIS
uniform sampler2D scene;
void main(){
    vec2 d=.85/vec2(textureSize(scene,0));
    vec4 sum=vec4(0);
    for(int i=0;i<4;i++){
        vec2 signXY=vec2((i&1)*2-1,(i>>1)*2-1);
        vec3 c=texture(scene,uv+signXY*d).rgb;
        float w=1./(1.+dot(4.*c,vec3(.2126,.7152,.0722)));
        sum+=vec4(c,1.)*w;
    }
    vec3 c=sum.rgb/sum.a;
    float l=max(c.r,max(c.g,c.b)), knee=clamp(l-.08,0.,.16);
    color=vec4(c*max(l-.16,knee*knee/.32)/max(.001,l),1.);
}
#elif defined(HEARTH)
uniform vec2 lightPos,dimensions;
float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
    vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
vec3 hearth(vec2 p){
    // The lip interrupts the recessed firebrick and catches light on its bevel.
    float slab=1.-smoothstep(-.116,-.11,p.y);
    float side=smoothstep(.57,.595,abs(p.x));
    float returns=smoothstep(.47,.575,abs(p.x))*(1.-side);
    vec2 masonry=vec2(p.x+sign(p.x)*returns*.07,p.y+returns*.043);
    vec2 st=mix(masonry*mix(vec2(3.9,10.),vec2(2.6,6.),side),
                p*vec2(2.4,6.)+vec2(p.y*1.6,.37),slab);
    float grain=noise(p*120.), rough=noise(p*35.);
    st+=.068*vec2(rough,grain)+.032*noise(p*13.);
    st.x+=floor(st.y)*.5;
    vec2 id=floor(st), cell=fract(st);
    vec2 edge=min(cell,1.-cell);
    float face=smoothstep(.006,.095,min(edge.x*2.7,edge.y));
    float stone=.53+.34*hash(id)+.28*rough+.18*grain;
    float bevel=exp(-19.*cell.y)*face;
    vec2 offset=p-vec2(-.025,.075);
    float key=1.28/(1.+dot(offset*vec2(2.4,3.9),offset*vec2(2.4,3.9)));
    // The jamb intercepts the low light that reaches the outer surround.
    key*=1.-.56*smoothstep(.55,.65,abs(p.x))*(1.-slab);
    float soot=.82-.35*noise(p*6.)-.16*smoothstep(.14,.55,p.y);
    float mineral=.78+.35*noise(p*16.)+.2*grain;
    vec3 wall=vec3(.018,.024,.035)+vec3(.47,.205,.075)*key*soot*mineral;
    wall*=1.-.44*returns+.12*side;
    wall*=stone*(.72+.28*face+.45*bevel);
    float lip=exp(-abs(p.y+.112)*155.);
    wall+=lip*key*vec3(.13,.068,.035);
    wall*=1.-.72*smoothstep(.001,.013,-p.y-.117)*(1.-smoothstep(.017,.041,-p.y-.117));
    // Soft foreground edge falls outside the focal plane of the fuel.
    float foreground=1.-smoothstep(-.30,-.268,p.y+.024*sin(p.x*4.)+.055*p.x);
    return mix(wall,wall*.18+vec3(.004,.006,.009),foreground)*.25;
}
void main(){
    vec2 p=(uv-lightPos)*dimensions/min(dimensions.x,dimensions.y);
    color=vec4(hearth(p)+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
#else
uniform sampler2D room,logs,flame,smoke,particles;
uniform float illumination,bedSpan,hearthScale;
uniform vec2 dimensions,lightPos;
uniform bool fallbackHearth;
float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
}
// Two turned-up ends on the front rail hold the split wood above the hearth.
float segment(vec2 p,vec2 a,vec2 b){
    vec2 d=b-a;
    return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));
}
vec3 grate(vec3 base,vec2 p){
    if(abs(p.x)>.98 || p.y<-.61 || p.y>-.005) return base;
    float rail=segment(p,vec2(-.83,-.325),vec2(.88,-.277))-.013;
    float iron=rail;
    float rim=0.,shadow=0.;
    for(int i=0;i<2;i++){
        float x=i==0 ? -.71 : .72;
        vec2 foot=vec2(x-.052,-.427+.027*x);
        vec2 joint=vec2(x,-.3+.027*x);
        vec2 tip=vec2(x-.044,-.078+.026*x);
        vec2 contact=(p-foot-vec2(.02,-.016))*vec2(7.,32.);
        shadow+=.86*exp(-dot(contact,contact));
        float leg=min(segment(p,foot,joint),segment(p,foot-vec2(.032,0),foot+vec2(.045,.002)));
        float tooth=segment(p,joint,tip)-mix(.022,.012,smoothstep(joint.y,tip.y,p.y));
        iron=min(iron,min(leg-.017,tooth));
        rim=max(rim,exp(-abs(tooth+.003)*210.)*smoothstep(-.30,-.10,p.y));
    }
    float coverage=1.-smoothstep(-.006,.009,iron);
    float railLight=smoothstep(-.32,-.286,p.y-.027*p.x)*exp(-abs(rail+.004)*180.);
    vec3 surface=vec3(.021,.021,.023)+illumination*(.63*railLight+rim)*vec3(.25,.095,.028);
    return mix(base*(1.-shadow),surface*.25,coverage);
}
vec3 over(vec3 base, vec4 layer){return base*(1.-layer.a)+layer.rgb;}
void main(){
    vec3 c=texture(room,uv).rgb*illumination;
    vec3 background=c;
    if(hearthScale>0.){
        vec2 bed=(uv-lightPos)*dimensions/(min(dimensions.x,dimensions.y)*bedSpan);
        vec2 umbra=(bed-vec2(0.,-.405))*vec2(.99,6.8);
        vec2 penumbra=(bed-vec2(.023,-.449))*vec2(.86,5.3);
        c*=1.-.75*exp(-1.6*dot(umbra,umbra))-.18*exp(-dot(penumbra,penumbra));
    }
    c=over(c,texture(logs,uv));
    c=over(c,texture(flame,uv));
    if(fallbackHearth || hearthScale>0.) c=grate(c,(uv-lightPos)*dimensions/(min(dimensions.x,dimensions.y)*bedSpan));
    c=over(c,texture(smoke,uv));
    c=over(c,texture(particles,uv));
    if(hearthScale>0.){
        vec2 p=(uv-lightPos)*dimensions/(min(dimensions.x,dimensions.y)*hearthScale);
        float arch=length(vec2(p.x,1.21*max(0.,p.y-.105)))-.232;
        float jamb=smoothstep(-.006,.002,arch)*smoothstep(.035,.12,p.y);
        c=mix(c,background,jamb);
    }
    // Stochastic rounding before RGBA8 storage preserves the dark toe.
    color=vec4(c+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
#endif
