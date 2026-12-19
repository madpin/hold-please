#version 300 es
precision highp float;
#ifdef EMBER_VERTEX
uniform vec2 viewport, source;
uniform float time, seed, zoom, burn, gust, activity, burst;
uniform int style;
uniform float reduced, normalCount;
out vec2 across;
out float opacity, warmth;

float random(float id) {
    vec3 n=fract(vec3(id,seed,id+seed)*vec3(.1031,.11369,.13787));
    n+=dot(n,n.yzx+33.33);
    return fract((n.x+n.y)*n.z);
}

vec2 route(float age, vec4 n) {
    float variation=.39+.66*n.y;
    float height=(style==3?.39:style==2?.39:.81)*variation;
    float scatter=(style==3?.13:style==2?.24:.42)*(n.x-.49);
    float y=height*age*(1.12-.12*age);
    float eddy=.034*(sin(age*6.+n.z*13.)-sin(n.z*13.))*sqrt(age);
    float x=scatter*age+eddy+(.068+.16*gust)*age*age;
    return vec2(x,y);
}

void main() {
    float id=float(gl_InstanceID);
    vec4 n=vec4(random(id+.8),random(id+97.4),random(id+223.6),random(id+341.9));
    float cycle=fract(time*.28+n.z);
    float age=cycle/(.45+.50*n.y);
    float keep=smoothstep(.03,.94,activity)*.8+.2;
    across=vec2((gl_VertexID&1)==0?-1.:1.,(gl_VertexID&2)==0?-1.:1.);
    if(age>=1. || n.x>keep || activity<=.001) {
        gl_Position=vec4(2.,2.,0.,1.);
        opacity=0.; warmth=0.;
        return;
    }
    float spread=style==3?.038:style==2?.162:.177;
    vec2 root=vec2((n.w-.52)*spread,0.);
    vec2 here=route(age,n);
    vec2 path=normalize(route(age+.01,n)-here);
    float pixelScale=clamp(min(viewport.x,viewport.y)/720.,.55,2.);
    float large=pow(n.w,7.);
    float radius=(1.03+3.75*large)*pixelScale;
    float tail=(1.-reduced)*(2.0+10.5*pow(n.y,4.))*(1.-large*.86)*(1.-age*.64)*pixelScale;
    vec2 sprite=vec2(-path.y,path.x)*radius*2.35*across.x+
                path*(radius*2.35+tail)*across.y;
    vec2 center=source+zoom*min(viewport.x,viewport.y)/viewport*(root+here);
    gl_Position=vec4((center+sprite/viewport)*2.-1.,0.,1.);
    opacity=smoothstep(0.,.04,age)*(1.-smoothstep(.59,1.,age))*
            (.60+.40*n.y)*min(1.22,.67+.42*sqrt(burn)+burst*.37);
    if(id>=40.) opacity*=1.-reduced;
    if(id>=normalCount) opacity*=reduced;
    warmth=1.-age*.65;
}
#else
in vec2 across;
in float opacity, warmth;
out vec4 color;

void main() {
    vec2 head=vec2(across.x,across.y-.23);
    float edge=1.-smoothstep(.65,1.,dot(across,across));
    float core=exp(-dot(head*vec2(4.5,2.4),head*vec2(4.5,2.4)))*edge;
    float glow=exp(-3.8*dot(across,across))*edge;
    float a=opacity*(.73*core+.33*glow);
    vec3 fuel=mix(vec3(1.72,.24,.039),vec3(3.9,1.97,.50),warmth*warmth);
    color=vec4(.25*opacity*(fuel*core+vec3(1.04,.288,.038)*glow*.52),min(1.,a));
}
#endif
