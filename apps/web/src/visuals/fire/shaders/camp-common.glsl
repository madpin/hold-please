uniform vec2 aspect, origin, lightOffset;
uniform float time, seed, zoom, burn, heat, flicker, gust, size, flameScale;
uniform float smoke, moisture, glow, haze, draft;
uniform int style;
uniform bool full;

float hash(vec2 p) {
    vec3 n=fract(p.xyx*vec3(.1031,.11369,.13787));
    n+=dot(n,n.yzx+33.33);
    return fract((n.x+n.y)*n.z);
}
float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float grain(vec2 p) {
    return .57*noise(p)+.28*noise(mat2(1.8,1.1,-1.1,1.8)*p+13.)
           +.15*noise(4.5*p+37.);
}
float mask(float d, float edge) { return 1.-smoothstep(-edge,edge,d); }
float ellipse(vec2 p, vec2 extent) {
    return (length(p/extent)-1.)*min(extent.x,extent.y);
}
float box(vec2 p, vec2 extent, float r) {
    vec2 q=abs(p)-extent+r;
    return length(max(q,0.))+min(max(q.x,q.y),0.)-r;
}
float line(vec2 p, vec2 a, vec2 b) {
    vec2 d=b-a;
    return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.));
}
float sq(float x) { return x*x; }
float lightPower() {
    return (burn*.77+heat*.23)*(.68+.5*glow)*flicker;
}
vec2 localPoint(vec2 coords) { return (coords-origin)*aspect/zoom; }

vec4 timber(vec2 p, vec2 a, vec2 b, float radius, float id, float power, bool emberLit) {
    vec2 axis=normalize(b-a);
    vec2 d=p-a;
    float x=dot(d,axis), y=dot(d,vec2(-axis.y,axis.x));
    float l=length(b-a);
    vec2 q=vec2(x,y);
    float r=radius*(.83+.18*noise(vec2(x*26.,id))+.11*noise(vec2(x*114.,id)));
    float cut=ellipse(q,vec2(r*.51,r));
    float shape=min(cut,box(q-vec2(l*.5,0),vec2(l*.49,r),r*.43));
    if (shape>.004) return vec4(0);
    float bark=grain(vec2(x*27.,y*190.)+id*8.);
    float twist=grain(vec2(x*13.+id,y*32.));
    float strain=y/r*4.65+.74*twist+.36*sin(x*15.+id)+.23*noise(vec2(x*19.+id,y*111.));
    float ridge=sin(6.283*strain);
    float groove=exp(-abs(ridge-.91)*12.);
    float strength=.29+.71*noise(vec2(x*34.+id,strain*2.7));
    float normal=sqrt(max(0.,1.-sq(y/r)));
    float facing=clamp(normal*.58-y/r*.37,0.,1.);
    float charred=smoothstep(.35,.68,twist+.22*(1.-facing));
    float soot=emberLit ? charred : .62*charred;
    vec3 coal=vec3(.029,.023,.023)+vec3(.10,.066,.046)*bark;
    vec3 wood=mix(vec3(.23,.124,.065),coal,soot)*
        (.36+.62*facing+.26*ridge*strength)*(1.-.53*groove*strength);
    wood+=power*mix(vec3(.052,.026,.016),vec3(.35,.129,.037),facing)*
          (.30+.63*bark+.19*ridge)*(1.-.64*groove);
    float crack=groove*smoothstep(.46,.79,bark+.14*strength)*
                smoothstep(.49,.81,noise(vec2(x*17.+id,strain*1.6)))*smoothstep(.15,.55,soot);
    if(emberLit) wood+=power*vec3(2.31,.32,.025)*crack*(.47+.53*facing);
    if(cut<.002 && x<r*.27) {
        vec2 face=q/vec2(r*.51,r);
        float dist=length(face+vec2(.15,-.11));
        float rings=sin(29.*dist+3.1*noise(face*4.));
        float angle=atan(face.y,face.x+.08);
        float split=(1.-smoothstep(.021,.116,abs(sin(angle*2.5+.81))))*
                    smoothstep(.16,.76,dist);
        float ember=emberLit ? smoothstep(.41,.78,grain(face*7.+id))*
                    (.46+.54*split)*power : 0.;
        vec3 end=vec3(.12,.076,.049)+power*vec3(.31,.132,.042);
        float crust=smoothstep(.68,1.05,dist+.13*bark);
        end*=.69+.22*rings+.35*bark+.31*facing;
        end=mix(end,coal,crust*.89)*(1.-.73*split);
        end+=vec3(1.34,.22,.022)*ember;
        wood=mix(wood,end,mask(cut+.001,.0018));
    }
    float alpha=mask(shape,.0025);
    return vec4(wood*alpha,alpha);
}
vec3 over(vec3 base, vec4 paint) { return base*(1.-paint.a)+paint.rgb; }
vec4 over(vec4 base, vec4 paint) { return base*(1.-paint.a)+paint; }
vec3 store(vec3 c, vec2 pixel) {
    return c*.25+(hash(pixel)-hash(pixel+29.7))*.00185;
}
