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
    float face=smoothstep(.011,.074,min(edge.x*2.7,edge.y));
    float stone=.53+.34*hash(id)+.28*rough+.18*grain;
    float bevel=exp(-19.*cell.y)*face;
    vec2 offset=p-vec2(-.025,.075);
    float key=1.28/(1.+dot(offset*vec2(2.4,3.9),offset*vec2(2.4,3.9)));
    // The jamb intercepts the low light that reaches the outer surround.
    key*=1.-.56*smoothstep(.55,.65,abs(p.x))*(1.-slab);
    float soot=.82-.35*noise(p*6.)-.16*smoothstep(.14,.55,p.y);
    float mineral=.78+.35*noise(p*16.)+.2*grain;
    vec3 wall=vec3(.018,.024,.035)+vec3(.55,.242,.085)*key*soot*mineral;
    wall*=1.-.44*returns+.12*side;
    wall*=stone*(.46+.54*face+bevel);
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
uniform float illumination;
float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.11369,.13787));
    q+=dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
}
vec3 over(vec3 base, vec4 layer){return base*(1.-layer.a)+layer.rgb;}
void main(){
    vec3 c=texture(room,uv).rgb*illumination;
    c=over(c,texture(logs,uv));
    c=over(c,texture(flame,uv));
    c=over(c,texture(smoke,uv));
    c=over(c,texture(particles,uv));
    // Stochastic rounding before RGBA8 storage preserves the dark toe.
    color=vec4(c+(hash(gl_FragCoord.xy)-.5)/255.,1.);
}
#endif
