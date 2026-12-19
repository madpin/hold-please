#version 300 es
precision highp float;
in vec2 uv;
out vec4 color;
uniform vec2 anchor;
uniform float reduced;
uniform float aspect, zoom, phase, seed, burn, heat, door, flameSize, smoke, sparks, haze;
uniform int detail;

float hash(vec2 p) {
    vec3 q = fract(p.xyx * vec3(.1031,.11369,.13787));
    q += dot(q,q.yzx+19.19);
    return fract((q.x+q.y)*q.z);
}
float noise(vec2 p) {
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),
               mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float box(vec2 p,vec2 size,float r) {
    vec2 q=abs(p)-size+r;
    return length(max(q,0.))+min(max(q.x,q.y),0.)-r;
}
float mask(float d) { return 1.-smoothstep(-.0015,.002,d); }
float line(vec2 p,vec2 a,vec2 b) {
    vec2 v=b-a;
    return length(p-a-v*clamp(dot(p-a,v)/dot(v,v),0.,1.));
}
float blob(vec2 p,vec2 scale) {
    p*=scale;
    return exp(-dot(p,p));
}
vec3 metal(float d,float textureValue,float key) {
    return vec3(.018,.021,.025)*(0.65+.65*textureValue)
         + vec3(.51,.21,.084)*key*(.052+.46*exp(-abs(d+.004)*220.))
         + vec3(.060,.074,.092)*exp(-abs(d+.011)*110.);
}
const vec3 amber=vec3(1.,.36,.096);
float lightPulse(float speed) {
    float flicker=1.+.045*sin(phase*speed+seed)+.025*sin(phase*speed*1.76+seed*.61);
    return reduced==0. ? flicker : mix(flicker,1.,reduced);
}

vec3 cabin(vec2 p,float power) {
    float fall=1./(1.+dot(p*vec2(3.9,5.1),p*vec2(3.9,5.1)));
    float coarse=noise(p*vec2(8.,45.));
    float timber=noise(vec2(p.x*17.,p.y*126.+3.*coarse));
    float beam=fract((p.y+.24+.009*p.x)*11.);
    float chink=smoothstep(.04,.13,beam)*(1.-smoothstep(.87,.97,beam));
    float roundness=pow(max(0.,sin(beam*3.14159)),.65);
    vec3 c=vec3(.014,.017,.024)+amber*power*fall*(.11+chink*(.19+.45*roundness));
    c*=.64+.44*timber+.24*coarse;
    c+=vec3(.018,.012,.008)*exp(-abs(beam-.12)*21.);
    vec2 w=p-vec2(.51,.29);
    float frame=box(w,vec2(.153,.215),.009);
    if(frame<.005) {
        vec3 windowColor=mix(vec3(.026,.051,.098),vec3(.075,.104,.168),clamp(.5+w.y*3.,0.,1.));
        windowColor+=vec3(.084,.11,.15)*blob(w-vec2(.048,.107),vec2(13.,8.));
        float treeId=floor((w.x+.15)*39.);
        float treeX=abs(fract((w.x+.15)*39.)-.5);
        float treeY=(w.y+.19)*5.;
        float top=.43+.53*hash(vec2(treeId,4.));
        float bough=(top-treeY)*(.55+.35*fract(treeY*12.));
        windowColor=mix(windowColor,vec3(.011,.022,.035),smoothstep(treeX,treeX+.11,bough));
        vec2 snow=w*140.;
        float flake=hash(floor(snow));
        windowColor+=vec3(.27,.29,.34)*step(.979,flake)*blob(fract(snow)-.5,vec2(4.));
        float bars=min(abs(w.x),abs(w.y+.043));
        float trim=max(mask(-frame-.015),mask(bars-.006));
        c=mix(c,mix(windowColor,vec3(.030,.021,.024)+amber*power*fall*.13,trim),mask(frame));
        c+=vec3(.070,.049,.034)*exp(-abs(frame+.004)*260.);
    }
    if(p.y<-.205) {
        float depth=-p.y-.205;
        vec2 f=vec2(p.x/(.45+depth*2.7),depth/(.62+depth));
        vec2 plank=vec2(f.x*6.,f.y*7.);
        plank.y+=hash(vec2(floor(plank.x),7.));
        float seam=smoothstep(.012,.076,fract(plank.x))*smoothstep(.015,.055,fract(plank.y));
        float grain=noise(vec2(f.x*210.+2.*coarse,f.y*13.));
        float spill=blob(p-vec2(.045,-.32),vec2(2.9,3.8));
        float board=.68+.46*hash(floor(plank));
        float reflection=blob(p-vec2(.025,-.32),vec2(6.4,4.4));
        c=(vec3(.025,.027,.035)+amber*power*spill*.51)*board*(.34+.48*seam+.44*grain);
        c+=amber*power*.24*reflection*(.24+.76*grain)*seam;
        vec2 textile=vec2(p.x-.33+.73*(p.y+.39),p.y+.39);
        float rug=box(textile,vec2(.242,.063),.008);
        if(rug<.003){
            float yarn=.77+.23*noise(textile*vec2(231.,457.));
            float border=exp(-abs(rug+.012)*310.)+.53*exp(-abs(rug+.022)*400.);
            float diamond=abs(fract(textile.x*13.)-.5)+abs(textile.y)*8.;
            float dyed=.18*smoothstep(.03,0.07,abs(diamond-.46));
            vec3 fibre=mix(vec3(.24,.065,.037),vec3(.39,.21,.103),border*.68+dyed);
            c=mix(c,fibre*yarn*(vec3(.14,.16,.23)+power*spill*vec3(2.2,1.35,.67)),mask(rug));
        }
    }
    return c;
}
vec3 chair(vec3 c,vec2 p) {
    vec2 q=p-vec2(.78,-.18);
    if(abs(q.x)>.222 || q.y<-.21 || q.y>.23) return c;
    float key=burn*lightPulse(2.4);
    vec3 walnut=vec3(.064,.037,.026)+key*vec3(.24,.093,.028);
    float legs=min(line(q,vec2(-.121,-.055),vec2(-.147,-.191)),
                   line(q,vec2(.139,-.047),vec2(.154,-.181)))-.012;
    c=mix(c,walnut,mask(legs));
    float farArm=line(q,vec2(-.106,.054),vec2(.111,.079))-.012;
    c=mix(c,walnut*.70,mask(farArm));
    float back=box(vec2(q.x-.102-.24*q.y,q.y-.076),vec2(.066,.147),.048);
    float cushion=box(vec2(q.x+.013,q.y+.057-.08*q.x),vec2(.155,.036),.023);
    float leather=min(back,cushion);
    vec3 upholstery=vec3(.041,.032,.029)+key*vec3(.23,.081,.033)*
        (.36+.64*exp(-abs(leather+.012)*60.));
    float piping=exp(-abs(leather+.012)*223.);
    upholstery=upholstery*(.78+.22*noise(q*99.))+key*vec3(.104,.049,.027)*piping;
    c=mix(c,upholstery,1.-smoothstep(-.003,.004,leather));
    float posts=min(line(q,vec2(-.124,-.070),vec2(-.132,.015)),
                    line(q,vec2(.087,-.049),vec2(.074,.042)))-.010;
    c=mix(c,walnut,mask(posts));
    float arm=line(q,vec2(-.153,.014),vec2(.096,.042))-.016;
    return mix(c,walnut+key*vec3(.42,.21,.088)*exp(-abs(arm+.003)*210.),mask(arm));
}

vec3 logSurface(vec2 p,vec3 c,vec2 a,vec2 b,float radius,float key,bool ceramic) {
    vec2 axis=normalize(b-a);
    vec2 q=vec2(dot(p-a,axis),dot(p-a,vec2(-axis.y,axis.x)));
    float d=line(p,a,b)-radius;
    if(d>.004) return c;
    float bark=noise(q*vec2(46.,183.))+ .45*noise(q*vec2(143.,407.));
    float radial=clamp(q.y/radius,-1.,1.);
    float flank=sqrt(1.-radial*radial);
    float cracks=smoothstep(.72,.93,bark)*noise(q*vec2(78.,47.));
    vec3 wood=vec3(.027,.016,.013)+amber*key*(.035+.23*flank)*(.29+.48*bark);
    wood+=amber*key*cracks*vec3(.54,.24,.10)*(ceramic?.52:1.);
    if(ceramic) {
        float u=clamp(q.x/length(b-a),0.,1.);
        float taper=.70+.30*sin(3.14159*u);
        float mould=radius*taper*(.96+.04*sin(8.*u+2.*a.x));
        d=line(p,a,b)-mould+.0011*sin(17.*u+radial*1.6);
        float pores=noise(p*239.);
        float brush=.5+.5*sin(8.*radial+2.7*sin(u*13.)+.9*bark);
        float lip=smoothstep(.38,.80,radial);
        float pocket=noise(vec2(q.x*29.+seed,5.));
        vec3 clay=mix(vec3(.12,.111,.098),vec3(.33,.267,.199),.34+.42*flank+.19*brush);
        float painted=.74+.26*smoothstep(-.40,.77,sin(radial*19.+2.7*sin(u*8.)+pores));
        wood=clay*painted*(.28+.50*flank+.18*pores);
        wood*=1.-.49*lip*smoothstep(.15,.55,pocket);
        wood+=key*vec3(1.83,.41,.068)*lip*smoothstep(.29,.72,pocket);
        float socket=length((p-a)*vec2(1.8,1.))-.46*mould;
        wood=mix(wood,vec3(.054,.049,.048)+key*amber*.046,mask(socket));

    }
    if(q.x<0. && !ceramic) {
        float rings=sin(length(q*vec2(1.7,1.)) * 930.+bark*2.);
        wood=vec3(.071,.038,.023)+amber*key*(.13+.06*rings)*flank;
    }
    return mix(c,wood,mask(d));
}

vec3 plume(vec2 p,float width,float height,float drift,float t,bool blue) {
    float h=p.y/height;
    if(h<0. || h>1.17 || abs(p.x)>width*2.8) return vec3(0);
    float x=p.x/width;
    vec2 flow=vec2(x*1.35,h*3.2-t*.56);
    float n=noise(flow);
    float fold=noise(flow*1.93+vec2(n*2.7,t*.12));
    float lean=h*(drift+.56*sin(t*.71+h*5.))+(n-.5)*(.35+1.6*h);
    float spread=.17+.83*pow(max(0.,1.-h*.85),.72);
    float crossSection=(x-lean)/spread;
    float depth=exp(-2.2*crossSection*crossSection);
    float filament=exp(-8.*pow(abs(x-lean+(fold-.5)*.84)/spread,2.));
    float density=depth*(.40+.60*n)+filament*(.35+.57*fold);
    float fade=smoothstep(0.,.09,h)*(1.-smoothstep(.43,1.15,h+(fold-.5)*.29));
    vec3 gas=mix(vec3(.11,.33,1.74),vec3(1.95,.49,.088),smoothstep(.16,.59,h));
    vec3 wood=mix(vec3(1.61,.27,.042),vec3(3.21,1.53,.39),filament*(.65+.35*n));
    return (blue?gas:wood)*density*fade;

}

// SURROUND
#ifndef HAS_SURROUND
vec3 surround(vec2 p) { return cabin(p,burn*lightPulse(2.)); }
#endif
void main() {
    vec2 p=(uv-anchor)*vec2(aspect,1.)/zoom;
    vec3 c=chair(surround(p),p);
    float vignette=1.-.54*dot(uv-.49,uv-.49);
    color=vec4(c*vignette*.25+(hash(gl_FragCoord.xy)-.5)*.92/255.,1.);
}
