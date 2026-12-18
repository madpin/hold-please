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

vec4 timber(vec2 p, vec2 a, vec2 b, float radius, float id, float power) {
    vec2 axis=normalize(b-a);
    vec2 d=p-a;
    float x=dot(d,axis), y=dot(d,vec2(-axis.y,axis.x));
    float l=length(b-a);
    vec2 q=vec2(x,y);
    float r=radius*(.83+.18*noise(vec2(x*26.,id))+.11*noise(vec2(x*114.,id)));
    float cut=ellipse(q,vec2(r*.51,r));
    float shape=min(cut,box(q-vec2(l*.5,0),vec2(l*.49,r),r*.43));
    if (shape>.004) return vec4(0);
    float bark=grain(vec2(x*36.,y*232.)+id*8.);
    float groove=noise(vec2(x*14.+id,y*284.+2.8*noise(vec2(x*17.,id))));
    float fissure=smoothstep(.54,.77,.62*bark+.38*groove);
    float normal=sqrt(max(0.,1.-sq(y/r)));
    float edge=.26+.74*normal;
    vec3 wood=vec3(.063,.043,.039)*(1.12-.85*fissure)*edge;
    wood+=power*mix(vec3(.12,.029,.012),vec3(.39,.141,.04),bark)*edge*(.57+.43*sign(y));
    if(cut<.002 && x<r*.26) {
        vec2 face=q/vec2(r*.51,r);
        float rings=sin(28.*length(face+vec2(.15,-.11))+2.7*noise(face*4.));
        float crack=abs(atan(face.y,face.x+.08));
        float split=(1.-smoothstep(.015,.075,abs(crack-2.1)))*smoothstep(.23,.71,length(face));
        vec3 end=vec3(.092,.066,.049)+power*vec3(.27,.118,.043);
        wood=mix(wood,end*(.78+.17*rings+.4*bark)*(1.-.73*split),mask(cut+.001,.0018));
    }
    float alpha=mask(shape,.0025);
    return vec4(wood*alpha,alpha);
}
vec3 over(vec3 base, vec4 paint) { return base*(1.-paint.a)+paint.rgb; }
vec4 over(vec4 base, vec4 paint) { return base*(1.-paint.a)+paint; }
vec3 store(vec3 c, vec2 pixel) {
    return c*.25+(hash(pixel)-hash(pixel+29.7))*.00185;
}
